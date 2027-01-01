// Deck-building engine: card lookup, collection import, synergy themes, deck building and legality checks.
// Pure logic with no page access, so it can be run and tested on its own (see tests.html).
'use strict';
const Engine = (() => {
  const COLORS = ['W', 'U', 'B', 'R', 'G'];
  const BASIC_FOR = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest', C: 'Wastes' };
  const COLOR_NAME = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green', C: 'colorless' };
  let db = null;

  // ------------------------------------------------------------ card database

  const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/æ/g, 'ae').replace(/[’‘`´]/g, "'").replace(/[“”]/g, '"').replace(/\s*\/{1,2}\s*/g, ' // ').replace(/\s+/g, ' ').trim();

  function load(raw) {
    const tagId = new Map(raw.tags.map((t, i) => [t, i]));
    const byId = new Map(), byName = new Map(), types = new Set();
    const put = (k, c, weak) => { const o = byName.get(k); if (!o || (!weak && o.l !== 1 && c.l === 1)) byName.set(k, c); };
    for (const c of raw.cards) {
      const faces = c.t.split(' // ');
      c.front = faces[0];
      c.land = /\bLand\b/.test(c.front);
      c.basic = /\bBasic\b/.test(c.front) && c.land;
      c.creature = /\bCreature\b/.test(c.front);
      c.backLand = !c.land && faces.length > 1 && /\bLand\b/.test(faces[1]) && c.ly === 'modal_dfc';
      c.subs = (c.front.split('—')[1] || '').trim().split(/\s+/).filter(Boolean);
      if (c.creature && c.l) c.subs.forEach(s => types.add(s));
      byId.set(c.i, c);
      put(norm(c.n), c);
    }
    for (const c of raw.cards) { // weaker keys: front face only, alternate printed name
      if (c.n.includes(' // ')) put(norm(c.n.split(' // ')[0]), c, true);
      if (c.fn) put(norm(c.fn), c, true);
    }
    // Words that are creature types but read as ordinary words in rules text.
    ['Time', 'Lord', 'The'].forEach(w => types.delete(w));
    db = { cards: raw.cards, tagId, tags: raw.tags, byId, byName, types, tokens: new Set(raw.tokens.map(norm)) };
    return db;
  }

  const has = (c, slug) => { const i = db.tagId.get(slug); return i !== undefined && !!c.tg && c.tg.includes(i); };
  const kw = (c, k) => !!c.k && c.k.includes(k);
  const num = v => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };

  // Rules text without reminder text, with the card's own name replaced by "~".
  function text(c) {
    if (c._x !== undefined) return c._x;
    let t = c.o.replace(/\([^)]*\)/g, '');
    for (const full of c.n.split(' // ')) {
      t = t.split(full).join('~');
      if (/Legendary/.test(c.t)) {
        const short = full.split(/,| the | of /)[0];
        if (short.length > 2 && !db.types.has(short)) t = t.replace(new RegExp('\\b' + short.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g'), '~');
      }
    }
    t = t.replace(/\b[Tt]his (creature|artifact|enchantment|permanent|vehicle|spacecraft|land|planeswalker)\b/gi, '~');
    return (c._x = t);
  }

  function lookup(name) {
    const n = norm(name);
    const c = db.byName.get(n);
    if (c) return c;
    // Scanner extras such as "(Borderless)", "[Foil]" or " - Showcase".
    const cut = n.replace(/\s*[([].*$/, '').replace(/\s+-\s+.*$/, '').trim();
    return cut && cut !== n ? db.byName.get(cut) || null : null;
  }

  function suggest(name) {
    const a = norm(name).slice(0, 60);
    if (a.length < 4) return null;
    const max = a.length < 8 ? 1 : a.length < 16 ? 2 : 3;
    let best = null, bd = max + 1;
    for (const [k, c] of db.byName) {
      if (Math.abs(k.length - a.length) >= bd) continue;
      const d = distance(a, k, bd - 1);
      if (d < bd) { bd = d; best = c; if (d === 1) break; }
    }
    return best;
  }
  function distance(a, b, max) {
    let p = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const q = [i]; let low = i;
      for (let j = 1; j <= b.length; j++) {
        q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (q[j] < low) low = q[j];
      }
      if (low > max) return max + 1;
      p = q;
    }
    return p[b.length];
  }

  // ------------------------------------------------------------ collection import

  function decode(buf) {
    const b = new Uint8Array(buf);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('windows-1252').decode(buf); }
  }

  function csvRows(s, sep) {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q) { if (ch === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
      else if (ch === '"' && f === '') q = true;
      else if (ch === sep) { row.push(f); f = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some(x => x.trim())) rows.push(row); row = []; }
      else f += ch;
    }
    row.push(f); if (row.some(x => x.trim())) rows.push(row);
    return rows;
  }

  const NAME_COLS = ['simple name', 'card name', 'name', 'card', 'cardname', 'english name', 'product name', 'title'];
  const QTY_COLS = ['quantity', 'count', 'qty', 'quantityx', 'amount', 'total qty', 'reg qty', 'owned', 'total quantity', 'add to quantity', 'copies'];
  const FOIL_QTY = ['foil qty', 'foil quantity', 'foil count'];

  function parseRows(s) {
    s = s.replace(/^\ufeff/, '').replace(/^"?sep=(.)"?\r?\n/i, '');
    const first = s.split(/\r?\n/).find(l => l.trim()) || '';
    for (const sep of ['\t', ';', ',']) {
      const head = (csvRows(first, sep)[0] || []).map(h => h.trim().toLowerCase());
      const ni = NAME_COLS.map(n => head.indexOf(n)).find(i => i >= 0);
      if (ni === undefined) continue;
      const qi = QTY_COLS.map(n => head.indexOf(n)).find(i => i >= 0);
      const fi = FOIL_QTY.map(n => head.indexOf(n)).find(i => i >= 0);
      const alt = head.indexOf('name');
      const out = csvRows(s, sep).slice(1).map(r => {
        const name = (r[ni] || '').trim() || (alt >= 0 ? (r[alt] || '').trim() : '');
        let q = qi === undefined ? 1 : parseInt(String(r[qi] || '').replace(/[^\d-]/g, ''), 10);
        if (isNaN(q)) q = 0;
        if (fi !== undefined) q += parseInt(r[fi], 10) || 0;
        return { name, qty: q };
      }).filter(r => r.name && r.qty > 0);
      return { kind: 'table', rows: out };
    }
    const rows = [];
    for (let l of s.split(/\r?\n/)) {
      l = l.trim().replace(/^SB:\s*/i, '');
      if (!l || /^(\/\/|#)/.test(l) || /^(deck|sideboard|commander|maybeboard|about|companion|mainboard|collection)\s*:?$/i.test(l)) continue;
      let qty = 1, name = l, m;
      if ((m = l.match(/^(\d+)\s*[xX]?\s+(.+)$/))) { if (!db.byName.has(norm(l))) { qty = +m[1]; name = m[2]; } }
      else if ((m = l.match(/^(.+?)\s+[xX]\s?(\d+)$/))) { name = m[1]; qty = +m[2]; }
      name = name.replace(/\s*\*[FE]\*\s*$/i, '').replace(/\s*[<#^].*$/, '');
      if (!lookup(name)) name = name.replace(/\s*[([][A-Za-z0-9]{2,6}[)\]].*$/, '').trim();
      if (name && qty > 0) rows.push({ name, qty });
    }
    return { kind: 'list', rows };
  }

  function importText(s) {
    const { kind, rows } = parseRows(s);
    const cards = new Map(), unknown = new Map(); let tokens = 0, total = 0;
    for (const r of rows) {
      const c = lookup(r.name);
      if (c && (c.l || !db.tokens.has(norm(r.name)))) { cards.set(c.i, (cards.get(c.i) || 0) + r.qty); total += r.qty; }
      else if (db.tokens.has(norm(r.name)) || /\btoken\b/i.test(r.name)) tokens += r.qty;
      else unknown.set(r.name, (unknown.get(r.name) || 0) + r.qty);
    }
    const bad = [...unknown].map(([name, qty], i) => ({ name, qty, suggestion: i < 60 ? suggest(name) : null }));
    return { kind, rows: rows.length, cards, total, tokens, unknown: bad };
  }

  // ------------------------------------------------------------ commander rules

  const isMeldResult = c => c.ly === 'meld' && !c.m && !c.land;
  const isBackground = c => /Background/.test(c.front);

  function canCommand(c) {
    if (c.l !== 1 || isMeldResult(c)) return false;
    const legend = /Legendary/.test(c.front);
    if (legend && c.creature) return true;
    if (legend && /Vehicle|Spacecraft/.test(c.front) && c.p !== undefined) return true;
    return /can be your commander/.test(c.o) || (legend && /isn't on the battlefield, it's a [^.]*creature/.test(c.o));
  }

  function partnerKind(c) {
    const o = c.o; let m;
    if ((m = o.match(/^Partner with ([^(\n]+)/m))) return { k: 'with', v: norm(m[1]) };
    if ((m = o.match(/^Partner—([^(\n]+)/m))) return { k: 'group', v: norm(m[1]) };
    if (/^Friends forever/m.test(o)) return { k: 'group', v: 'friends forever' };
    if (/(^|, )Partner\s*(\(|$)/m.test(o)) return { k: 'partner' };
    if (/Choose a Background/i.test(o)) return { k: 'background' };
    if (/Doctor's companion/.test(o)) return { k: 'companion' };
    if (/— Time Lord Doctor$/.test(c.front)) return { k: 'doctor' };
    return null;
  }
  function canPair(a, b) {
    if (!a || !b || a.i === b.i || b.l !== 1 || a.l !== 1) return false;
    const one = (x, y) => {
      const p = partnerKind(x), q = partnerKind(y);
      if (p && p.k === 'background' && isBackground(y) && /Legendary/.test(y.front)) return true;
      if (!p || !q) return false;
      if (p.k === 'with') return q.k === 'with' && norm(y.n).startsWith(p.v) && norm(x.n).startsWith(q.v);
      if (p.k === 'group') return q.k === 'group' && p.v === q.v;
      if (p.k === 'partner') return q.k === 'partner';
      return p.k === 'companion' && q.k === 'doctor';
    };
    return one(a, b) || one(b, a);
  }
  const possiblePartners = c => partnerKind(c) ? db.cards.filter(x => (canCommand(x) || isBackground(x)) && canPair(c, x)) : [];

  const identity = cmds => COLORS.filter(x => cmds.some(c => c.ci.includes(x))).join('');
  const inIdentity = (c, ci) => [...c.ci].every(x => ci.includes(x));

  const NUMBER = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  function copyLimit(c) {
    if (c.basic) return Infinity;
    if (/deck can have any number of cards named/.test(c.o)) return Infinity;
    const m = c.o.match(/deck can have up to (\w+) cards named/);
    return m ? NUMBER[m[1]] || 1 : 1;
  }

  // Independent legality check: knows nothing about how the deck was built.
  function validate(deck, owned, opts = {}) {
    const p = [], cmds = deck.commanders, ci = identity(cmds);
    if (!cmds.length) p.push('No commander.');
    if (cmds.length === 1 && !canCommand(cmds[0])) p.push(cmds[0].n + ' cannot be a commander.');
    if (cmds.length === 2 && !canPair(cmds[0], cmds[1])) p.push('These two cards cannot be commanders together.');
    if (cmds.length > 2) p.push('Too many commanders.');
    const count = new Map();
    for (const c of cmds) count.set(c, 1);
    for (const e of deck.cards) count.set(e.card, (count.get(e.card) || 0) + e.qty);
    let total = 0;
    for (const [c, q] of count) {
      total += q;
      if (c.l === 2) p.push(c.n + ' is banned in Commander.');
      else if (c.l !== 1) p.push(c.n + ' is not legal in Commander.');
      if (!inIdentity(c, ci)) p.push(c.n + ' is outside the color identity.');
      if (q > copyLimit(c)) p.push(`${q} copies of ${c.n}; the limit is ${copyLimit(c)}.`);
      const have = owned.get(c.i) || 0;
      if (q > have && !(opts.freeBasics && c.basic)) p.push(`Uses ${q} ${c.n} but you own ${have}.`);
    }
    if (total !== 100) p.push(`Has ${total} cards instead of 100.`);
    return { legal: p.length === 0, total, problems: p };
  }

  // ------------------------------------------------------------ synergy themes
  // Each theme scores how well a card "gives" it (feeds it) and "cares" about it (is rewarded by it), from 0 to 1.
  // A commander that cares wants givers most; a commander that gives wants cards that care most.
  // Tests are a Scryfall community tag, a pattern for the rules text, or a function.

  const rule = list => c => {
    let best = 0;
    for (const [test, w] of list) {
      if (w <= best) continue;
      if (typeof test === 'string' ? has(c, test) : test instanceof RegExp ? test.test(text(c)) : test(c)) best = w;
    }
    return best;
  };
  const type = re => c => !c.land && re.test(c.front);
  const THEMES = [];
  // Options: selfType - being that type of card doesn't count as "giving" when reading a commander;
  // narrow - its payoffs are dead cards in other decks; cmdGive/cmdCare - different tests for commanders;
  // links - other themes this one brings along.
  const theme = (id, label, g, cr, give, care, more = {}) => THEMES.push(Object.assign({ id, label, g, cr, giveRules: give, careRules: care }, more));

  theme('tokens', 'Creature tokens and going wide', 'Makes creature tokens', 'Rewards having many creatures',
    [['repeatable-creature-tokens', 1], ['multiple-bodies', .8], [/creates? [^.]*creature tokens?/i, .7], ['token-doubler', .9]],
    [['synergy-token-creature', 1], ['synergy-token', .9], ['token-doubler', 1], ['overrun', 1], ['creature-count-matters', .9], ['creaturefall', .8], ['anthem', .6],
      [/whenever (a|another|one or more)( other)? [^.]*creatures?[^.]* enters?\b/i, .8], [/for each (other )?creature you control|number of creatures you control|creature tokens? you control/i, .9], [/populate/i, .9]]);
  theme('sacrifice', 'Sacrifice and death triggers', 'Gives you something to sacrifice or a way to do it', 'Rewards creatures dying',
    [['free-sacrifice-outlet', 1], ['sacrifice-outlet-creature', .8], ['repeatable-sacrifice-outlet', .8], [c => c.creature && (has(c, 'leaves-body-behind') || has(c, 'cheat-death-self') || has(c, 'death-trigger-self')), .7]],
    [['death-trigger', 1], ['your-sacrifice-matters', 1], ['grave-pact', 1], ['morbid', .7], [/whenever [^.]*\b(another|a|one or more|nontoken)\b[^.]*creatures?[^.]* dies?\b/i, 1], [/whenever you sacrifice/i, 1]],
    { cmdGive: [['sacrifice-outlet-creature', 1], ['free-sacrifice-outlet', 1]], links: { tokens: .55 } });
  theme('counters', '+1/+1 counters', 'Puts +1/+1 counters on your creatures', 'Gets better with counters',
    [['gives-p1-p1-counters-to-all', 1], ['repeatable-p1-p1-counters', .9], ['gives-p1-p1-counters', .8], ['gains-p1-p1-counters', .55]],
    [['counter-doubler', 1], ['p1-p1-counters-matter', 1], [c => has(c, 'counters-matter') && /\+1\/\+1|proliferate/i.test(text(c)), .7], [/\bproliferate\b/i, .8], [/with (a|one or more) \+1\/\+1 counters? on/i, 1]]);
  theme('minus', '-1/-1 counters', 'Uses -1/-1 counters', 'Rewards -1/-1 counters',
    [['gives-m1-m1-counters', 1]], [[/whenever [^.]*-1\/-1 counter|for each -1\/-1 counter/i, 1], [/\bproliferate\b/i, .6]]);
  theme('lifegain', 'Life gain', 'Gains life', 'Rewards gaining life',
    [['repeatable-lifegain', 1], ['gives-lifelink', .8], [c => kw(c, 'Lifelink'), .8], ['lifegain', .5]],
    [['lifegain-matters', 1], ['life-doubler', 1], [/whenever you gain life|if you gained|would gain life/i, 1]], { giveScale: .5 });
  theme('drain', 'Draining and damaging opponents', 'Makes opponents lose life', 'Rewards opponents losing life',
    [['drain-life', .9], ['group-slug', .9], ['burn-player-each', .9], ['opponent-loses-life', .8], ['pinger', .7], ['burn-player', .6]],
    [['life-loss-matters', 1], ['synergy-burn', .9], [/opponents? (who )?(loses|lost) life|whenever (a|an|one or more) (opponent|player)s? (loses?|is dealt)/i, 1], [/source you control (would )?deals? (noncombat )?damage/i, 1]], { giveScale: .7 });
  theme('artifacts', 'Artifacts', c => /Artifact/.test(c.front) ? 'Is an artifact' : 'Makes artifacts', 'Rewards artifacts',
    [[type(/Artifact/), .75], ['repeatable-artifact-tokens', 1], ['repeatable-treasures', .8]],
    [['artifact-count-matters', 1], ['synergy-artifact', .9], [/artifacts? (you control|spell|card)|affinity for artifacts|whenever an(other)? artifact/i, .9]], { selfType: true, giveScale: .6 });
  theme('equipment', 'Equipment', c => /Equipment/.test(c.front) ? 'Is Equipment' : 'Finds Equipment', 'Rewards Equipment',
    [[type(/Equipment/), 1], [/search your library for [^.]*equipment/i, 1]],
    [['synergy-equipment', 1], [/equipment (you control|spell|card|attached)|equipped creatures? you control|is equipped/i, .9]], { selfType: true, narrow: true });
  theme('auras', 'Auras', 'Is an Aura', 'Rewards Auras', [[type(/Aura/), 1]],
    [['synergy-aura', 1], [/\baura (you control|spell|card)|is enchanted|enchanted creatures? you control/i, 1]], { selfType: true, narrow: true });
  theme('enchantments', 'Enchantments', 'Is an enchantment', 'Rewards enchantments', [[type(/Enchantment/), .85]],
    [['synergy-enchantment', 1], [/constellation|enchantments? (you control|spell|card)|whenever an(other)? enchantment/i, 1]], { selfType: true, narrow: true });
  theme('vehicles', 'Vehicles', 'Is a Vehicle', 'Helps Vehicles and their crew', [[type(/Vehicle/), 1]],
    [['synergy-vehicle', 1], [/vehicles? you control|whenever [^.]*crews/i, 1]], { selfType: true, narrow: true });
  theme('spells', 'Instants and sorceries', 'Is a cheap instant or sorcery', 'Rewards casting instants and sorceries',
    [[c => /Instant|Sorcery/.test(c.front) && c.c <= 3, .9], [type(/Instant|Sorcery/), .65]],
    [['synergy-instant', 1], ['synergy-sorcery', 1], ['copy-spell', .8], [/instant (or|and) sorcery|magecraft/i, 1], [c => kw(c, 'Prowess') || kw(c, 'Storm'), .7]], { selfType: true, narrow: true });
  theme('noncreature', 'Noncreature spells', 'Is a noncreature spell', 'Rewards noncreature spells',
    [[c => !c.land && !c.creature && c.c <= 3, .7], [c => !c.land && !c.creature, .5]],
    [['synergy-noncreature', 1], [/noncreature spell/i, 1], [c => kw(c, 'Prowess'), .7]], { selfType: true });
  theme('graveyard', 'Graveyard', 'Fills your graveyard', 'Uses your graveyard',
    [['graveyard-fuel', 1], ['mill-self', 1], ['mulch', .8], ['repeatable-loot', .7], ['discard-outlet', .6], ['surveil', .6], ['loot', .5]],
    [['lhurgoyf', 1], ['cards-in-graveyard-matter', 1], ['synergy-graveyard-cast', 1], ['card-types-in-graveyard-matter', 1], ['undergrowth', .9], ['threshold', .8],
      [/(cards?|permanents?|spells?|lands?|creatures?)[^.]* (from|in) your graveyard/i, .75], ['castable-from-graveyard', .7], ['trigger-from-graveyard', .7], ['activate-from-graveyard', .6]], { links: { reanimate: .6 } });
  theme('reanimate', 'Reanimation', 'Returns creatures from the graveyard to play', 'Is a strong creature to bring back',
    [['reanimate-creature', 1], ['repeatable-reanimate', 1]],
    [['reanimate-matters', 1], [c => c.creature && c.c >= 6, .7], [c => c.creature && c.c >= 4 && /when ~ enters/i.test(text(c)), .5]],
    { cmdCare: [['reanimate-matters', 1]], links: { graveyard: .6 } });
  theme('mill', 'Milling opponents', 'Mills opponents', 'Rewards milling', [['mill-opponent', 1], ['mill-any', .8]],
    [['synergy-mill', 1], [/opponents?'? graveyards?|whenever [^.]*mills/i, .7]], { narrow: true });
  theme('discard', 'Discarding your own cards', 'Lets you discard for value', 'Rewards discarding',
    [['free-discard-outlet', 1], ['discard-outlet', .9], ['repeatable-loot', .9], ['repeatable-rummage', .9], ['loot', .7], ['rummage', .7]],
    [['self-discard-matters', 1], [/whenever you (cycle or )?discard/i, 1], [c => kw(c, 'Madness'), 1], ['discarded-type-matters', .9]]);
  theme('opdiscard', 'Making opponents discard', 'Makes opponents discard', 'Rewards opponents discarding', [['discard', .9], ['thoughtseize', .7]],
    [['opponent-discard-matters', 1], [/whenever (an opponent|a player) discards/i, 1]], { narrow: true });
  theme('lands', 'Lands and landfall', 'Puts extra lands into play', 'Rewards playing lands',
    [['extra-land', 1], ['multi-land-ramp', 1], [c => c.land && /search your library/i.test(c.o), .9], ['land-ramp', .85], ['tutor-land-to-battlefield', .85]],
    [['landfall', 1], [/landfall|lands? you control enters?|number of lands you control/i, 1], ['land-count-matters', .9], [/additional lands?/i, .9]]);
  theme('draw', 'Drawing extra cards', 'Draws cards', 'Rewards drawing cards',
    [['draw-engine', 1], ['repeatable-pure-draw', 1], ['burst-draw', .9], ['wheel-one-sided', .8], ['cantrip', .5]],
    [['draw-matters', 1], ['second-draw-matters', 1], [/whenever you draw|second card (you draw )?each turn|cards in your hand/i, .9], ['hand-size-matters', .8]], { cmdGive: [] });
  theme('opdraw', 'Making opponents draw', 'Makes opponents draw', 'Rewards opponents drawing', [[/each player (draws|discards their hand)/i, 1], ['force-draw', .9], ['group-hug', .7]],
    [[/whenever (an opponent|a player) draws/i, 1]], { narrow: true });
  theme('blink', 'Enter effects and blinking', 'Lets you reuse enter effects', 'Has a useful effect when it enters',
    [['flicker-creature', 1], ['trigger-doubler', .8], ['flicker-slow', .7], ['rescue-creature', .5]], [[c => c.creature && /when(ever)? ~ enters/i.test(text(c)), .75]],
    { giveScale: 1.6, cmdGive: [['flicker-creature', 1], [/exile [^.]*(creature|permanent)[^.]*return (it|that card|them|those cards)/i, 1], [/enter(s|ing)[^.]*additional time/i, 1]], cmdCare: [[/when ~ enters/i, .45]] });
  theme('attack', 'Attacking with creatures', 'Helps your creatures attack', 'Rewards attacking',
    [['extra-combat-phase', 1], ['gives-haste', .6], ['keyword-anthem', .6], ['gives-menace', .5], ['gives-trample', .5], ['attack-trigger', .5]],
    [[/whenever (you attack|[^.]*creatures? you control attacks?)/i, 1], ['attacking-matters', .9], ['synergy-solo-attack', .7]], { cmdGive: [['extra-combat-phase', 1]], links: { tokens: .4 } });
  theme('saboteur', 'Combat damage to players', 'Gets damage through', 'Rewards dealing combat damage to players',
    [['gives-unblockable', 1], ['gives-double-strike', .8], ['gives-flying', .7], [c => c.creature && c.c <= 3 && (has(c, 'unblockable') || kw(c, 'Flying')), .7], ['gives-menace', .6], ['gives-trample', .5]],
    [[/creatures?( you control)? deals? combat damage to (a player|an opponent|one or more)/i, 1], ['gives-saboteur', .9], ['curiosity', .8]], { cmdGive: [['gives-unblockable', .8]] });
  theme('voltron', 'Powering up the commander', 'Makes your commander a bigger threat', '',
    [['gives-double-strike', 1], ['gives-unblockable', .9], [c => /Equipment/.test(c.front) && /equipped creature gets \+/i.test(c.o), .8], ['protects-creature', .7], [c => /Aura/.test(c.front) && /enchanted creature gets \+/i.test(c.o), .7], ['gives-trample', .5]], [],
    { cmdCare: [[/whenever ~ deals combat damage to (a player|an opponent)/i, .5], [/~ gets \+\d|equipped|enchanted by/i, .6], [c => num(c.p) >= 6 && c.c <= 6, .5], [/whenever ~ attacks/i, .4]], cmdGive: [], links: { equipment: .5 } });
  theme('tap', 'Reusing the commander’s tap ability', c => /\buntaps?\b/i.test(text(c)) ? 'Can untap your commander to use its ability again' : has(c, 'gives-haste') ? 'Gives haste, so your commander can use its ability at once' : 'Works with your commander’s activated ability', '',
    [[c => !any(c, 'theft-creature', 'theft', 'threaten') && /untaps? (target|another|all|each|up to|that|enchanted|equipped)[^.]*(creature|permanent)/i.test(text(c)), 1], [c => any(c, 'theft', 'threaten') && /untap/i.test(text(c)), .35], ['synergy-activated-ability', 1], [c => has(c, 'gives-haste') && !has(c, 'theft-creature'), .65]], [], { cmdCare: [[/\{T\}[^:\n]*:(?! add)/i, .6]], cmdGive: [] });
  theme('power', 'High power creatures', 'Has high power', 'Rewards high power', [[c => c.creature && num(c.p) >= 5, .9], [c => c.creature && num(c.p) === 4, .7]],
    [['ferocious', 1], [/power (4|5|6) or greater|greatest power|power greater than/i, 1], ['power-matters', .8]], { selfType: true });
  theme('toughness', 'High toughness and defenders', 'Has high toughness', 'Rewards high toughness', [[c => c.creature && num(c.q) >= 4 && num(c.q) > num(c.p), .9], [c => kw(c, 'Defender'), .8]],
    [['toughness-matters', 1], ['synergy-defender', 1], [/(equal to|total|greatest|its) toughness|with defender/i, 1]], { selfType: true });
  theme('legends', 'Legendary cards', 'Is legendary', 'Rewards legendary cards', [[type(/Legendary/), .8]],
    [['synergy-legendary', 1], [/(another|other|each|cast a|a) (nontoken )?legendary (creature|spell|permanent)|legendary (creatures|permanents|spells)|historic/i, 1], ['synergy-historic', .8]], { selfType: true, narrow: true });
  theme('walkers', 'Planeswalkers', 'Is a planeswalker', 'Helps planeswalkers', [[type(/Planeswalker/), 1]],
    [['synergy-planeswalker', 1], [/planeswalkers? you control|loyalty (abilit|counter)/i, .9], [/\bproliferate\b/i, .7]], { selfType: true });
  theme('poison', 'Poison', 'Gives poison counters', 'Rewards poison counters', [['poisonous', 1], [c => kw(c, 'Infect') || kw(c, 'Toxic'), 1]],
    [['synergy-poison', 1], [/\bproliferate\b/i, .9], [/poison counter/i, .8]], { narrow: true });
  theme('energy', 'Energy', 'Makes energy', 'Spends energy', [['energy-generator', 1], [/get \{E\}/, 1]], [[/pay [^.]*\{E\}/i, 1]], { narrow: true });
  theme('exile', 'Casting from exile', 'Lets you play cards from exile', 'Rewards casting from exile', [['repeatable-impulsive-draw', 1], ['long-term-impulsive-draw', .9], ['castable-from-exile', .7]],
    [['synergy-exile-cast', 1], [/(cast|play)[^.]* from exile|from anywhere other than your hand/i, 1]]);
  theme('theft', 'Using opponents’ cards', 'Takes opponents’ cards', 'Rewards using opponents’ cards', [['theft-creature', 1], ['theft-cast', 1]],
    [['synergy-theft', 1], [/you (don't|do not) own/i, 1]]);
  theme('flying', 'Flying creatures', c => c.creature && kw(c, 'Flying') ? 'Is a flying creature' : 'Makes flying creatures', 'Rewards flyers', [[/creature tokens? with flying/i, .9], [c => c.creature && kw(c, 'Flying'), .8]],
    [['synergy-flying', 1], [/creatures?( you control| spells)? with flying/i, 1]], { selfType: true });
  theme('bigspells', 'Expensive spells', 'Is an expensive, powerful card', 'Rewards expensive spells', [[c => !c.land && c.c >= 6, .9], [c => !c.land && c.c === 5, .6]],
    [['high-mana-value-matters', 1], [/mana value (4|5|6|7|8) or greater|creature card from [^.]* onto the battlefield|without paying (its|their) mana cost/i, .9]], { selfType: true });
  theme('colorless', 'Colorless cards', 'Is colorless', 'Rewards colorless cards', [[c => !c.land && !!c.m && !/[WUBRG]/.test(c.m), .7]],
    [['synergy-colorless', 1], [/colorless (creature|spell|permanent)/i, 1]], { selfType: true, narrow: true });
  theme('multicolor', 'Multicolored cards', 'Is multicolored', 'Rewards multicolored cards', [[c => !c.land && new Set(c.m.match(/[WUBRG]/g) || []).size > 1, .85]],
    [['synergy-multicolor', 1], [/multicolored/i, 1]], { selfType: true, narrow: true });
  theme('facedown', 'Face-down creatures', 'Can be played face down', 'Rewards face-down creatures', [['face-down-self', 1], [c => ['Morph', 'Megamorph', 'Disguise', 'Manifest', 'Manifest dread', 'Cloak'].some(k => kw(c, k)), 1]],
    [['synergy-face-down', 1], [/face-down|turned face up/i, .9]], { narrow: true });
  theme('lifepay', 'Paying life', 'Pays life for an advantage', 'Rewards losing life', [['life-for-cards', 1], ['life-payment', .9], ['burn-you', .6]],
    [['self-life-loss-matters', 1], [/whenever you lose life|if you lost life|life you lost/i, 1]], { narrow: true });
  theme('mana', 'Mana creatures and mana rocks', 'Taps for mana', 'Rewards making lots of mana', [['mana-dork', 1], ['mana-rock', 1]],
    [[/tap (a|an|another)[^.]* for mana|taps? for mana, (add|it produces)/i, 1], ['mana-sink', .4]], { cmdGive: [], cmdCare: [[/tap (a|an|another)[^.]* for mana|taps? for mana, (add|it produces)/i, 1]] });
  theme('flash', 'Playing on opponents’ turns', 'Can be cast on opponents’ turns', 'Rewards casting on opponents’ turns', [[c => kw(c, 'Flash'), 1], [type(/Instant/), .7]],
    [['off-turn-casting-matters', 1], ['synergy-flash', 1], [/during (an opponent's|each opponent's|opponents') turn|spells? [^.]*as though (it|they) had flash/i, .9]], { selfType: true });
  theme('goad', 'Making opponents fight', 'Pushes opponents into attacking', 'Rewards opponents attacking each other', [[/\bgoad/i, 1], ['force-attacker', .8]],
    [['synergy-goad', 1], ['attacking-opponents-matters', 1], [/attacks? one of your opponents|is goaded/i, 1]]);
  for (const n of ['Treasure', 'Food', 'Clue', 'Blood', 'Map', 'Powerstone'])
    theme('token-' + n.toLowerCase(), n + ' tokens', `Makes ${n} tokens`, `Uses ${n} tokens`,
      [[new RegExp(`creates? [^.]*${n} tokens?`, 'i'), 1], [c => n === 'Clue' && /\binvestigate/i.test(c.o), 1]],
      [['synergy-' + n.toLowerCase(), 1], [new RegExp(`(sacrifice|for each|whenever)[^.]*\\b${n}s?\\b`, 'i'), .9]], { narrow: true });

  for (const t of THEMES) {
    t.give = rule(t.giveRules); t.care = rule(t.careRules);
    t.cmdGiveRules = t.cmdGive || t.giveRules.filter(r => !t.selfType || typeof r[0] !== 'function');
    t.cmdCareRules = t.cmdCare || t.careRules;
    t.readGive = rule(t.cmdGiveRules); t.readCare = rule(t.cmdCareRules);
  }

  // Themes that depend on the commander: creature types, and the long tail of named mechanics.
  const PLURALS = { Elf: 'Elves', Dwarf: 'Dwarves', Wolf: 'Wolves', Werewolf: 'Werewolves', Mouse: 'Mice', Fungus: 'Fungi', Ally: 'Allies', Mercenary: 'Mercenaries', Fox: 'Foxes', Cyclops: 'Cyclopes', Pegasus: 'Pegasi', Phoenix: 'Phoenixes', Lynx: 'Lynxes', Merfolk: 'Merfolk', Eldrazi: 'Eldrazi', Kithkin: 'Kithkin', Octopus: 'Octopuses', Harpy: 'Harpies' };
  const plural = s => PLURALS[s] || (/s$/.test(s) ? s : s + 's');
  const typeReCache = new Map();
  const typeRe = s => { let r = typeReCache.get(s); if (!r) typeReCache.set(s, r = new RegExp(`\\b(${s}|${plural(s)})\\b`)); return r; };

  function typalTheme(s, strength, snippet) {
    const tag = 'typal-' + s.toLowerCase(), ps = plural(s);
    const careRe = new RegExp(`(other|each|all|another|target|an?|more) (attacking )?(${s}|${ps})\\b|\\b(${ps}) (you|creature)|\\b${s} (you control|creatures?|spells?|cards?)`);
    const makeRe = new RegExp(`creates? [^.]*\\b${s}\\b[^.]*tokens?`);
    const care = c => has(c, tag) ? 1 : careRe.test(text(c).replace(/creates? [^.]*tokens?/gi, '')) ? .8 : has(c, 'typal-choose') || /creature type of your choice|chosen type|shares? a creature type/i.test(c.o) ? .75 : 0;
    const give = c => c.creature && (c.subs.includes(s) || kw(c, 'Changeling')) ? 1 : makeRe.test(text(c)) ? .95 : 0;
    return { id: 'type-' + s, label: ps, g: c => c.creature && (c.subs.includes(s) || kw(c, 'Changeling')) ? `Is ${/^[AEIOU]/.test(s) ? 'an' : 'a'} ${s}` : `Makes ${ps}`, cr: `Rewards ${ps}`, give, care, strength, cares: true, snippet, typal: s };
  }

  const GENERIC_SKIP = new Set(['white', 'blue', 'black', 'red', 'green', 'colored', 'color-share', 'color-each', 'color-choose', 'color-every', 'commander', 'instant', 'sorcery', 'artifact-creature', 'enchantment-creature', 'basic', 'forest', 'island', 'swamp', 'mountain', 'plains', 'low-power', 'protection', 'target', 'bounce', 'tapped', 'untapped', 'playtest', 'sticker', 'name-sticker', 'art-sticker', 'attraction', 'sacrifice-self', 'blocker-self', 'blocker', 'no-flying', 'full-hand', 'exiling', 'multicolor-pair', 'color', 'transform', 'modal', 'land-graveyard']);
  const COMMON_KEYWORDS = /^(Flying|Trample|Haste|Vigilance|Deathtouch|Lifelink|Menace|Reach|First strike|Double strike|Ward|Hexproof|Indestructible|Protection|Partner.*|Equip|Enchant|Flash|Defender|Landfall|Mill|Scry|Treasure|Food|Investigate|Transform|Prowess|Fight|Choose a background|Doctor's companion|Friends forever|Eminence|Crew|Shroud|Constellation|Magecraft|Toxic|Infect|Proliferate|Goad|Madness|Changeling|Storm)$/i;
  function genericThemes(c) {
    const out = [], known = new Set(THEMES.flatMap(t => t.careRules.map(r => r[0]).filter(x => typeof x === 'string')));
    for (const i of c.tg || []) {
      const slug = db.tags[i];
      if (!slug.startsWith('synergy-') || known.has(slug) || GENERIC_SKIP.has(slug.slice(8))) continue;
      const word = slug.slice(8).replace(/-/g, ' '), re = new RegExp('\\b' + word, 'i');
      out.push({ id: slug, label: word[0].toUpperCase() + word.slice(1), g: `Has or provides ${word}`, cr: `Rewards ${word}`, strength: 2.6, cares: true,
        give: y => (y.k || []).some(k => k.toLowerCase() === word) || re.test(y.front) ? 1 : re.test(text(y)) ? .7 : 0, care: y => has(y, slug) ? 1 : 0, snippet: sentence(c, re) });
    }
    for (const k of c.k || []) {
      if (COMMON_KEYWORDS.test(k) || out.some(t => t.label.toLowerCase() === k.toLowerCase())) continue;
      out.push({ id: 'kw-' + k, label: k, g: `Also uses ${k}`, cr: `Also uses ${k}`, strength: 1.3, cares: true, give: y => kw(y, k) ? 1 : 0, care: () => 0, snippet: sentence(c, new RegExp('\\b' + k.replace(/[^\w ]/g, '.'), 'i')) });
    }
    return out;
  }

  const shortName = c => c.n.split(/,| \/\/ /)[0];
  function sentence(c, re) {
    for (const s of text(c).split(/\n|(?<=\.)\s+/)) if (re.test(s)) return s.replace(/~/g, shortName(c)).trim();
    return '';
  }
  function firstSnippet(c, rules) {
    for (const [t] of rules) if (t instanceof RegExp) { const s = sentence(c, t); if (s) return s; }
    return '';
  }

  // Read a commander's rules text and tags into weighted themes.
  function readCommander(c) {
    const found = new Map();
    for (const t of THEMES) {
      const care = t.readCare(c), give = t.readGive(c);
      if (care >= .4) found.set(t.id, Object.assign({}, t, { strength: 3 * care + (give ? .4 : 0), cares: true, snippet: firstSnippet(c, t.cmdCareRules) || firstSnippet(c, t.careRules) }));
      else if (give >= .5) found.set(t.id, Object.assign({}, t, { strength: 2 * give * (t.giveScale || 1), cares: false, snippet: firstSnippet(c, t.cmdGiveRules) || firstSnippet(c, t.giveRules) }));
    }
    const x = text(c), rest = x.replace(/creates? [^.]*tokens?[^.]*/gi, '').replace(/\b(non-?|isn't an? |becomes? an? |it's an? )\w+/gi, '');
    for (const s of db.types) {
      const re = typeRe(s);
      if (!re.test(x)) continue;
      const cares = re.test(rest) || has(c, 'typal-' + s.toLowerCase());
      if (cares || new RegExp(`creates? [^.]*\\b${s}\\b[^.]*tokens?`).test(x)) { const t = typalTheme(s, cares ? 3.6 : 1.4, sentence(c, re)); found.set(t.id, t); }
    }
    if (has(c, 'typal-choose') || /creature type of your choice|chosen type|shares? a creature type/i.test(c.o))
      for (const s of c.subs.slice(-2)) if (!found.has('type-' + s)) { const t = typalTheme(s, 2.6, sentence(c, /type/i)); found.set(t.id, t); }
    for (const t of genericThemes(c)) if (!found.has(t.id)) found.set(t.id, t);
    // A plain creature with nothing to build around: back the commander itself.
    if (!found.size && c.creature) found.set('voltron', Object.assign({}, THEMES.find(t => t.id === 'voltron'), { strength: 1.5, cares: true, snippet: '' }));
    for (const t of [...found.values()]) for (const id in t.links || {})
      if (!found.has(id)) found.set(id, Object.assign({}, THEMES.find(y => y.id === id), { strength: t.strength * t.links[id], cares: true, snippet: '', via: t.label }));
    return found;
  }

  function matchTheme(t, g, k) {
    return t.cares ? Math.max(g, k * .65) + Math.min(g, k) * .25 : Math.max(k, g * .55) + Math.min(g, k) * .25;
  }

  // Commander themes, weighed by how much of each the player's own cards can support.
  function analyse(cmds, pool, off = new Set()) {
    const merged = new Map();
    for (const c of cmds) for (const [id, t] of readCommander(c)) {
      const o = merged.get(id); t.from = c;
      if (!o) merged.set(id, t);
      else if (o.strength < t.strength) { t.strength += .5; merged.set(id, t); } else o.strength += .5;
    }
    const all = [...merged.values()].map(t => {
      t.hits = pool.reduce((n, c) => n + (matchTheme(t, t.give(c), t.care(c)) >= .45 ? 1 : 0), 0);
      t.raw = t.strength * (.1 + .9 * Math.min(1, t.hits / 14)); t.w = 0;
      return t;
    }).filter(t => t.hits > 0 || t.strength >= 2);
    all.sort((a, b) => b.raw - a.raw || b.strength - a.strength);
    const on = all.filter(t => !off.has(t.id) && t.hits > 0), top = on.length ? on[0].raw : 1;
    on.forEach((t, i) => { if (i < 6 && t.raw >= top * .22) t.w = t.raw / top; });
    return all;
  }

  // ------------------------------------------------------------ deck roles

  const ROLES = {
    ramp: { label: 'Ramp', target: 10, why: 'Gives you extra mana early' },
    draw: { label: 'Card draw', target: 10, why: 'Keeps cards in your hand' },
    removal: { label: 'Removal', target: 8, why: 'Deals with a problem card' },
    wipe: { label: 'Board wipes', target: 3, why: 'Clears the board when you are behind' },
    protect: { label: 'Protection', target: 3, why: 'Protects your commander and creatures' },
    win: { label: 'Win conditions', target: 4, why: 'Can end the game' },
  };
  const any = (c, ...t) => t.some(x => has(c, x));
  const helpers = { text, has, kw, num };
  const winHow = c => Wins.how(c, helpers); // how this card can end a game, or null
  function roles(c) {
    if (c._r) return c._r;
    const r = {};
    if (!c.land) {
      if (any(c, 'ramp', 'land-ramp', 'mana-rock', 'mana-dork')) r.ramp = c.c <= 3 ? 1 : c.c === 4 ? .7 : .35;
      else if (any(c, 'repeatable-treasures', 'cost-reducer')) r.ramp = .5;
      if (any(c, 'draw-engine', 'burst-draw', 'repeatable-pure-draw')) r.draw = 1;
      else if (any(c, 'repeatable-card-advantage', 'curiosity', 'life-for-cards', 'repeatable-impulsive-draw', 'wheel-one-sided')) r.draw = .8;
      else if (has(c, 'tutor-to-hand') && !any(c, 'tutor-land', 'tutor-land-basic')) r.draw = .6;
      const answers = any(c, 'removal-creature', 'removal-artifact', 'removal-enchantment', 'removal-nonland', 'removal-permanent', 'removal-planeswalker', 'counterspell');
      if (has(c, 'sweeper') && !has(c, 'mass-land-denial')) r.wipe = 1;
      if (answers && !(r.wipe && !has(c, 'spot-removal'))) r.removal = c.c <= 3 ? 1 : c.c <= 5 ? .75 : .5;
      if (r.removal && r.ramp && !any(c, 'mana-rock', 'mana-dork')) delete r.ramp; // e.g. Path to Exile: the extra land goes to the opponent
      if (any(c, 'protects-all', 'gives-hexproof', 'gives-indestructible', 'gives-shroud')) r.protect = 1;
      else if (any(c, 'protects-creature', 'protects-permanent', 'gives-protection', 'change-target')) r.protect = .75;
      const w = winHow(c);
      if (w && w.v >= .5) r.win = w.v;
    }
    return (c._r = r);
  }

  // General card quality from how often Commander players use it (Scryfall's copy of the EDHREC rank).
  const MAXR = 33000;
  const quality = c => c.r ? Math.max(0, 1 - Math.log(1 + c.r / 60) / Math.log(1 + MAXR / 60)) : .1;
  const needsExtras = c => /\bAttractions?\b|\bstickers?\b|\bContraptions?\b|\bante\b/i.test(text(c));
  const CURVE = [0, 8, 17, 15, 10, 6, 4, 2]; // wanted nonland cards at mana value 1..7+ (0 counts as 1)
  const slot = c => Math.max(1, Math.min(7, Math.floor(c.c)));

  // ------------------------------------------------------------ deck building

  function score(c, ctx) {
    const hits = [];
    for (const t of ctx.themes) if (t.w > 0) { const g = t.give(c), k = t.care(c), m = matchTheme(t, g, k); if (m >= .3) hits.push({ t, v: m * t.w, g, k }); }
    hits.sort((a, b) => b.v - a.v);
    const syn = hits.reduce((s, h, i) => s + h.v * [1, .5, .25, .12][Math.min(i, 3)], 0);
    let v = 3 * syn * (.7 + .3 * quality(c)) + 1.5 * quality(c) + (c.r ? (Object.keys(roles(c)).length ? 1.6 : .3) * Math.max(0, 1 - c.r / 400) : 0); // the last part keeps staple ramp, draw and removal in
    if (/you lose the game|exile (all cards from )?your library|sacrifice ~ unless|skip your (next )?(draw|untap)/i.test(text(c))) v -= 1.2; // real drawbacks
    if (needsExtras(c)) v -= 4;
    if (has(c, 'combat-trick') && syn < .5) v -= 1;
    if (has(c, 'single-minded-color-hate') || has(c, 'mass-land-denial')) v -= 1.2;
    if (/\bAura\b/.test(c.front) && syn < .5 && !roles(c).removal) v -= .7;
    // A payoff for a creature type or card type this deck isn't built around is a dead card here.
    if (c.tg) for (const i of c.tg) {
      const s = db.tags[i];
      if (s.startsWith('typal-') && ctx.typeTags.has(s) && !ctx.typals.has(s)) { v -= 1.3; break; }
    }
    for (const t of THEMES) if (t.narrow && !ctx.active.has(t.id) && t.care(c) >= .9) { v -= .7; break; }
    if (c.c > 7) v -= (c.c - 7) * .3;
    return { syn, hits, base: v };
  }

  function reason(c, s, cmds) {
    const out = [], r = roles(c);
    for (const h of s.hits.slice(0, 2)) {
      const asGive = h.t.cares ? h.g >= h.k * .65 : h.g * .55 > h.k, line = asGive ? (typeof h.t.g === 'function' ? h.t.g(c) : h.t.g) : h.t.cr, who = shortName(h.t.from || cmds[0]);
      if (!line || h.v < .12) continue;
      const tail = out.length ? '' : h.t.via ? `, which supports ${h.t.via[0].toLowerCase() + h.t.via.slice(1)}` :
        h.t.cares ? (h.t.care(c) === 0 && !h.t.cr ? '' : asGive ? `, which ${who} wants` : `, the same plan as ${who}`) : asGive ? `, adding to what ${who} does` : `, and ${who} supplies that`;
      out.push(line + tail);
    }
    for (const k of Object.keys(r).sort((a, b) => r[b] - r[a]).slice(0, 2)) if (r[k] >= .5) out.push(k === 'win' ? 'Can win: ' + Wins.KINDS[winHow(c).kind].title.toLowerCase() : ROLES[k].why);
    if (c.backLand) out.push('Can be played as a land if you need one');
    if (!out.length) out.push((c.creature ? 'A solid creature' : 'A generally useful card') + ' in these colors; it fills a gap rather than adding synergy');
    return out.join('. ') + '.';
  }

  function landColors(c, ci, typal) {
    let cols = [...(c.pm || '')].filter(x => ci.includes(x));
    // "Spend this mana only on..." counts as a color source only in a creature-type deck that can use it.
    if (/Spend this mana only/i.test(c.o) && !(typal && /chosen type/i.test(c.o))) cols = [];
    if (/search your library for (a|an|up to)[^.]*\b(land|Plains|Island|Swamp|Mountain|Forest)\b/i.test(c.o)) {
      const named = COLORS.filter(x => new RegExp('\\b' + BASIC_FOR[x] + '\\b').test(c.o));
      cols = cols.concat((named.length ? named : COLORS).filter(x => ci.includes(x)));
    }
    if (/commander's color identity/i.test(c.o)) cols = cols.concat([...ci]);
    return [...new Set(cols)];
  }
  const entersTapped = c => /enters tapped/i.test(c.o) && !/you may pay|unless|if you don't/i.test(c.o);

  function build(opts) {
    // `held` has owned cards that are not available, with the reason: they are in another saved deck.
    const { commanders: cmds, owned, freeBasics = false, exclude = new Set(), include = new Set(), themesOff = new Set(), held = new Map() } = opts;
    const ci = identity(cmds), isCmd = new Set(cmds.map(c => c.i));
    const usable = [];
    for (const [id, q] of owned) {
      const c = db.byId.get(id);
      if (c && q > 0 && c.l === 1 && !isCmd.has(id) && inIdentity(c, ci) && !exclude.has(id) && !isMeldResult(c)) usable.push(c);
    }
    const pool = usable.filter(c => !c.land), landPool = usable.filter(c => c.land);
    const themes = analyse(cmds, pool, themesOff), active = new Set(themes.filter(t => t.w > 0).map(t => t.id));
    const ctx = { themes, active, typals: new Set(themes.filter(t => t.typal && t.w > 0).map(t => 'typal-' + t.typal.toLowerCase())), typeTags: new Set([...db.types].map(t => 'typal-' + t.toLowerCase())) };
    const info = new Map(pool.map(c => [c, score(c, ctx)]));
    const creatureGoal = themes.some(t => (t.id === 'spells' || t.id === 'noncreature') && t.w > .5) ? 12 : 24;

    const picked = new Map(), have = {}, curve = Array(8).fill(0), kinds = new Map(); let creatures = 0, n = 0;
    const reset = () => { picked.clear(); kinds.clear(); curve.fill(0); creatures = 0; n = 0; for (const k in ROLES) have[k] = 0; };
    reset();
    const left = c => Math.min(owned.get(c.i), copyLimit(c)) - (picked.get(c) || 0);
    const take = c => {
      picked.set(c, (picked.get(c) || 0) + 1); n++; curve[slot(c)]++; if (c.creature) creatures++;
      const r = roles(c); for (const k in r) if (r[k] >= .5) have[k]++;
      if (r.win >= .5) kinds.set(winHow(c).kind, (kinds.get(winHow(c).kind) || 0) + 1);
    };
    const value = c => {
      const s = info.get(c), r = roles(c); let v = s.base;
      for (const k in r) {
        const t = ROLES[k].target, gap = (t - have[k]) / t;
        v += gap > 0 ? r[k] * 1.5 * Math.min(1, .35 + gap) : -.25 * r[k] * Math.min(4, have[k] - t + 1) * (s.syn > .4 ? .2 : 1);
      }
      if (r.win >= .5 && !kinds.has(winHow(c).kind)) v += kinds.size < 3 ? .6 : .2; // a different way to win is a real backup
      const over = curve[slot(c)] - CURVE[slot(c)];
      if (over >= 0) v -= .25 + .12 * over;
      if (c.creature) v += creatures < creatureGoal ? .35 : -.1;
      const dup = picked.get(c) || 0;
      if (dup) v = s.syn > .4 ? v - dup * .12 : -5;
      return v;
    };
    const best = filter => {
      let b = null, bv = -Infinity;
      for (const c of pool) { if (left(c) <= 0 || (filter && !filter(c))) continue; const v = value(c); if (v > bv) { bv = v; b = c; } }
      return b;
    };

    const slots = 100 - cmds.length;
    const fillNonland = want => {
      for (const id of include) { const c = db.byId.get(id); if (info.has(c) && !picked.has(c) && n < want) take(c); }
      // First make sure each job in the deck is mostly covered, neediest first...
      const dry = new Set();
      while (n < want) {
        const need = Object.keys(ROLES).filter(k => !dry.has(k) && have[k] < Math.ceil(ROLES[k].target * .75)).sort((a, b) => have[a] / ROLES[a].target - have[b] / ROLES[b].target)[0];
        if (!need) break;
        const c = best(x => roles(x)[need] >= .5 && info.get(x).base > -1);
        if (c) take(c); else dry.add(need);
      }
      // ...then fill up with whatever adds most.
      while (n < want) { const c = best(); if (!c) break; take(c); }
    };

    // Land count follows the average cost of the spells (Frank Karsten's 100-card formula), less half a land for each other ramp card costing 3 or less unless the deck wants lands, kept between 33 and 38.
    const landsFor = () => {
      const list = [...picked].flatMap(([c, q]) => Array(q).fill(c)).concat(cmds);
      const avg = list.reduce((s, c) => s + Math.min(c.c, 8), 0) / Math.max(1, list.length);
      const cheap = list.filter(c => c.c <= 2 && (roles(c).ramp || roles(c).draw || has(c, 'cantrip'))).length;
      const mdfc = list.filter(c => c.backLand).length;
      const ramp3 = list.filter(c => c.c <= 3 && (roles(c).ramp || 0) >= .5 && !(c.c <= 2 && (roles(c).ramp || roles(c).draw))).length;
      return Math.round(Math.max(33, Math.min(38, 31.42 + 3.13 * avg - .28 * cheap - (active.has('lands') ? 0 : .5 * ramp3))) - Math.min(3, mdfc * .6));
    };
    let landGoal = 37;
    fillNonland(slots - landGoal);
    const refined = landsFor();
    if (refined !== landGoal) { landGoal = refined; reset(); fillNonland(slots - landGoal); }

    // Last look: swap a card for an owned one left on the side whenever that raises the deck's score (the same things the
    // report counts) without costing the deck much by the builder's own measure. So the report has no better owned card to point at.
    const untake = c => {
      const q = picked.get(c) - 1; q ? picked.set(c, q) : picked.delete(c); n--; curve[slot(c)]--; if (c.creature) creatures--;
      const r = roles(c); for (const k in r) if (r[k] >= .5) have[k]--;
      if (r.win >= .5) { const k = winHow(c).kind, q2 = kinds.get(k) - 1; q2 ? kinds.set(k, q2) : kinds.delete(k); }
    };
    const clamp = x => Math.max(0, Math.min(1, x)), jobsOf = c => Object.keys(ROLES).map(k => (roles(c)[k] || 0) >= .5 ? 1 : 0);
    const facts = c => ({ c, q: quality(c), s: Math.min(1, info.get(c).syn), m: Math.min(c.c, 8), j: jobsOf(c) });
    const worth = (q, s, m, h) => 38 * clamp((q / n - .25) / .5) + 37 * clamp(s / n) + 4 * clamp((4.6 - m / n) / 1.6) + (ci.length > 1 ? 2 : 3.2) * clamp(h[0] / 10) + 4 * clamp(h[1] / 10) + 2.8 * clamp(h[2] / 8) + 1.2 * clamp(h[3] / 3) + 2 * clamp(h[4] / 3) + 1.8 * clamp(h[5] / 5);
    const polish = () => {
      if (!n) return;
      const key = f => .76 * f.q + .37 * f.s + .1 * Math.max(...f.j), side = pool.filter(c => !picked.has(c) && info.get(c).base > -.5).map(facts).sort((a, b) => key(b) - key(a));
      const near = new Set(side.slice(0, 50)); Object.keys(ROLES).forEach((k, i) => side.filter(f => f.j[i]).slice(0, 6).forEach(f => near.add(f)));
      for (let round = 0; round < 15; round++) {
        const inside = [...picked].flatMap(([c, q]) => Array(q).fill(facts(c))), h = Object.keys(ROLES).map((k, i) => inside.reduce((a, f) => a + f.j[i], 0));
        const add = k => inside.reduce((a, f) => a + f[k], 0), q = add('q'), s = add('s'), m = add('m'), now = worth(q, s, m, h), pairs = [];
        for (const o of inside) if (!include.has(o.c.i) && picked.get(o.c) === 1) for (const f of near) if (!picked.has(f.c)) {
          const gain = worth(q - o.q + f.q, s - o.s + f.s, m - o.m + f.m, h.map((x, i) => x - o.j[i] + f.j[i])) - now;
          if (gain > .12) pairs.push({ o: o.c, f: f.c, gain });
        }
        pairs.sort((a, b) => b.gain - a.gain);
        const good = pairs.slice(0, 60).find(({ o, f }) => { untake(o); const fine = value(f) >= value(o) - .45; take(o); return fine; });
        if (!good) break;
        untake(good.o); take(good.f);
      }
    };
    polish();

    // ---- lands
    const pips = {}; let pipSum = 0;
    for (const [c, q] of [...picked, ...cmds.map(c => [c, 3])]) for (const m of c.m.match(/\{[^}]+\}/g) || []) for (const x of ci) if (m.includes(x)) { pips[x] = (pips[x] || 0) + q; pipSum += q; }
    for (const x of ci) if (!pips[x]) { pips[x] = 1; pipSum++; }
    const lands = new Map(), src = {}; let ln = 0;
    const addLand = (c, why) => { const e = lands.get(c) || { qty: 0, why }; e.qty++; lands.set(c, e); ln++; for (const x of landColors(c, ci, ctx.typals.size > 0)) src[x] = (src[x] || 0) + 1; };
    const basics = landPool.filter(c => c.basic);
    const basicLeft = new Map(basics.map(c => [c, owned.get(c.i)]));
    const landValue = c => {
      const cols = landColors(c, ci, ctx.typals.size > 0).length, s = score(c, ctx);
      let v = (ci.length > 1 ? cols * 1.1 : cols * .9) + quality(c) * 1.8 + Math.min(1.2, s.syn) * .9 - (entersTapped(c) ? .6 : 0);
      if (!cols) v -= ci.length > 1 ? .9 : .3;
      if (!c.pm && !cols) v -= .8;
      if (!cols && (/in addition to (its|their) other land types/.test(c.o) || (c.pm && !c.pm.includes('C')))) v -= 3; // only helps other colors
      if (ci.length === 1 && cols && ((c.pm || '').replace('C', '').length > 1 || !c.pm) && s.syn < .3) v -= 2; // color fixing does nothing in a one-color deck
      if (needsExtras(c)) v -= 3;
      for (const t of THEMES) if (t.narrow && !active.has(t.id) && t.care(c) >= .9) { v -= .8; break; }
      return v;
    };
    const ranked = landPool.filter(c => !c.basic).map(c => ({ c, v: landValue(c), cols: landColors(c, ci, ctx.typals.size > 0).length })).sort((a, b) => b.v - a.v);
    const landWhy = (c, cols) => cols >= 2 ? `Makes ${cols === ci.length ? 'all' : cols} of your colors${entersTapped(c) ? ', though it enters tapped' : ''}.` :
      cols === 1 ? (ci.length > 1 ? 'Makes one of your colors and does something extra.' : 'Makes your color and does something extra.') : 'A utility land with a useful ability.';
    const basicGoal = ci.length <= 1 ? 27 : [0, 0, 16, 11, 8, 6][ci.length];
    let plain = 0; const plainMax = ci.length <= 1 ? 6 : ci.length === 2 ? 4 : 2;
    for (const { c, cols } of ranked) if (include.has(c.i) && ln < landGoal) { addLand(c, landWhy(c, cols)); if (!cols) plain++; } // lands the player chose come first
    for (const { c, v, cols } of ranked) {
      if (ln >= landGoal - basicGoal) break;
      if (lands.has(c)) continue;
      if (v < (cols > 1 ? .9 : 1.05)) continue;
      if (!cols && ++plain > plainMax) continue;
      addLand(c, landWhy(c, cols));
    }
    const colorNeed = s => (ci ? [...ci] : ['C']).sort((a, b) => (s[a] || 0) / (pips[a] || 1) - (s[b] || 0) / (pips[b] || 1));
    const pickBasic = () => {
      for (const x of colorNeed(src)) {
        const std = db.byName.get(norm(BASIC_FOR[x]));
        if (freeBasics && !exclude.has(std.i)) return std;
        const options = basics.filter(c => (x === 'C' ? !c.ci : c.ci === x) && basicLeft.get(c) > 0);
        if (options.length) return options.sort((a, b) => basicLeft.get(b) - basicLeft.get(a))[0];
      }
      return null;
    };
    const fillLands = want => {
      while (ln < want) {
        const b = pickBasic();
        if (b) { addLand(b, 'Basic land, split to match the colors your spells need.'); basicLeft.set(b, (basicLeft.get(b) || 0) - 1); continue; }
        const extra = ranked.find(x => !lands.has(x.c));
        if (!extra) break;
        addLand(extra.c, landWhy(extra.c, extra.cols));
      }
    };
    fillLands(landGoal);
    // Short on spells: up to 42 lands. Slightly short on lands: make up the rest with spells, but never below 33 lands.
    if (n + ln < slots && ln >= landGoal) fillLands(Math.min(42, slots - n));
    if (n + ln < slots && ln >= 33) fillNonland(slots - ln);

    // ---- result
    const total = cmds.length + n + ln, cards = [];
    for (const [c, qty] of picked) {
      const s = info.get(c), r = roles(c), small = k => r[k] * (ROLES[k].target < 5 ? 1.05 : 1);
      const jobs = Object.keys(r).filter(k => r[k] >= .5), main = jobs.slice().sort((a, b) => small(b) - small(a))[0];
      cards.push({ card: c, qty, group: main ? ROLES[main].label : s.syn >= .3 ? 'Synergy' : 'Other', roles: jobs, syn: s.syn, why: reason(c, s, cmds) });
    }
    cards.sort((a, b) => b.syn - a.syn || a.card.n.localeCompare(b.card.n));
    for (const [c, e] of [...lands].sort((a, b) => a[0].basic - b[0].basic || a[0].n.localeCompare(b[0].n))) cards.push({ card: c, qty: e.qty, group: 'Lands', roles: [], syn: 0, why: e.why });
    const bench = pool.filter(c => !picked.has(c)).map(c => ({ card: c, v: value(c), why: reason(c, info.get(c), cmds) })).sort((a, b) => b.v - a.v).slice(0, 30);

    // Owned cards that could help with each job, for the report's suggestions.
    const spares = {};
    for (const k in ROLES) spares[k] = pool.filter(c => !picked.has(c) && roles(c)[k] >= .5 && info.get(c).base > -1).map(c => ({ c, v: info.get(c).base + roles(c)[k] * 1.5 })).sort((a, b) => b.v - a.v).slice(0, 12).map(x => x.c);

    const missing = [], notes = [];
    for (const c of cmds) if (!owned.get(c.i)) missing.push(held.has(c.i) ? `${c.n} can’t lead this deck yet. ${held.get(c.i)}` : `Your commander, ${c.n}, is not in your collection.`);
    if (total < 100) {
      const gap = 100 - total, landGap = Math.min(gap, Math.max(0, landGoal - ln));
      const where = ci ? [...ci].map(x => COLOR_NAME[x]).join('/') + ' or colorless' : 'colorless';
      if (landGap) {
        const want = {}, s2 = Object.assign({}, src);
        for (let i = 0; i < landGap; i++) { const x = colorNeed(s2)[0]; s2[x] = (s2[x] || 0) + 1; want[x] = (want[x] || 0) + 1; }
        missing.push(`${landGap} more lands: your collection has ${ln} usable lands and this deck wants ${landGoal}. Adding ${Object.entries(want).map(([x, q]) => `${q} ${BASIC_FOR[x]}`).join(', ')} would do it.`);
      }
      if (gap > landGap) missing.push(`${gap - landGap} more ${where} nonland cards: you own ${n} usable ones and this deck wants ${slots - landGoal}.`);
    }
    for (const k in ROLES) if (have[k] < Math.ceil(ROLES[k].target * .6)) notes.push(`${ROLES[k].label}: ${have[k]} found, about ${ROLES[k].target} is normal. Your collection has few in these colors.`);
    if (total === 100 && ln < landGoal) notes.push(`Lands: ${ln} found, ${landGoal} would be better.`);
    if (ci.length > 1) for (const x of ci) if ((src[x] || 0) < 9 + Math.round(6 * pips[x] / pipSum)) notes.push(`Only ${src[x] || 0} lands make ${COLOR_NAME[x]} mana, so ${COLOR_NAME[x]} cards may get stuck in hand.`);
    if (!themes.some(t => t.w > 0)) notes.push('No clear synergy theme was found in this commander’s text that your collection can support, so the deck is mostly good general cards.');
    // Cards the player chose that could not go in, and why.
    const inDeck = new Set(cards.map(e => e.card.i)), unfit = [];
    for (const id of include) { const c = db.byId.get(id); if (c && !inDeck.has(id) && !isCmd.has(id)) unfit.push({ card: c, why: cantUse(c, ci, owned, held) || 'There is no room left. Take out another card you chose.' }); }

    // Cards the player doesn't own that would help this deck most, best first: enough to finish it, or `count` upgrades.
    // Cards from the official Game Changers list are left out, because they move a deck to a stronger table.
    const wants = count => {
      const can = c => c.l === 1 && c.r && c.r <= 12000 && !c.g && !c.basic && !(owned.get(c.i) > 0) && !held.has(c.i) && !isCmd.has(c.i) && !exclude.has(c.i) && inIdentity(c, ci) && !isMeldResult(c);
      const cand = db.cards.filter(can), out = [], put = (c, why) => out.push({ card: c, why });
      const short = ci.length > 1 && total === 100 ? [...ci].filter(x => (src[x] || 0) < 9 + Math.round(6 * pips[x] / pipSum)) : [];
      if (short.length) for (const c of cand.filter(c => c.land && !entersTapped(c) && short.some(x => landColors(c, ci, false).includes(x))).sort((a, b) => landValue(b) - landValue(a)).slice(0, Math.min(3, count))) put(c, landWhy(c, landColors(c, ci, false).length));
      // Themes are read again with every card in view, so a plan the player owns no cards for yet still counts.
      const spells = cand.filter(c => !c.land), th = analyse(cmds, pool.concat(spells), themesOff), cx = { themes: th, active: new Set(th.filter(t => t.w > 0).map(t => t.id)), typals: new Set(th.filter(t => t.typal && t.w > 0).map(t => 'typal-' + t.typal.toLowerCase())), typeTags: ctx.typeTags };
      for (const c of spells) info.set(c, score(c, cx));
      const near = spells.sort((a, b) => info.get(b).base - info.get(a).base).slice(0, 400);
      while (out.length < count) {
        let b = null, bv = -Infinity;
        for (const c of near) if (!picked.has(c)) { const v = value(c); if (v > bv) { bv = v; b = c; } }
        if (!b) break;
        take(b); put(b, reason(b, info.get(b), cmds));
      }
      return out;
    };
    const changers = cmds.concat(cards.map(e => e.card)).filter(c => c.g).map(c => c.n);
    // Why an owned card is not in this deck, in one or two plain sentences. Counted now, before the shopping list changes the numbers.
    const final = { have: Object.assign({}, have), curve: curve.slice() };
    const whyNot = c => {
      if (isCmd.has(c.i) || inDeck.has(c.i)) return '';
      const no = cantUse(c, ci, owned, held); if (no) return no;
      if (exclude.has(c.i)) return 'You swapped it out of this deck.';
      if (c.land) return c.basic ? 'The deck has enough basic lands.' : landColors(c, ci, false).length < 1 && ci.length ? 'It doesn’t make this deck’s colors, and too many lands like that leave cards stuck in your hand.' : 'The lands in the deck suit it better, or it has enough of them.';
      const s = info.get(c), r = roles(c); if (!s) return '';
      const mid = nl.reduce((a, e) => a + Math.min(1, e.syn) * e.qty, 0) / Math.max(1, n), out = [], full = Object.keys(r).filter(k => r[k] >= .5 && final.have[k] >= ROLES[k].target);
      if (s.syn < .3) out.push('It does little for what this commander wants.'); else if (s.syn < mid * .8) out.push('It helps the plan, but less than the cards that made it.');
      if (full.length) out.push(`The deck already has ${final.have[full[0]]} cards for ${ROLES[full[0]].label.toLowerCase()}.`);
      if (c.c >= 4 && final.curve[slot(c)] >= CURVE[slot(c)]) out.push(`It already has ${final.curve[slot(c)]} cards that cost ${slot(c) === 7 ? '7 or more' : slot(c)}, and more would make it slow.`);
      if (out.length < 2 && quality(c) < .35) out.push('Few people play it in Commander, which usually means there are stronger choices.');
      return out.slice(0, 2).join(' ') || 'It was close. The cards that made it came out a little better overall.';
    };
    const nl = cards.filter(e => !e.card.land), fit = nl.reduce((a, e) => a + Math.min(1, e.syn) * e.qty, 0) / Math.max(1, n);
    let wanted; // worked out once, when asked for
    const deck = { commanders: cmds, cards, themes, bench, spares, missing, notes, changers, landGoal, unfit, whyNot, wants: () => wanted || (wanted = wants(total < 100 ? 100 - total : 10)),
      stats: { total, landGoal, lands: ln, nonlands: n, creatures, have: Object.assign({}, have), curve: curve.slice(), sources: src, pips, fit, pool: pool.length, synergy: cards.filter(e => e.syn >= .3).reduce((a, e) => a + e.qty, 0) } };
    deck.check = validate(deck, owned, { freeBasics });
    return deck;
  }

  // Counts a finished list of cards without choosing any, for a saved deck that changed by a card or two.
  function tally(cmds, list, poolCards, themesOff) {
    const ci = identity(cmds), mine = list.map(e => e.card), pool = [...new Set(mine.concat(poolCards.filter(c => c.l === 1 && inIdentity(c, ci) && !cmds.includes(c))))].filter(c => !c.land);
    const themes = analyse(cmds, pool, themesOff), on = themes.filter(t => t.w > 0), typals = new Set(on.filter(t => t.typal).map(t => 'typal-' + t.typal.toLowerCase()));
    const ctx = { themes, active: new Set(on.map(t => t.id)), typals, typeTags: new Set([...db.types].map(t => 'typal-' + t.toLowerCase())) };
    const have = {}, curve = Array(8).fill(0), sources = {}, pips = {}; let n = 0, ln = 0, creatures = 0, fit = 0; for (const k in ROLES) have[k] = 0;
    const cards = list.map(({ card: c, qty }) => {
      const s = score(c, ctx);
      if (c.land) { ln += qty; const cols = landColors(c, ci, typals.size > 0); for (const x of cols) sources[x] = (sources[x] || 0) + qty; return { card: c, qty, group: 'Lands', syn: 0, why: c.basic ? 'Basic land.' : cols.length > 1 ? `Makes ${cols.length} of your colors.` : cols.length ? 'Makes your color and does something extra.' : 'A utility land with a useful ability.' }; }
      const r = roles(c), jobs = Object.keys(r).filter(k => r[k] >= .5), small = k => r[k] * (ROLES[k].target < 5 ? 1.05 : 1), main = jobs.slice().sort((a, b) => small(b) - small(a))[0];
      n += qty; curve[slot(c)] += qty; if (c.creature) creatures += qty; fit += Math.min(1, s.syn) * qty; for (const k of jobs) have[k] += qty;
      for (const m of c.m.match(/\{[^}]+\}/g) || []) for (const x of ci) if (m.includes(x)) pips[x] = (pips[x] || 0) + qty;
      return { card: c, qty, group: main ? ROLES[main].label : s.syn >= .3 ? 'Synergy' : 'Other', syn: s.syn, why: reason(c, s, cmds) };
    });
    return { cards, stats: { total: cmds.length + n + ln, landGoal: 36, lands: ln, nonlands: n, creatures, have, curve, sources, pips, fit: fit / Math.max(1, n), pool: pool.length, synergy: cards.filter(e => e.syn >= .3).reduce((a, e) => a + e.qty, 0) } };
  }

  // Which cards go together: some feed a theme and others are rewarded by it. Used without a commander.
  const FEEDS = .7, line = (t, c) => typeof t.g === 'function' ? t.g(c) : t.g;
  // Cards that name a kind of card only to stop, tax or destroy it don't reward it.
  const HOSTILE = /counter (target|up to|all|each)|spells?[^.]* costs? \{?\w+\}? more|can't (cast|be cast)|whenever (a player|an opponent) casts a noncreature|(destroy|exile) (target|all|each|up to)/i;
  const KINDS = new Set(['noncreature', 'spells', 'artifacts', 'enchantments', 'equipment', 'auras', 'vehicles', 'walkers', 'legends', 'multicolor', 'colorless', 'flying', 'power', 'flash', 'bigspells']);
  const FRIENDLY = /you control|whenever you|you cast|costs? \{?\w+\}? less|search your library|copy (target|that|it)|magecraft|constellation|your graveyard/i;
  const paysOff = (t, c) => t.care(c) >= (t.typal ? .8 : .75) && !(KINDS.has(t.id) && HOSTILE.test(text(c)) && !FRIENDLY.test(text(c)));
  // Creature types that at least one of these cards rewards by name.
  function rewardedTypes(cards) {
    const bySlug = new Map([...db.types].map(s => ['typal-' + s.toLowerCase(), s])), out = new Set();
    for (const c of cards) for (const i of c.tg || []) if (bySlug.has(db.tags[i])) out.add(bySlug.get(db.tags[i]));
    return [...out];
  }
  function synergies(cards) {
    const out = [];
    for (const t of THEMES.concat(rewardedTypes(cards).map(s => typalTheme(s, 1, '')))) {
      const pay = cards.filter(c => paysOff(t, c)); if (!pay.length) continue;
      const feed = cards.filter(c => !c.basic && t.give(c) >= FEEDS && !pay.includes(c));
      // One reward card with almost nothing to feed it is not a plan yet.
      if (feed.length + pay.length < 4 || !feed.length) continue;
      const played = (a, b) => (a.r || 1e6) - (b.r || 1e6);
      out.push({ id: t.id, label: t.label, pay: pay.sort(played).map(c => ({ card: c, why: t.cr || line(t, c) })), feed: feed.sort((a, b) => t.give(b) - t.give(a) || played(a, b)).map(c => ({ card: c, why: line(t, c) })) });
    }
    return out.sort((a, b) => Math.sqrt(b.pay.length) * Math.log(1 + b.feed.length) - Math.sqrt(a.pay.length) * Math.log(1 + a.feed.length));
  }
  // Being colorless, expensive or legendary is a weak reason to pair two cards.
  const BROAD = new Set(['colorless', 'multicolor', 'noncreature', 'bigspells', 'legends', 'flash', 'power', 'mana']);
  // The cards that go best with one card. Themes that few cards share say more than themes nearly every card has.
  function goesWith(card, cards, count = 8) {
    const others = cards.filter(c => c !== card && c.l === 1 && !c.basic), found = new Map(), small = s => s[0].toLowerCase() + s.slice(1);
    const kinds = rewardedTypes([card]).concat(card.creature ? card.subs : []).filter((s, i, a) => db.types.has(s) && a.indexOf(s) === i);
    for (const t of THEMES.concat(kinds.map(s => typalTheme(s, 1, '')))) {
      // What a card's own rules reward matters more than what it merely is, such as "a Goblin" or "an artifact".
      const pays = paysOff(t, card), own = !pays && (t.selfType || (t.typal && card.subs.includes(t.typal))) ? .4 : pays ? 2 : 1;
      const add = (list, how) => { const w = own * (BROAD.has(t.id) ? .35 : 1) / Math.log(3 + list.length); for (const [c, v] of list) { const o = found.get(c) || { card: c, v: 0, best: 0, why: '' }; o.v += v * w; if (v * w > o.best) { o.best = v * w; o.why = how(c); } found.set(c, o); } };
      const g = t.give(card);
      if (pays) add(others.map(c => [c, t.give(c)]).filter(x => x[1] >= FEEDS), c => `${line(t, c)}, which this card rewards.`);
      if (g >= FEEDS && !card.basic) add(others.filter(c => paysOff(t, c)).map(c => [c, t.care(c) * g]), c => `${t.cr || line(t, c)}, and this card helps with that.`);
    }
    // Cards that share its colors fit in more of the same decks.
    const near = c => !c.ci || [...c.ci].every(x => card.ci.includes(x)) ? 1 : !card.ci || [...card.ci].every(x => c.ci.includes(x)) ? .85 : [...c.ci].some(x => card.ci.includes(x)) ? .6 : .35;
    return [...found.values()].map(o => Object.assign(o, { v: o.v * near(o.card) * (.7 + .3 * quality(o.card)) })).sort((a, b) => b.v - a.v).slice(0, count);
  }

  // Why a card can't go in a deck of these colors, or '' when it can.
  function cantUse(c, ci, owned, held) {
    if (c.l !== 1) return c.l === 2 ? 'Banned in Commander.' : 'Not legal in Commander.';
    if (!inIdentity(c, ci)) return 'Outside your commander’s colors.';
    if (!(owned.get(c.i) > 0)) return held && held.get(c.i) || 'You don’t own this card.';
    return '';
  }

  // How many of the 100 cards the player could fill for each commander, without building every deck.
  function reach(cmds, owned, freeBasics) {
    const by = new Map(), count = ci => {
      if (!by.has(ci)) {
        let spell = 0, land = 0;
        for (const [id, q] of owned) { const c = db.byId.get(id); if (!c || q <= 0 || c.l !== 1 || !inIdentity(c, ci) || isMeldResult(c)) continue; const k = Math.min(q, copyLimit(c)); if (c.land) land += k; else spell += k; }
        by.set(ci, { spell, land });
      }
      return by.get(ci);
    };
    const out = new Map();
    for (const c of cmds) { const o = count(c.ci), spell = o.spell - (owned.get(c.i) > 0 && !c.land ? 1 : 0); out.set(c, Math.min(100, 1 + Math.min(66, spell) + Math.min(42, freeBasics ? 42 : o.land))); }
    return out;
  }

  // How well each of these cards works with a commander, from 0 up. Cards outside its colors are left out.
  function fits(cmds, cards) {
    const ci = identity(cmds), usable = cards.filter(c => c.l === 1 && inIdentity(c, ci));
    const on = analyse(cmds, usable.filter(c => !c.land)).filter(t => t.w > 0), out = new Map();
    for (const c of usable) out.set(c, on.reduce((m, t) => Math.max(m, t.w * matchTheme(t, t.give(c), t.care(c))), 0));
    return out;
  }
  const combos = (hasCard, ci) => Wins.combos(db, norm, hasCard, ci === undefined ? undefined : c => inIdentity(c, ci));

  // ------------------------------------------------------------ export

  function toText(deck, style) {
    const cmd = deck.commanders.map(c => '1 ' + c.n), rest = deck.cards.map(e => `${e.qty} ${e.card.n}`);
    if (style === 'plain') return cmd.concat(rest).join('\n') + '\n';
    return 'Commander\n' + cmd.join('\n') + '\n\nDeck\n' + rest.join('\n') + '\n';
  }
  function toCsv(deck) {
    const q = s => { s = String(s); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const rows = [['Quantity', 'Name', 'Section', 'Mana Cost', 'Type', 'Reason']];
    for (const c of deck.commanders) rows.push([1, c.n, 'Commander', c.m, c.t, 'Your commander']);
    for (const e of deck.cards) rows.push([e.qty, e.card.n, e.group, e.card.m, e.card.t, e.why]);
    return '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
  }

  return { tally, synergies, goesWith, quality, cantUse, reach, load, lookup, suggest, decode, importText, canCommand, canPair, possiblePartners, partnerKind, identity, validate, analyse, readCommander, build, toText, toCsv, copyLimit, roles, winHow, fits, combos, inIdentity, norm, has, ROLES, COLOR_NAME, text, get db() { return db; } };
})();
