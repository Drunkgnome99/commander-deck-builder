// Tells the player in plain words how good a deck is and how it wins. Pure logic, no page access.
'use strict';
const Report = (() => {
  const short = c => c.n.split(/,| \/\/ /)[0];
  const lower = s => s[0].toLowerCase() + s.slice(1);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;
  const spells = d => d.cards.filter(e => !e.card.land);
  const copies = list => list.reduce((a, e) => a + e.qty, 0);
  const jobs = (d, k) => copies(spells(d).filter(e => (Engine.roles(e.card)[k] || 0) >= .5));
  // How a card wins in this deck. A card that needs one creature type (Dragons...) counts only if the deck has enough of them.
  function winsHere(d, c) {
    const w = Engine.winHow(c); if (!w || w.v < .5) return null;
    const count = f => copies(spells(d).filter(e => e.card !== c && f(e.card))), needs = (text, got, want) => got >= want ? w : Object.assign({ long: `${text}, and this deck has only ${got}.` }, w);
    if (w.kind === 'cast') return /instant|sorcery/i.test(w.how) ? needs('It needs many instants and sorceries', count(x => /Instant|Sorcery/.test(x.front)), 18) : needs('It needs many noncreature spells', count(x => !x.creature), 26);
    if (w.kind === 'gain') return needs('It needs many cards that gain life', count(x => /\bgains? (\d+|X|that much) life|lifelink/i.test(x.o)), 7);
    if (w.kind === 'alt' && w.v <= .5) return Object.assign({ long: 'It only works if you meet that condition, so don’t count on it.' }, w);
    if (['overrun', 'pump', 'combat'].includes(w.kind)) return needs('It needs many creatures or cards that make them', count(x => x.creature || /creates? [^.]*creature token/i.test(x.o)), 16);
    if (!w.kin) return w;
    d._kin = d._kin || {};
    if (d._kin[w.kin] === undefined) d._kin[w.kin] = d.commanders.some(x => new RegExp(`\\b${w.kin}`).test(x.o)) || copies(spells(d).filter(e => new RegExp(`\\b${w.kin}`).test(e.card.front + ' ' + e.card.o) || Engine.has(e.card, 'changeling'))) >= 8;
    return d._kin[w.kin] ? w : null;
  }

  // ---------------------------------------------------------- how it wins

  const WIDE = /^(tokens|type-|token-|goad)/, ATTACK = /^(attack|saboteur|power|counters|vehicles|flying|toughness|energy|facedown|legends|bigspells|mana)/;
  function mainPlan(d, themes) {
    const c = d.commanders[0], name = short(c), own = d.commanders.map(x => [x, Engine.winHow(x)]).find(([, w]) => w && w.v >= .5 && w.kind !== 'big');
    // Poison and milling are only the plan when the deck really has the cards for them.
    const enough = t => t.id === 'poison' ? copies(spells(d).filter(e => /poison counter|\btoxic\b|\binfect\b/i.test(e.card.o))) >= 8 : t.id === 'mill' ? copies(spells(d).filter(e => t.give(e.card) >= .8)) >= 8 : true;
    const top = themes.filter(t => t.w > 0 && enough(t))[0], id = top ? top.id : '';
    if (own) return { title: Wins.KINDS[own[1].kind].title, kind: own[1].kind, text: `${short(own[0])} is a way to win on its own. ${own[1].how}` };
    if (WIDE.test(id)) return { title: 'Fill the table with creatures and attack', kind: 'wide', text: `${name} works best with many creatures (${top.label}). Build up more attackers than your opponents can block, then attack.` };
    if (/^(voltron|equipment|auras)/.test(id) && c.creature) return { title: 'Commander damage', kind: 'commander', text: `Make ${name} bigger and harder to stop, then attack. A player who has taken 21 combat damage from the same commander loses, even at high life.` };
    if (id === 'poison') return { title: 'Poison', kind: 'poison', text: Wins.KINDS.poison.how };
    if (/^(mill)$/.test(id)) return { title: 'Emptying their library', kind: 'mill', text: Wins.KINDS.mill.how };
    if (/^(sacrifice|drain|lifegain|lifepay)/.test(id)) return { title: `Wear opponents down (${lower(top.label)})`, kind: 'drain', text: `${name} rewards this deck for ${lower(top.label)}. Each round costs your opponents life or creatures while you stay ahead, and the cards below finish them.` };
    if (ATTACK.test(id)) return { title: `Attack with strong creatures (${lower(top.label)})`, kind: 'attack', text: `The deck is built around ${lower(top.label)}, which ${name} supports. Get ahead on the table and win by attacking.` };
    if (top) return { title: `Get ahead with ${lower(top.label)}`, kind: 'value', text: `${name} gives you extra cards, mana or creatures for playing ${lower(top.label)}. That alone doesn’t end the game: you use the lead to finish with one of the ways below, or by attacking.` };
    return { title: 'Good cards and attacking', kind: 'attack', text: `No clear plan was found in ${name}’s text, so the deck wins by playing good cards and attacking.` };
  }

  function plans(d, owned) {
    const themes = d.themes && d.themes.length ? d.themes : Engine.analyse(d.commanders, spells(d).map(e => e.card));
    const main = mainPlan(d, themes), by = new Map(), long = [], ci = Engine.identity(d.commanders);
    for (const e of spells(d)) {
      const w = winsHere(d, e.card); if (!w) continue;
      if (w.long) { long.push({ card: e.card, how: `${w.how} ${w.long}` }); continue; }
      if (!by.has(w.kind)) by.set(w.kind, []);
      by.get(w.kind).push({ card: e.card, how: w.how, v: w.v });
    }
    const inDeck = new Set(d.commanders.concat(d.cards.map(e => e.card)).map(c => c.i));
    const combos = Engine.combos(c => inDeck.has(c.i), ci).full;
    const wide = ['wide', 'attack'].includes(main.kind);
    const backups = [...by].filter(([k]) => k !== main.kind).map(([k, cards]) => Object.assign({ kind: k, cards: cards.sort((a, b) => b.v - a.v) }, Wins.KINDS[k]));
    main.cards = by.get(main.kind) || [];
    if (combos.some(x => x.wins)) backups.push(Object.assign({ kind: 'combo', cards: [], combos: combos.filter(x => x.wins) }, Wins.KINDS.combo));
    const gear = copies(spells(d).filter(e => /Equipment|Aura/.test(e.card.front))), c = d.commanders.find(x => x.creature), p = c ? parseFloat(c.p) || 0 : 0;
    if (main.kind !== 'commander' && c && p > 0 && (gear >= 9 || (p >= 5 && Engine.has(c, 'evasion')))) backups.push(Object.assign({ kind: 'commander', cards: [{ card: c, v: .5, how: `${short(c)} hits for ${p}, so ${Math.ceil(21 / p)} unblocked hits knock out one player.${gear >= 9 ? ` The deck has ${gear} Equipment and Auras to speed that up.` : ''}` }] }, Wins.KINDS.commander));
    // Ways that don't depend on attacking are the truest backups, so they come first.
    backups.sort((a, b) => !!a.attack - !!b.attack || Math.max(...b.cards.map(x => x.v), b.combos ? 1 : 0) - Math.max(...a.cards.map(x => x.v), a.combos ? 1 : 0));
    const free = backups.filter(b => !b.attack).length;
    const attackMain = wide || ['commander', 'overrun', 'pump', 'combat', 'poison', 'double', 'steal'].includes(main.kind);
    const say = !backups.length ? 'There is no backup. If the main plan is stopped, this deck will struggle to win.'
      : `${plural(backups.length, 'backup way')} to win.` + (!free && attackMain ? ' They all need creatures that can attack, so if someone keeps wiping the table you have no other way.' : free ? ` ${free === backups.length ? (free === 1 ? 'It works' : 'They all work') : free === 1 ? '1 of them works' : `${free} of them work`} without attacking.` : '');
    const spare = owned ? Engine.combos(x => owned.has(x.i) || inDeck.has(x.i), ci).full.filter(x => x.pieces.some(q => !inDeck.has(q.i))).map(x => Object.assign(x, { add: x.pieces.filter(q => !inDeck.has(q.i)) })) : [];
    return { main, backups, long, free, say, combos, spare };
  }

  // ---------------------------------------------------------- how good it is

  // Chance of at least k lands among the first `seen` cards.
  function chance(lands, deck, seen, k) {
    const lf = n => { let s = 0; for (let i = 2; i <= n; i++) s += Math.log(i); return s; }, C = (n, r) => r < 0 || r > n ? -Infinity : lf(n) - lf(r) - lf(n - r);
    let p = 0; for (let i = k; i <= seen; i++) p += Math.exp(C(lands, i) + C(deck - lands, seen - i) - C(deck, seen));
    return p;
  }

  // The score is out of 100. The builder always reaches normal numbers of lands, draw and removal when the cards are there,
  // so most of the points are for what really differs between decks: how strong the cards are and how well they work together.
  const WORTH = { power: 38, fit: 37, ramp: 5, colors: 3, early: 4, draw: 4, removal: 4, protect: 2, win: 3 };
  const clamp = x => Math.max(0, Math.min(1, x));
  function grade(d, plan) {
    const s = d.stats, nl = spells(d), n = Math.max(1, copies(nl)), lands = copies(d.cards.filter(e => e.card.land)), goal = s.landGoal || 36;
    const ramp = jobs(d, 'ramp'), draw = jobs(d, 'draw'), kill = jobs(d, 'removal'), wipe = jobs(d, 'wipe'), prot = jobs(d, 'protect'), wins = copies(nl.filter(e => { const w = winsHere(d, e.card); return w && !w.long; }));
    const many = s.sources && s.pips && Object.keys(s.pips).length > 1, checks = [];
    // `part` is how much of the points this deck gets, from 0 to 1.
    const put = (id, ask, part, say, fix) => {
      const max = WORTH[id] + (id === 'ramp' && !many ? WORTH.colors : 0), level = part >= .75 ? 'good' : part >= .45 ? 'ok' : 'weak';
      checks.push({ id, ask, level, max, exact: max * part, points: Math.round(max * part), say: typeof say === 'function' ? say(level) : say, fix: level === 'good' ? null : fix });
    };

    const P = Math.round(10 * chance(lands, Math.max(lands + n, 60), 10, 3)), off = Math.max(goal - lands, lands - goal - 2, 0);
    put('ramp', 'Will I have enough mana?', lands < 20 ? 0 : .6 * clamp(1 - off / 8) + .4 * clamp(ramp / 10),
      `${plural(lands, 'land')} and ${plural(ramp, 'card')} that ${ramp === 1 ? 'gives' : 'give'} extra mana. ${lands >= 20 ? `In about ${P} of 10 games you will have three lands by your third turn.` : 'That is far too few lands.'}`, 'ramp');
    if (many) {
      const all = Object.values(s.pips).reduce((a, b) => a + b, 0), need = Object.keys(s.pips).map(x => ({ x, got: s.sources[x] || 0, want: 9 + Math.round(6 * s.pips[x] / all) })), low = need.filter(o => o.got < o.want);
      put('colors', 'Will I have the right colors?', clamp(1 - 2 * low.reduce((a, o) => a + (o.want - o.got) / o.want, 0) / need.length),
        low.length ? low.map(o => `Only ${plural(o.got, 'land')} ${o.got === 1 ? 'makes' : 'make'} ${Engine.COLOR_NAME[o.x]} mana, and about ${o.want} would be safer.`).join(' ') : 'Each of your colors has enough lands that make it.');
    }
    const avg = nl.reduce((a, e) => a + Math.min(e.card.c, 8) * e.qty, 0) / n, cheap = copies(nl.filter(e => e.card.c <= 3));
    put('early', 'Can I play cards early?', clamp((4.6 - avg) / 1.6), l => `${cheap} of your ${n} spells cost 3 or less, and the average cost is ${avg.toFixed(1)}. ${l === 'good' ? 'You will be doing things from the first turns.' : 'Your first turns may be slow.'}`);
    put('draw', 'Will I run out of cards?', clamp(draw / 10), l => `${plural(draw, 'card')} that ${draw === 1 ? 'draws or gives' : 'draw or give'} you more cards. About 10 is normal. ${l === 'good' ? 'Your hand should stay full.' : 'You may be left with an empty hand.'}`, 'draw');
    put('removal', 'Can I stop my opponents?', .7 * clamp(kill / 8) + .3 * clamp(wipe / 3), `${plural(kill, 'card')} that ${kill === 1 ? 'removes' : 'remove'} one problem, and ${wipe} that ${wipe === 1 ? 'clears' : 'clear'} the table. About 8 and 3 are normal.`, kill < 7 ? 'removal' : 'wipe');
    put('protect', 'Can I protect my commander?', clamp(prot / 3), `${plural(prot, 'card')} that ${prot === 1 ? 'keeps' : 'keep'} your commander or creatures safe. About 3 is normal.`, 'protect');
    // Teamwork is how well each card suits the plan, averaged. Decks saved by older versions only kept how many cards do.
    const syn = s.synergy || 0, fit = s.fit !== undefined ? s.fit : syn / n * .77;
    put('fit', 'Do the cards work together?', clamp(fit), l => `${syn} of your ${n} spells support what your commander does. ${l === 'good' ? 'The deck has a clear plan.' : l === 'ok' ? 'Some support it strongly and others only a little.' : 'It is mostly general cards. You own few that suit this commander.'}`);
    const top = copies(nl.filter(e => e.card.r && e.card.r <= 3000)), strong = nl.reduce((a, e) => a + Engine.quality(e.card) * e.qty, 0) / n;
    put('power', 'Are the cards strong?', clamp((strong - .25) / .5), `${top} of your ${n} spells are among the 3,000 cards people play most in Commander. Popular cards are usually stronger, though a card that suits your deck can be better than a popular one.`);
    const two = plan.combos.filter(x => x.wins).length, ways = plan.backups.length;
    put('win', 'Can it win the game?', clamp(.6 * clamp(wins / 5) + .4 * clamp(ways / 3) + (two ? .2 : 0)), l => `${plural(wins, 'card')} that can finish the game, with ${ways ? plural(ways, 'backup way') : 'no backup way'} to win. ${l === 'good' ? 'If one plan is stopped, you have another.' : 'If the main plan is stopped, you may get stuck.'}`, 'win');

    for (const c of checks) {
      let list = c.fix && d.spares ? d.spares[c.fix] || [] : [];
      if (c.fix === 'win') { const kinds = new Set(plan.backups.map(b => b.kind)); list = list.filter(x => !kinds.has(Engine.winHow(x).kind)).concat(list.filter(x => kinds.has(Engine.winHow(x).kind))); }
      c.add = list.slice(0, 3); c.none = !!c.fix && !!d.spares && !list.length;
    }
    const total = d.commanders.length + copies(nl) + lands, done = total === 100, exact = checks.reduce((a, c) => a + c.exact, 0), score = Math.max(1, Math.round(exact));
    const word = !done ? 'Not finished' : score >= 85 ? 'Excellent deck' : score >= 70 ? 'Strong deck' : score >= 55 ? 'Solid deck' : score >= 40 ? 'Playable deck' : 'Weak deck';
    const level = !done || score < 40 ? 'weak' : score >= 55 ? 'good' : 'ok';
    const gap = checks.slice().sort((a, b) => (b.max - b.exact) - (a.max - a.exact))[0], more = Math.round(gap.max - gap.exact);
    const line = !done ? `It has ${total} of 100 cards, so it can’t be played yet.` : more >= 2 ? `The most room to improve: “${lower(gap.ask).replace(/\bi\b/g, 'I')}” It could add up to ${more} points.` : 'There is very little left to improve.';

    return { checks, score, exact, word, level, line, done };
  }

  // ---------------------------------------------------------- how powerful it is

  // The official brackets, as changed by Wizards on December 14, 2026. Update this part when they change again.
  const BRACKETS = { 1: 'Exhibition', 2: 'Battlecruiser', 3: 'Clash', 4: 'High-Power', 5: 'Unlimited' }, TURNS = { 1: 9, 2: 8, 3: 7, 4: 5 };
  const FAST = new Set(['Ancient Tomb', 'Chrome Mox', 'Gaea\'s Cradle', 'Gemstone Caverns', 'Grim Monolith', 'Lion\'s Eye Diamond', 'Mana Vault', 'Mishra\'s Workshop', 'Mox Amber', 'Mox Diamond', 'Mox Opal', 'Serra\'s Sanctum']);
  const extraTurn = c => Engine.has(c, 'extra-turn') && /(you|target player) takes? [^.]*extra turn|(^|[.,\n] ?)take [^.]*extra turn/i.test(c.o);
  const noLands = c => Engine.has(c, 'mass-land-denial') && !/Planeswalker/.test(c.front);
  const finds = c => !c.land && Engine.has(c, 'tutor') && !(c.tg || []).some(i => /^tutor-land/.test(Engine.db.tags[i]));

  // Builds a deck that keeps to a bracket's rules (2, 3 or 4; anything else means no limit). Cards the player chose always stay,
  // even when they break a rule, and the report then says so. Cards left out for the bracket are in deck.barred, with the reason.
  const LIMIT = { 2: { gc: 0, fast: 0 }, 3: { gc: 3, fast: 0 }, 4: { gc: 6, fast: 3 } };
  let special = null;
  function build(opts, target) {
    const lim = LIMIT[target]; if (!lim) return Engine.build(opts);
    const mine = opts.include || new Set(), lead = new Set(opts.commanders.map(c => c.i)), barred = new Map(), exclude = new Set(opts.exclude);
    const bar = (c, why) => { if (mine.has(c.i) || lead.has(c.i) || exclude.has(c.i)) return false; exclude.add(c.i); barred.set(c.i, `Left out to keep this deck at bracket ${target}: ${why}`); return true; };
    const db = Engine.db; if (!special || special.db !== db) special = { db, gc: db.cards.filter(c => c.g), turns: db.cards.filter(extraTurn), mld: db.cards.filter(noLands) };
    const owns = c => opts.owned.get(c.i) > 0, GC = lim.gc ? `it allows only ${lim.gc} “Game Changers”, and stronger ones made it.` : 'it is on the official “Game Changers” list.', QUICK = 'it gives very fast mana.', TURN = 'it gives an extra turn.';
    for (const c of special.mld) bar(c, 'it takes away everyone’s lands.');
    if (!lim.fast) for (const c of special.gc) if (FAST.has(c.n)) bar(c, QUICK);
    if (!lim.gc) for (const c of special.gc) bar(c, GC);
    if (target < 4) for (const c of special.turns) if (!owns(c)) bar(c, TURN); // never on the shopping list; one owned card may go in
    let d = Engine.build(Object.assign({}, opts, { exclude }));
    const rank = e => (mine.has(e.card.i) ? 100 : 0) + 3 * Math.min(1, e.syn || 0) + 1.5 * Engine.quality(e.card);
    // Of a limited kind, only the best ones in the deck may stay. All others are left out, so none can slip in as a replacement.
    const only = (list, max, why) => {
      const inside = d.cards.filter(e => list.includes(e.card)).sort((a, b) => rank(b) - rank(a)), room = Math.max(0, max - d.commanders.filter(c => list.includes(c)).length);
      if (inside.length <= room) return;
      const stay = new Set(inside.slice(0, room).map(e => e.card)); let cut = 0;
      for (const c of list) if (!stay.has(c) && owns(c) && bar(c, why)) cut++;
      if (cut) d = Engine.build(Object.assign({}, opts, { exclude }));
    };
    if (lim.fast) only(special.gc.filter(c => FAST.has(c.n)), lim.fast, QUICK);
    if (lim.gc) only(special.gc, lim.gc, GC);
    if (target < 4) {
      only(special.turns, 1, TURN);
      const ci = Engine.identity(opts.commanders), combos = () => { const has = new Set(d.commanders.concat(d.cards.map(e => e.card)).map(c => c.i)); return Engine.combos(c => has.has(c.i), ci); };
      for (let i = 0; i < 25; i++) {
        let cut = 0;
        for (const x of combos().full.filter(x => x.pieces.length === 2)) {
          const [a, b] = x.pieces.map(p => d.cards.find(e => e.card === p) || { card: p, syn: 9 }).sort((p, q) => rank(p) - rank(q)), say = o => `with ${short(o.card)} it makes a two-card combo.`;
          if (exclude.has(a.card.i) || exclude.has(b.card.i) || bar(a.card, say(b)) || bar(b.card, say(a))) cut++;
        }
        if (!cut) break;
        d = Engine.build(Object.assign({}, opts, { exclude }));
      }
      for (const x of combos().near) if (x.pieces.length === 1) for (const c of x.missing) if (!owns(c)) bar(c, `with ${short(x.pieces[0])} it makes a two-card combo.`); // off the shopping list
    }
    const whyNot = d.whyNot; d.whyNot = c => barred.get(c.i) || whyNot(c);
    d.barred = barred; d.target = target;
    return d;
  }

  function power(d, plan) {
    const nl = spells(d), n = Math.max(1, copies(nl)), all = d.commanders.concat(d.cards.map(e => e.card)), count = f => copies(nl.filter(e => f(e.card)));
    // ---- bracket: the lowest one whose rules this card list meets
    const gc = all.filter(c => c.g), fast = gc.filter(c => FAST.has(c.n)), turns = all.filter(extraTurn), mld = all.filter(noLands), pairs = plan.combos.filter(x => x.pieces.length === 2);
    const why = [], put = (k, text, cards) => why.push({ n: k, text, cards });
    if (gc.length) put(gc.length > 6 ? 5 : gc.length > 3 ? 4 : 3, `${plural(gc.length, 'card')} from the official “Game Changers” list. Bracket 2 allows none, bracket 3 up to 3, and bracket 4 up to 6.`, gc);
    if (fast.length) put(fast.length > 3 ? 5 : 4, `${plural(fast.length, 'card that gives', 'cards that give')} very fast mana. Brackets 1 to 3 don’t allow any.`, fast);
    if (pairs.length) put(4, `${plural(pairs.length, 'two-card combo')}. Brackets 1 to 3 don’t allow any.`, [...new Set(pairs.flatMap(x => x.pieces))]);
    if (turns.length > 1) put(4, `${turns.length} cards that give extra turns. Brackets 1 to 3 expect you not to take more than one.`, turns);
    if (mld.length) put(5, `${plural(mld.length, 'card')} that ${mld.length === 1 ? 'takes' : 'take'} away everyone’s lands, which only bracket 5 allows.`, mld);
    why.sort((a, b) => b.n - a.n);

    // ---- 1 to 10: this app's own estimate, from things that make real decks faster and steadier
    const clamp = x => Math.max(0, Math.min(1, x)), avg = nl.reduce((a, e) => a + Math.min(e.card.c, 8) * e.qty, 0) / n, strong = nl.reduce((a, e) => a + Engine.quality(e.card) * e.qty, 0) / n;
    const early = count(c => c.c <= 2 && (Engine.roles(c).ramp || 0) >= .5) + 2 * fast.length, tutors = count(finds), stop = count(c => c.c <= 3 && (Engine.roles(c).removal || 0) >= .5), draw = jobs(d, 'draw'), fit = clamp(d.stats.fit !== undefined ? d.stats.fit : (d.stats.synergy || 0) / n * .77);
    const parts = [
      { ask: 'Strong cards', part: clamp((strong - .25) / .5), w: .26, say: `${copies(nl.filter(e => e.card.r && e.card.r <= 3000))} of ${n} spells are widely played` },
      { ask: 'Speed', part: .5 * clamp((4.2 - avg) / 2) + .5 * clamp(early / 12), w: .22, say: `average cost ${avg.toFixed(1)}, with ${plural(early - 2 * fast.length, 'cheap mana card')}` },
      { ask: 'Teamwork', part: fit, w: .12, say: 'how well the cards suit the commander' },
      { ask: 'Cards in hand', part: .5 * clamp(draw / 14) + .5 * clamp(tutors / 7), w: .16, say: `${draw} that draw, ${tutors} that search for a card` },
      { ask: 'Cheap answers', part: clamp(stop / 12), w: .1, say: `${plural(stop, 'card')} costing 3 or less` },
      { ask: 'Game-ending cards', part: clamp(gc.length / 10 + Math.min(.4, pairs.length * .2)), w: .14, say: `${plural(gc.length, 'Game Changer')}, ${plural(pairs.length, 'two-card combo')}` },
    ];
    const level = Math.max(1, Math.min(10, Math.round(1 + 9 * parts.reduce((a, p) => a + p.part * p.w, 0))));
    const word = level <= 2 ? 'Very casual' : level <= 4 ? 'Casual' : level <= 6 ? 'Focused' : level <= 8 ? 'High power' : 'Competitive';
    let bn = why.length ? why[0].n : 2; const lifted = bn === 2 && level >= 7; if (lifted && d.target !== 2) bn = 3;
    const say = why.length ? '' : lifted ? `Nothing in it breaks the bracket 2 rules, but it is stronger than most decks there.${d.target === 2 ? ' Tell your group, or swap out a few of the best cards.' : ''}` : 'It has none of the cards or combos that the higher brackets are about.';
    return { level, word, parts, bracket: { n: bn, name: BRACKETS[bn], turns: TURNS[bn], why, say } };
  }

  return { plans, grade, power, build, chance, BRACKETS };
})();
