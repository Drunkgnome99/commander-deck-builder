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

  function grade(d, plan) {
    const s = d.stats, nl = spells(d), n = Math.max(1, copies(nl)), lands = copies(d.cards.filter(e => e.card.land)), goal = s.landGoal || 36;
    const ramp = jobs(d, 'ramp'), draw = jobs(d, 'draw'), kill = jobs(d, 'removal'), wipe = jobs(d, 'wipe'), prot = jobs(d, 'protect'), wins = copies(nl.filter(e => { const w = winsHere(d, e.card); return w && !w.long; }));
    const checks = [], put = (id, ask, level, say, fix) => checks.push({ id, ask, level, say, fix: level === 'good' ? null : fix });
    const lv = (good, ok) => good ? 'good' : ok ? 'ok' : 'weak';

    const P = Math.round(10 * chance(lands, Math.max(lands + n, 60), 10, 3));
    put('ramp', 'Will I have enough mana?', lv(lands >= goal - 1 && lands + ramp >= 43, lands >= 32 && lands + ramp >= 39),
      `${plural(lands, 'land')} and ${plural(ramp, 'card')} that give extra mana. ${lands >= 20 ? `In about ${P} of 10 games you will have three lands by your third turn.` : 'That is far too few lands.'}`, 'ramp');
    if (s.sources && s.pips && Object.keys(s.pips).length > 1) {
      const all = Object.values(s.pips).reduce((a, b) => a + b, 0), low = Object.keys(s.pips).map(x => ({ x, got: s.sources[x] || 0, want: 9 + Math.round(6 * s.pips[x] / all) })).filter(o => o.got < o.want);
      put('colors', 'Will I have the right colors?', lv(!low.length, low.every(o => o.got >= o.want - 3)),
        low.length ? low.map(o => `Only ${plural(o.got, 'land')} make ${Engine.COLOR_NAME[o.x]} mana, and about ${o.want} would be safer.`).join(' ') : 'Each of your colors has enough lands that make it.');
    }
    const avg = nl.reduce((a, e) => a + Math.min(e.card.c, 8) * e.qty, 0) / n, cheap = copies(nl.filter(e => e.card.c <= 3));
    put('early', 'Can I play cards early?', lv(avg <= 3.5 && cheap / n >= .5, avg <= 4 && cheap / n >= .4), `${cheap} of your ${n} spells cost 3 or less, and the average cost is ${avg.toFixed(1)}. ${avg <= 3.5 ? 'You will be doing things from the first turns.' : 'Your first turns may be slow.'}`);
    put('draw', 'Will I run out of cards?', lv(draw >= 9, draw >= 6), `${plural(draw, 'card')} that draw or give you more cards. About 10 is normal. ${draw >= 9 ? 'Your hand should stay full.' : 'You may be left with an empty hand.'}`, 'draw');
    put('removal', 'Can I stop my opponents?', lv(kill >= 7 && wipe >= 2, kill + wipe >= 6), `${plural(kill, 'card')} that remove one problem, and ${wipe} that clear the table. About 8 and 3 are normal.`, kill < 7 ? 'removal' : 'wipe');
    put('protect', 'Can I protect my commander?', lv(prot >= 3, prot >= 1), `${plural(prot, 'card')} that keep your commander or creatures safe. About 3 is normal.`, 'protect');
    const syn = s.synergy || 0, shr = syn / n;
    if (d.stats.synergy !== undefined) put('fit', 'Do the cards work together?', lv(shr >= .55, shr >= .35), `${syn} of your ${n} spells support what your commander does. ${shr >= .55 ? 'The deck has a clear plan.' : shr >= .35 ? 'It has a plan, with some general cards mixed in.' : 'It is mostly general cards. You own few that suit this commander.'}`);
    const top = copies(nl.filter(e => e.card.r && e.card.r <= 3000));
    put('power', 'Are the cards strong?', lv(top / n >= .6, top / n >= .35), `${top} of your ${n} spells are among the 3,000 cards people play most in Commander. More of those usually means a stronger deck.`);
    put('win', 'Can it win the game?', lv(wins >= 4 && plan.backups.length >= 2, wins >= 2 && plan.backups.length >= 1), `${plural(wins, 'card')} that can finish the game, with ${plan.backups.length ? plural(plan.backups.length, 'backup way') : 'no backup way'} to win. ${wins >= 4 && plan.backups.length >= 2 ? 'If one plan is stopped, you have another.' : 'If the main plan is stopped, you may get stuck.'}`, 'win');

    for (const c of checks) {
      let list = c.fix && d.spares ? d.spares[c.fix] || [] : [];
      if (c.fix === 'win') { const kinds = new Set(plan.backups.map(b => b.kind)); list = list.filter(x => !kinds.has(Engine.winHow(x).kind)).concat(list.filter(x => kinds.has(Engine.winHow(x).kind))); }
      c.add = list.slice(0, 3); c.none = !!c.fix && !!d.spares && !list.length;
    }
    // The app always builds to normal numbers of lands, draw and so on, so those alone would give every deck a high score.
    // Card strength counts most (4 of 10), then the basics (3), teamwork (2) and winning (1).
    const val = c => c.level === 'good' ? 1 : c.level === 'ok' ? .5 : 0, base = checks.filter(c => !['power', 'fit', 'win'].includes(c.id));
    const best = copies(nl.filter(e => e.card.r && e.card.r <= 1000)), cap = x => Math.min(1, x);
    const raw = 3 * base.reduce((a, c) => a + val(c), 0) / base.length + 4 * cap((top + best) / (1.8 * n)) + 2 * cap(shr / .8) + val(checks.find(c => c.id === 'win'));
    const weak = checks.filter(c => c.level === 'weak').length, total = d.commanders.length + copies(nl) + lands, done = total === 100, score = Math.max(1, Math.round(raw));
    const word = !done ? 'Not finished' : score >= 9 && !weak ? 'Strong deck' : score >= 7 ? 'Good deck' : score >= 5 ? 'Playable, with room to improve' : 'Weak deck';
    const level = !done || score < 5 ? 'weak' : score >= 7 ? 'good' : 'ok';
    const worst = checks.filter(c => c.level === 'weak').concat(checks.filter(c => c.level === 'ok'))[0];
    const line = !done ? `It has ${total} of 100 cards, so it can’t be played yet.` : worst ? `Its weakest point: “${lower(worst.ask).replace(/\bi\b/g, 'I')}”` : score >= 9 ? 'No weak points found.' : 'No weak points found. More popular cards, or more cards that suit your commander, would raise the score.';

    // Commander's official 1 to 5 scale, judged only from what can be counted.
    const gc = d.changers.length, two = plan.combos.filter(x => x.wins && x.pieces.length === 2).length;
    const bracket = gc > 3 ? { n: '4', say: `It has ${gc} cards from the official “Game Changers” list, and more than 3 means a high-power table.` }
      : gc || two ? { n: '3', say: `It has ${[gc ? `${plural(gc, 'card')} from the official “Game Changers” list` : '', two ? 'a two-card combo that can win' : ''].filter(Boolean).join(' and ')}, so tell your group before you play.` }
      : { n: '2', say: 'It has no cards from the official “Game Changers” list and no two-card winning combo that this app knows. That is about the level of a ready-made store deck.' };
    return { checks, score, word, level, line, bracket, done };
  }

  return { plans, grade, chance };
})();
