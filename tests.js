// Self-test for engine.js. Open http://localhost:8765/tests.html to run it.
'use strict';
(async () => {
  const lines = []; let failed = 0;
  const ok = (name, pass, info) => { if (!pass) failed++; lines.push((pass ? 'pass  ' : 'FAIL  ') + name + (pass || info === undefined ? '' : '  -> ' + JSON.stringify(info))); };
  const E = Engine;
  E.load(await Backend.cards());
  const C = n => { const c = E.lookup(n); if (!c) throw new Error('no card ' + n); return c; };
  const imp = t => { const r = E.importText(t), o = {}; r.cards.forEach((q, i) => { o[E.db.byId.get(i).n] = q; }); return Object.assign(r, { o }); };
  const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

  // ---- import layouts
  const want = { 'Sol Ring': 3, 'Krenko, Mob Boss': 1 };
  const files = {
    ManaBox: 'Name,Set code,Set name,Collector number,Foil,Rarity,Quantity,ManaBox ID,Scryfall ID\nSol Ring,C21,Commander 2021,263,normal,uncommon,2,1,x\n"Krenko, Mob Boss",DDT,x,52,foil,rare,1,2,y\nSol Ring,LTC,x,284,foil,uncommon,1,3,z\n',
    'Dragon Shield': '"sep=,"\r\nFolder Name,Quantity,Trade Quantity,Card Name,Set Code,Set Name\r\nBinder,3,0,Sol Ring,C21,Commander 2021\r\nBinder,1,0,"Krenko, Mob Boss",DDT,x\r\n',
    Moxfield: '"Count","Tradelist Count","Name","Edition","Condition"\n"3","0","Sol Ring","c21","Near Mint"\n"1","0","Krenko, Mob Boss","ddt","Near Mint"\n',
    'Delver Lens, semicolons': '\ufeffQuantityX;Name;Edition\n3x;Sol Ring;C21\n1x;Krenko, Mob Boss;DDT\n',
    TCGplayer: 'Quantity,Name,Simple Name,Set\n3,Sol Ring (Extended Art),Sol Ring,C21\n1,"Krenko, Mob Boss (Borderless)","Krenko, Mob Boss",DDT\n',
    'tab separated, foil column': 'Card Name\tReg Qty\tFoil Qty\nSol Ring\t2\t1\nKrenko, Mob Boss\t1\t0\n',
    'plain list': '// my cards\nCommander\n1 Krenko, Mob Boss (DDT) 52 *F*\n\nDeck\n2x Sol Ring [C21]\nSol Ring x1\n',
  };
  for (const [n, t] of Object.entries(files)) { const r = imp(t); ok('import ' + n, same(r.o, want) && !r.unknown.length, [r.o, r.unknown]); }
  let r = imp('1 Witch Enchanter\n1 fire // ice\n1 Lim-Dul\'s Vault\n1 Aether Vial\n1 Sol Rnig\n2 Treasure\n1 Qqqqqq Zzzzz\n1 +2 Mace');
  ok('import double-faced, split, accents', r.o['Witch Enchanter // Witch-Blessed Meadow'] === 1 && r.o['Fire // Ice'] === 1 && r.o['Lim-Dûl\'s Vault'] === 1 && r.o['Aether Vial'] === 1 && r.o['+2 Mace'] === 1, r.o);
  ok('tokens are skipped', r.tokens === 2, r.tokens);
  ok('misspelling gets a suggestion, nonsense does not', r.unknown.length === 2 && r.unknown[0].suggestion.n === 'Sol Ring' && !r.unknown[1].suggestion, r.unknown.map(u => u.name));
  ok('UTF-16 file', E.decode(new Uint8Array([255, 254, 83, 0, 111, 0, 108, 0]).buffer) === 'Sol');

  // ---- commander rules
  const can = n => E.canCommand(C(n));
  ok('who can be a commander', can('Krenko, Mob Boss') && can('Grist, the Hunger Tide') && can('Daretti, Scrap Savant') && can('Shorikai, Genesis Engine') && !can('Sol Ring') && !can('Llanowar Elves') && !can('Jace, the Mind Sculptor') && !can('Iona, Shield of Emeria') && !can('Golos, Tireless Pilgrim'));
  const pair = (a, b) => E.canPair(C(a), C(b));
  ok('commander pairs', pair('Tymna the Weaver', 'Thrasios, Triton Hero') && pair('Pir, Imaginative Rascal', 'Toothy, Imaginary Friend') && pair('Wilson, Refined Grizzly', 'Raised by Giants') && pair('The Tenth Doctor', 'Rose Tyler') && !pair('Tymna the Weaver', 'Krenko, Mob Boss') && !pair('Pir, Imaginative Rascal', 'Thrasios, Triton Hero'));
  ok('copy limits', E.copyLimit(C('Relentless Rats')) === Infinity && E.copyLimit(C('Seven Dwarves')) === 7 && E.copyLimit(C('Sol Ring')) === 1 && E.copyLimit(C('Snow-Covered Forest')) === Infinity);
  const own = new Map(E.db.cards.map(c => [c.i, 99])), k = C('Krenko, Mob Boss');
  const bad = (...cards) => E.validate({ commanders: [k], cards: cards.map(([n, qty]) => ({ card: C(n), qty })) }, own).problems.join(' ');
  ok('checker accepts a legal pile', bad(['Mountain', 99]) === '', bad(['Mountain', 99]));
  ok('checker catches wrong size, color, banned, duplicates', /98 cards/.test(bad(['Mountain', 97])) && /outside/.test(bad(['Mountain', 98], ['Counterspell', 1])) && /banned/.test(bad(['Mountain', 98], ['Mana Crypt', 1])) && /copies/.test(bad(['Mountain', 97], ['Sol Ring', 2])));
  ok('checker catches cards not owned', /you own 1/.test(E.validate({ commanders: [k], cards: [{ card: C('Mountain'), qty: 99 }] }, new Map([[k.i, 1], [C('Mountain').i, 1]])).problems.join()));

  // ---- reading commanders
  const top = n => [...E.readCommander(C(n)).values()].sort((a, b) => b.strength - a.strength).slice(0, 3).map(t => t.label).join('|');
  for (const [n, t] of [['Krenko, Mob Boss', 'Goblins'], ['Talrand, Sky Summoner', 'Instants and sorceries'], ['Meren of Clan Nel Toth', 'Sacrifice'], ['Sythis, Harvest\'s Hand', 'Enchantments'], ['Tatyova, Benthic Druid', 'landfall'], ['Arcades, the Strategist', 'defenders'], ['Brago, King Eternal', 'blinking'], ['Shorikai, Genesis Engine', 'Vehicles']]) ok('reads ' + n, top(n).includes(t), top(n));

  // ---- recognizing cards from read text
  const look = (...t) => Identify.identify(t.map((t, i) => ({ t, y: .05 + i * .1, h: .03 }))), see = (...t) => { const x = look(...t); return x.sure ? x.best.n : null; };
  ok('scan: name and rules', see('Sol Ring 1', 'Artifact', 'Add (C)(C).') === 'Sol Ring' && see('Forest', 'Basic Land - Forest') === 'Forest');
  ok('scan: misread letters', see('Swcrds to Plowshaves W', 'lnstant', 'Exile target creature. lts controller gains', 'life equal to its power.') === 'Swords to Plowshares');
  ok('scan: shared second half does not confuse', see('Lightning Bolt R', 'Instant', 'Lightning Bolt deals 3 damage to any target.') === 'Lightning Bolt');
  ok('scan: unreadable name offers the right card first', look('Legendary Creature - Dragon Wizard', "This spell can't be countered.", 'Flying', 'Whenever you draw a card, Niv-Mizzet, Parun deals 1 damage to any target.', 'Whenever a player casts an instant or sorcery spell, you draw a card.').options[0].c.n === 'Niv-Mizzet, Parun');
  ok('scan: flavor signature and noise are not cards', see('Whenever any creature you control', '—Ertai, wizard adept') === null && see('the', 'of 12') === null && !Identify.identify([]).best);
  // ---- decks from made-up collections
  let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const common = E.db.cards.filter(c => c.l === 1 && c.r && !c.basic).sort((a, b) => a.r - b.r), basics = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].map(C);
  const make = (size, basic) => { const m = new Map(); while (m.size < size) { const c = common[Math.floor(Math.pow(rnd(), 1.7) * 12000)]; m.set(c.i, (m.get(c.i) || 0) + 1); } if (basic) basics.forEach(b => m.set(b.i, basic)); return m; };
  const cols = [make(60, 35), make(300, 35), make(1000, 35), make(2500, 35), make(2500, 0), make(40, 0)], cmds = E.db.cards.filter(E.canCommand);
  let legal = 0, short = 0, slow = 0; const wrong = [];
  for (let i = 0; i < 600; i++) {
    const c = cmds[Math.floor(rnd() * cmds.length)], pp = E.possiblePartners(c), cs = pp.length && rnd() < .7 ? [c, pp[Math.floor(rnd() * pp.length)]] : [c];
    const o = new Map(cols[i % 6]); if (i % 11) cs.forEach(x => o.set(x.i, 1)); else cs.forEach(x => o.delete(x.i));
    const free = i % 7 === 0, t = performance.now(), d = E.build({ commanders: cs, owned: o, freeBasics: free }); slow = Math.max(slow, performance.now() - t);
    const check = E.validate(d, o, { freeBasics: free });
    if (check.legal) { legal++; continue; }
    const serious = check.problems.filter(p => !/^Has \d+ cards/.test(p) && !cs.some(x => p === `Uses 1 ${x.n} but you own 0.`));
    if (serious.length || check.total > 100 || !d.missing.length) wrong.push(c.n + ': ' + check.problems.join(' ')); else short++;
  }
  ok(`600 automatic decks: ${legal} legal, ${short} incomplete with the shortage explained, slowest ${Math.round(slow)} ms`, !wrong.length, wrong.slice(0, 5));
  const big = cols[3]; big.set(k.i, 1);
  const a = E.build({ commanders: [k], owned: big }), first = a.cards[0].card, add = a.bench[5].card;
  const b = E.build({ commanders: [k], owned: big, exclude: new Set([first.i]), include: new Set([add.i]) });
  ok('swapping out and adding cards is respected', b.check.legal && !b.cards.some(e => e.card === first) && b.cards.some(e => e.card === add));
  const again = imp(E.toText(a)); let n = 0; again.cards.forEach(q => { n += q; });
  ok('exported text reads back as the same 100 cards', n === 100 && !again.unknown.length);
  ok('every card has a reason', a.cards.every(e => e.why.length > 10));

  // ---- the quick look at the name strip
  const strip = (...t) => Identify.byName(t.map((x, i) => ({ t: x, x: 0, y: i * .1, h: .05 })));
  const quick = [['il Goblin Chieftain Jee)', 'Goblin Chieftain'], ['l{ Lightning Bolt e)', 'Lightning Bolt'], ['| Rhystic Study 2¢ |', 'Rhystic Study'], ['I f Mind Stone 1]', 'Mind Stone'], ['Ayara, First of Locthwain', 'Ayara, First of Locthwain'], ['A Little Chat', 'A Little Chat']].filter(([t, n]) => { const r = strip('| 3 - oy »', t); return !r.sure || r.best.n !== n; });
  ok('scanner: reads a name with stray letters around it', !quick.length, quick);
  ok('scanner: never guesses from too little', !strip('Goblin').sure && !strip('of the').sure && !strip('Creature').sure && strip('| 3 - oy »').blank);

  // ---- how cards win
  const kind = n => { const w = E.winHow(C(n)); return w && w.v >= .5 ? w.kind : null; };
  const wk = { 'Purphoros, God of the Forge': 'enter', 'Impact Tremors': 'enter', 'Blood Artist': 'die', 'Guttersnipe': 'cast', 'Niv-Mizzet, Parun': 'draw', 'Sanguine Bond': 'gain', 'Exsanguinate': 'blast', 'Gray Merchant of Asphodel': 'blast', 'Overrun': 'overrun', 'Craterhoof Behemoth': 'overrun', 'Triumph of the Hordes': 'poison', 'Seize the Day': 'combat', 'Insurrection': 'steal', 'Time Warp': 'turn', 'Felidar Sovereign': 'alt', 'Approach of the Second Sun': 'alt', 'Banner of Kinship': 'pump' };
  const wrongKind = Object.keys(wk).filter(n => kind(n) !== wk[n]).map(n => n + ': ' + kind(n)); ok('knows how famous finishers win', !wrongKind.length, wrongKind);
  const notWin = ['Sol Ring', 'Roiling Vortex', 'Caged Sun', 'Lightning Bolt', 'Swords to Plowshares', 'Platinum Angel', 'Krenko, Mob Boss', 'Cultivate', 'Rhystic Study'].filter(n => kind(n)); ok('does not call ordinary cards win conditions', !notWin.length, notWin);
  const lost = []; for (const x of Wins.COMBOS) for (const s of x.p) for (const n of [].concat(s)) { const c = E.db.byName.get(E.norm(n)); if (!c || c.l !== 1) lost.push(n); }
  ok('every combo piece is a real, legal card', !lost.length, lost);
  const hold = (...n) => { const s = new Set(n.map(x => C(x).i)); return c => s.has(c.i); };
  const c1 = E.combos(hold('Dualcaster Mage', 'Twinflame', 'Exquisite Blood')), c2 = E.combos(hold('Dualcaster Mage', 'Twinflame'), 'G');
  ok('finds owned combos, near misses and respects colors', c1.full.length === 1 && c1.near.some(x => x.missing.some(m => m.n === 'Sanguine Bond')) && !c2.full.length && !c2.near.length, [c1.full.length, c1.near.length]);

  // ---- the deck report
  const fake = (cmd, list) => ({ commanders: [C(cmd)], cards: list.map(([n, qty]) => ({ card: C(n), qty: qty || 1, group: '' })), stats: { landGoal: 36, synergy: 0 }, changers: [] });
  const judge = d => { const p = Report.plans(d); return { p, g: Report.grade(d, p) }; };
  const pile = judge(fake('Krenko, Mob Boss', [['Mountain', 20], ['Relentless Rats', 79]])), good = judge(a);
  ok('report: a bad pile scores far below a built deck', pile.g.score <= 30 && good.g.score >= 60 && pile.p.backups.length === 0 && pile.g.checks.filter(c => c.level === 'weak').length >= 5, [pile.g.score, good.g.score, pile.g.word]);
  ok('report: every deck says how it wins and what stops it', good.p.main.text.length > 40 && good.p.backups.length >= 2 && good.p.backups.every(x => x.how && x.stop && (x.combos || x.cards.every(y => y.how.length > 15))));
  ok('report: suggestions are owned, legal here and not in the deck', good.g.checks.every(c => c.add.every(x => big.has(x.i) && !a.cards.some(e => e.card === x) && E.inIdentity(x, 'R'))));
  ok('report: short decks are called unfinished', judge(fake('Krenko, Mob Boss', [['Mountain', 30]])).g.word === 'Not finished');
  ok('land odds are right', Math.abs(Report.chance(37, 99, 7, 0) - 1) < 1e-9 && Math.abs(Report.chance(1, 2, 1, 1) - .5) < 1e-9 && Math.abs(Report.chance(36, 99, 10, 3) - .76) < .03, Report.chance(36, 99, 10, 3));
  // ---- a score that tells decks apart, chosen cards, and help when cards run short
  const grade = d => Report.grade(d, Report.plans(d)), some = cmds.filter(c => c.r && c.r < 9000).filter((c, i) => i % 25 === 0).slice(0, 20), deckOf = (c, owned, more) => E.build(Object.assign({ commanders: [c], owned, freeBasics: true }, more));
  const marks = o => some.map(c => grade(deckOf(c, o))).filter(g => g.done).map(g => g.score), mean = a => a.reduce((x, y) => x + y, 0) / a.length, lo = marks(cols[1]), hi = marks(cols[3]);
  const mid = marks(cols[2]); ok('score: tells decks apart in a normal collection', new Set(mid).size >= 10 && Math.max(...mid) - Math.min(...mid) >= 12, mid);
  ok('score: a bigger collection makes better decks', mean(hi) > mean(lo) + 8, [mean(lo), mean(hi)]);
  ok('score: is the sum of its parts, 100 at most', [a, deckOf(some[0], big), deckOf(some[5], big)].every(d => { const g = grade(d); return g.checks.reduce((x, c) => x + c.max, 0) === 100 && g.checks.every(c => c.exact >= 0 && c.exact <= c.max + 1e-9); }));
  const usableLand = E.db.cards.find(c => big.has(c.i) && c.land && !c.basic && c.l === 1 && !c.ci && !a.cards.some(e => e.card === c)), odd = a.bench.slice(-6).map(x => x.card), pick = odd.concat(usableLand || []);
  const kept = E.build({ commanders: [k], owned: big, include: new Set(pick.map(c => c.i).concat(C('Counterspell').i)) });
  ok('chosen cards stay in, lands too, and the rest says why not', kept.check.legal && pick.every(c => kept.cards.some(e => e.card === c)) && kept.unfit.length === 1 && /colors/.test(kept.unfit[0].why), [pick.map(c => c.n), kept.unfit.map(u => u.why)]);
  const lots = [...big.keys()].map(i => E.db.byId.get(i)).filter(c => c.l === 1 && !c.land && !E.cantUse(c, 'R', big) && c !== k).slice(0, 80), full = E.build({ commanders: [k], owned: big, freeBasics: true, include: new Set(lots.map(c => c.i)) });
  ok('choosing too many cards still gives a legal deck', lots.length < 70 || (full.check.legal && full.unfit.length > 0 && full.unfit.every(u => /room/.test(u.why))), [lots.length, full.check.problems, full.unfit.length]);
  const upgrade = (c, o) => { const d = deckOf(c, o), w = d.wants(), o2 = new Map(o); w.forEach(x => o2.set(x.card.i, 1)); return { d, w, g: grade(d), g2: grade(deckOf(c, o2, { include: new Set(w.map(x => x.card.i)) })) }; };
  const ups = some.slice(0, 6).map(c => upgrade(c, cols[2])), tiny = some.concat(cmds.filter(c => c.ci.length === 5).slice(0, 4)).map(c => upgrade(c, cols[5]));
  ok('shopping list: real, legal, not owned, in color, with reasons', ups.concat(tiny).every(u => new Set(u.w.map(x => x.card)).size === u.w.length && u.w.every(x => x.card.l === 1 && x.why && E.cantUse(x.card, E.identity(u.d.commanders), new Map([[x.card.i, 1]])) === '')) && ups.every(u => u.w.every(x => !cols[2].has(x.card.i))));
  ok('shopping list: raises the score', ups.every(u => u.g2.score >= u.g.score) && mean(ups.map(u => u.g2.score - u.g.score)) >= 2, ups.map(u => [u.g.score, u.g2.score]));
  ok('shopping list: finishes a short deck', tiny.every(u => u.g.done || (u.w.length === 100 - u.d.check.total && u.g2.done)), tiny.map(u => [u.d.check.total, u.w.length, u.g2.done]));
  const offBy = []; for (const o of [cols[0], cols[1], cols[4], cols[5]]) for (const free of [true, false]) { const f = E.reach(some, o, free); for (const c of some) { const o2 = new Map(o); const t = E.build({ commanders: [c], owned: o2, freeBasics: free }).check.total; if (Math.abs(t - f.get(c)) > 2) offBy.push([c.n, t, f.get(c)]); } }
  ok('how far a collection reaches matches the real decks', !offBy.length, offBy.slice(0, 5));

  const f1 = E.fits([k], [C('Goblin Chieftain'), C('Llanowar Elves'), C('Wall of Stone')]); ok('commander filter: fits by color and plan', !f1.has(C('Llanowar Elves')) && f1.get(C('Goblin Chieftain')) >= .45 && f1.get(C('Wall of Stone')) < .45, [...f1.values()]);

  // ---- the best owned cards are in, and the reasons others are not
  const better = [], silent = [], exactOf = d => grade(d).exact;
  for (const c of some) for (const o of [cols[2], cols[3]]) {
    const d = deckOf(c, o), g = grade(d); if (!g.done) continue;
    for (const x of new Set(g.checks.flatMap(q => q.add).concat(d.bench.slice(0, 5).map(b => b.card)))) {
      const up = exactOf(deckOf(c, o, { include: new Set([x.i]) })) - g.exact; if (up >= 1) better.push([c.n, x.n, +up.toFixed(2)]);
      if (!(d.whyNot(x).length > 15)) silent.push([c.n, x.n]);
    }
  }
  ok('no owned card left out would add a whole point', !better.length, better.slice(0, 8));
  ok('every owned card left out has a reason', !silent.length, silent.slice(0, 5));
  const w1 = deckOf(k, big, { exclude: new Set([first.i]) }); ok('why not: swapped out, wrong color, not owned, and cards in the deck', /swapped/.test(w1.whyNot(first)) && /colors/.test(w1.whyNot(C('Counterspell'))) && w1.whyNot(w1.cards[0].card) === '' && w1.cards.every(e => w1.whyNot(e.card) === ''), [w1.whyNot(first), w1.whyNot(C('Counterspell'))]);

  // ---- power level and the official brackets (rules of December 14, 2026)
  const pow = (cmd, ...names) => { const d = fake(cmd, names.map(n => [n, 1]).concat([['Island', 10]])); d.changers = d.cards.map(e => e.card).filter(c => c.g).map(c => c.n); return Report.power(d, Report.plans(d)); }, five = 'Kenrith, the Returned King';
  const bs = [pow(five, 'Sol Ring', 'Opt'), pow(five, 'Rhystic Study'), pow(five, 'Mana Vault'), pow(five, 'Exquisite Blood', 'Sanguine Bond'), pow(five, 'Time Warp'), pow(five, 'Time Warp', 'Temporal Mastery'), pow(five, 'Armageddon'), pow(five, 'Rhystic Study', 'Cyclonic Rift', 'Farewell', 'Force of Will'), pow(five, 'Rhystic Study', 'Cyclonic Rift', 'Farewell', 'Force of Will', 'Demonic Tutor', 'Gamble', 'Necropotence'), pow(five, 'Liliana of the Veil')].map(p => p.bracket.n);
  ok('bracket: follows the official rules', same(bs, [2, 3, 4, 4, 2, 4, 5, 4, 5, 2]), bs);
  ok('bracket: fast mana cards are all on the Game Changers list', E.db.cards.filter(c => c.g).length >= 50 && ['Mana Vault', 'Mox Opal', 'Ancient Tomb', "Lion's Eye Diamond"].every(n => C(n).g));
  const pw = o => some.map(c => deckOf(c, o)).filter(d => grade(d).done).map(d => Report.power(d, Report.plans(d)).level), pLo = pw(cols[1]), pHi = pw(cols[3]);
  ok('power: 1 to 10, and a bigger collection makes stronger decks', pLo.concat(pHi).every(x => x >= 1 && x <= 10) && mean(pHi) > mean(pLo) + .5, [pLo, pHi]);

  // ---- building for a chosen bracket, from a collection that owns every limited card
  const rich = new Map(big); E.db.cards.filter(c => c.g || ['Time Warp', 'Temporal Mastery', 'Temporal Manipulation', 'Armageddon', 'Ravages of War', 'Exquisite Blood', 'Sanguine Bond', 'Mindcrank', 'Bloodchief Ascension', 'Dualcaster Mage', 'Twinflame'].includes(c.n)).forEach(c => rich.set(c.i, 1));
  const aimed = (cmd, b, more) => { const d = Report.build(Object.assign({ commanders: [C(cmd)], owned: rich, freeBasics: true }, more), b), pl = Report.plans(d); return { d, g: Report.grade(d, pl), p: Report.power(d, pl) }; };
  const leads = [five, 'Krenko, Mob Boss', 'Talrand, Sky Summoner', 'Elas il-Kor, Sadistic Pilgrim'], free0 = leads.map(n => aimed(n, 0)), off = [], mute = [], buys = [];
  for (const n of leads) for (const b of [2, 3, 4]) {
    const x = aimed(n, b); if (!x.d.check.legal && !x.d.missing.length || !x.g.done || x.p.bracket.n > b) off.push([n, b, x.p.bracket.n, x.p.bracket.why.map(w => w.text)]);
    for (const [i, why] of x.d.barred) if (x.d.whyNot(E.db.byId.get(i)) !== why || x.d.cards.some(e => e.card.i === i)) mute.push(n);
    if (b < 4) { const o2 = new Map(rich), w = x.d.wants(); w.forEach(q => o2.set(q.card.i, 1)); const y = aimed(n, 0, { owned: new Map(x.d.cards.map(e => [e.card.i, e.qty]).concat(w.map(q => [q.card.i, 1]))), include: new Set(w.map(q => q.card.i)) }); if (w.length !== 10 || y.p.bracket.n > Math.max(b, 3)) buys.push([n, b, y.p.bracket.n]); }
  }
  ok('build for a bracket: 100 cards and never above it', !off.length && free0.some(x => x.p.bracket.n > 3), [off, free0.map(x => x.p.bracket.n)]);
  ok('build for a bracket: every card left out says why', !mute.length, mute);
  ok('build for a bracket: the shopping list keeps to it', !buys.length, buys);
  const own1 = aimed('Krenko, Mob Boss', 2, { include: new Set([C('Mana Vault').i]) }); ok('build for a bracket: a card the player chose stays, and the bracket says so', own1.d.cards.some(e => e.card.n === 'Mana Vault') && own1.p.bracket.n === 4, own1.p.bracket.n);
  ok('build for a bracket: no choice builds the same deck as before', JSON.stringify(free0[1].d.cards.map(e => e.card.n)) === JSON.stringify(E.build({ commanders: [k], owned: rich, freeBasics: true }).cards.map(e => e.card.n)));

  // ---- life counter
  const L = Life, g4 = L.create(); let now = 1e6; const ch = (i, w, d, gap = 5000) => L.change(g4, i, w, d, now += gap);
  ok('life: starts at 40 for four players, and limits odd choices', g4.players.length === 4 && g4.players.every(p => p.life === 40) && L.create({ players: 9 }).players.length === 6 && L.create({ players: 0.2 }).players.length >= 1 && g4.foes.length === 0);
  ch(0, 'life', -1); ch(0, 'life', -1, 100); ch(0, 'life', -1, 100); ch(1, 'life', 5);
  ok('life: quick taps are one step to undo', g4.log.length === 2 && g4.players[0].life === 37 && L.undo(g4).d === 5 && L.undo(g4).d === -3 && g4.players[0].life === 40 && g4.players[1].life === 40 && L.undo(g4) === null);
  ch(0, 'cmd:1:0', 20); ok('life: commander damage lowers life, and 20 is not out', g4.players[0].life === 20 && L.out(g4, 0) === ''); ch(0, 'cmd:2:0', 5); ok('life: damage from two commanders is not added up', L.out(g4, 0) === '' && g4.players[0].life === 15);
  ch(0, 'cmd:1:0', 1); ok('life: 21 from one commander is out, and undo brings the player back', /21 commander damage from Player 2/.test(L.out(g4, 0)) && !!L.undo(g4) && L.out(g4, 0) === '' && g4.players[0].life === 15);
  ok('life: counters never go below zero, life can', ch(1, 'poison', -1) === 0 && ch(1, 'cmd:0:0', -3) === 0 && ch(0, 'cmd:2:0', -9) === -5 && g4.players[0].life === 20 && !('2:0' in g4.players[0].cmd) && ch(3, 'life', -45) === -45 && L.out(g4, 3) === 'No life left');
  ch(1, 'poison', 10); ch(2, 'life', -40); ok('life: ten poison is out, and the last one left wins', /poison/.test(L.out(g4, 1)) && L.winner(g4) === 0); ch(0, 'life', -99); ok('life: nobody wins when all are out', L.winner(g4) === -1);
  const before = JSON.stringify(g4.players), sz = g4.log.length; [['life', -3], ['cmd:3:1', 7], ['tax:1', 2], ['poison', 1]].forEach(([w, d]) => ch(2, w, d)); while (g4.log.length > sz) L.undo(g4); ok('life: undoing everything restores every number', JSON.stringify(g4.players) === before);
  ok('life: every step reads as a sentence', g4.log.every(e => /Player \d (lost|gained|got|took)/.test(L.say(g4, e))), g4.log.map(e => L.say(g4, e)));
  ok('life: a saved game opens again, a broken one does not', !!L.open(JSON.parse(JSON.stringify(g4))) && !L.open(null) && !L.open({ version: 1, players: [{}], log: [] }) && !L.open({ version: 1, players: [{ name: 'a' }, { name: 'b' }], log: [] }));
  const me = L.create({ players: 1, foes: [{ name: 'Ben', two: true }] }); L.change(me, 0, 'cmd:1:1', 21, 1); L.addFoe(me); L.addFoe(me); L.addFoe(me);
  ok('life: one player can track commander damage from named opponents', me.players.length === 1 && me.foes.length === 5 && me.players[0].life === 19 && /21 commander damage from Ben/.test(L.out(me, 0)) && /Ben’s second commander/.test(L.say(me, me.log[0])) && L.winner(L.create({ players: 1 })) === -1 && L.open(JSON.parse(JSON.stringify(me))).foes.length === 5);
  ok('life: a new game keeps the names', L.create({ players: 3, from: [{ name: 'Ann', two: true }] }).players.map(p => p.name).join() === 'Ann,Player 2,Player 3');

  // ---- cards that work together
  const mine = [...big.keys()].map(i => E.db.byId.get(i)).filter(c => c && c.l === 1), syn = E.synergies(mine), owns = new Set(mine);
  ok('synergies: owned cards only, each with a reason, never on both sides', syn.length >= 5 && syn.every(s => s.pay.length && s.feed.length && s.pay.concat(s.feed).every(x => owns.has(x.card) && x.why) && new Set(s.pay.concat(s.feed).map(x => x.card)).size === s.pay.length + s.feed.length), syn.map(s => [s.label, s.pay.length, s.feed.length]));
  const few = ['Goblin Chieftain', 'Goblin Guide', 'Mogg Fanatic', 'Raging Goblin', 'Wall of Stone'].map(C), gob = E.synergies(few).find(s => s.id === 'type-Goblin');
  ok('synergies: Goblins go with a Goblin leader', gob && gob.pay.some(x => x.card.n === 'Goblin Chieftain') && gob.feed.length === 3 && !gob.feed.some(x => x.card.n === 'Wall of Stone'), gob && [gob.pay.map(x => x.card.n), gob.feed.map(x => x.card.n)]);
  const pals = E.goesWith(C('Goblin Chieftain'), few);
  ok('goes with: finds partners, not itself or unrelated cards', pals.length === 3 && pals.every(x => x.why && x.card !== C('Goblin Chieftain') && x.card.subs.includes('Goblin')), pals.map(x => [x.card.n, x.why]));
  const snipe = E.goesWith(C('Guttersnipe'), few.concat(['Lightning Bolt', 'Shock', 'Opt'].map(C)));
  ok('goes with: what a card rewards comes before what it is', snipe.slice(0, 3).every(x => /Instant|Sorcery/.test(x.card.front)) && snipe.some(x => x.card.n === 'Goblin Chieftain'), snipe.map(x => x.card.n));
  const anti = ['Negate', 'Thorn of Amethyst'].map(C), guts = C('Guttersnipe'), bolts = ['Lightning Bolt', 'Shock', 'Opt'].map(C), sp = E.synergies(anti.concat(guts, bolts));
  ok('synergies: cards that stop a plan are not shown as rewarding it', sp.length > 0 && sp.every(s => !s.pay.some(x => anti.includes(x.card))) && sp.some(s => s.pay.some(x => x.card === guts)), sp.map(s => [s.label, s.pay.map(x => x.card.n)]));
  ok('synergies: nothing owned gives nothing', E.synergies([]).length === 0 && E.goesWith(C('Sol Ring'), []).length === 0);

  // ---- saved decks set their cards aside
  const S = Stock, pool2 = [...big.keys()].map(i => E.db.byId.get(i)), made = (id, d, more) => Object.assign({ id, name: d.commanders[0].n.split(',')[0], freeBasics: false, commanders: d.commanders.map(c => c.i), cards: d.cards.map(e => [e.card.i, e.qty, e.group, e.why]), stats: d.stats, include: [], exclude: [] }, more);
  const A = made('1', E.build({ commanders: [k], owned: big })), frozen = JSON.stringify(A), sol = A.cards.map(x => E.db.byId.get(x[0])).find(c => !c.land), two = new Map([[sol.i, 2]]), one = new Map([[sol.i, 1]]);
  ok('copies: one of two in a deck leaves one free, the last one leaves none', S.free(two, [A]).get(sol.i) === 1 && !S.free(one, [A]).has(sol.i) && S.held(one, [A]).get(sol.i) === `Your only copy is in your ${A.name} deck.` && !S.held(two, [A]).size);
  ok('copies: a deck being changed may use its own cards, and a deleted deck frees them', S.free(one, [A], '1').get(sol.i) === 1 && S.free(one, []).get(sol.i) === 1);
  const mt = C('Mountain').i; ok('copies: basic lands are set aside only when they are counted', S.uses([A]).has(mt) && !S.uses([Object.assign({}, A, { freeBasics: true })]).has(mt));
  const left2 = S.free(big, [A]), held2 = S.held(big, [A]), B0 = E.build({ commanders: [C('Krenko, Tin Street Kingpin')], owned: left2, held: held2, freeBasics: true }), inA = new Map(A.cards.map(x => [x[0], x[1]]));
  ok('copies: a second deck never uses a copy the first one has', B0.cards.every(e => e.card.basic || e.qty + (inA.get(e.card.i) || 0) <= big.get(e.card.i)), B0.cards.filter(e => !e.card.basic && e.qty + (inA.get(e.card.i) || 0) > big.get(e.card.i)).map(e => e.card.n));
  ok('copies: the shopping list never has a card you already own', B0.wants().every(w => !(big.get(w.card.i) > 0)), B0.wants().filter(w => big.get(w.card.i) > 0).map(w => w.card.n));
  const heldOne = [...held2.keys()].map(i => E.db.byId.get(i)).find(c => !c.land && c !== k); ok('copies: says which deck has a card', /in your/.test(B0.whyNot(heldOne)), B0.whyNot(heldOne));
  ok('copies: the same deck rebuilds the same from its own cards', JSON.stringify(E.build({ commanders: [k], owned: S.free(big, [A], '1') }).cards.map(e => [e.card.i, e.qty])) === JSON.stringify(A.cards.map(x => [x[0], x[1]])));
  const A2 = Object.assign({}, A, { id: '2' }), sh = S.shared(one, [A, A2]).find(x => x.card === sol);
  ok('copies: older decks that share a card are reported, and get different names', sh && sh.need === 2 && sh.have === 1 && !S.shared(two, [A, A2]).some(x => x.card === sol) && S.names([A2, A]).get('2') === A.name + ' (2)' && S.same(A, A2));
  const gone1 = S.take(A, sol.i, pool2), moved = S.take(A, sol.i, pool2, '2');
  ok('taking a card out: one card short, its job counts follow, and it is not put back', S.size(gone1) === 99 && gone1.stats.total === 99 && gone1.exclude.includes(sol.i) && /^1 card short\. .* was taken out\.$/.test(S.short(gone1, [gone1])) && gone1.stats.nonlands === A.stats.nonlands - 1, S.short(gone1, [gone1]));
  ok('moving a card: the deck it left names the deck it went to', /moved to your .* \(2\) deck/.test(S.short(moved, [moved, A2])) && !moved.exclude.includes(sol.i), S.short(moved, [moved, A2]));
  const refilled = S.put(gone1, sol, pool2, null); ok('putting it back fills the gap', S.size(refilled) === 100 && S.short(refilled, [refilled]) === '' && !refilled.exclude.includes(sol.i) && S.same(refilled, A));
  const guest = pool2.find(c => !c.land && !S.cant(A, c)), room = S.makeRoom(A, guest, pool2), full1 = S.put(A, guest, pool2, room);
  const fullDeck = { commanders: [k], cards: full1.cards.map(x => ({ card: E.db.byId.get(x[0]), qty: x[1] })) };
  ok('a card moved into a full deck replaces one, and the deck stays legal', room && !room.land && S.size(full1) === 100 && E.validate(fullDeck, big).legal && full1.include.includes(guest.i), E.validate(fullDeck, big).problems);
  ok('a card can only go where the rules allow', S.cant(A, C('Counterspell')) === 'Outside your commander’s colors.' && S.cant(A, k) === 'It is the commander.' && S.cant(A, sol) === 'It is already in this deck.');
  ok('changing a deck leaves the saved record alone until it is saved', JSON.stringify(A) === frozen);
  const tl = E.tally([k], A.cards.map(x => ({ card: E.db.byId.get(x[0]), qty: x[1] })), pool2), keys = ['total', 'lands', 'nonlands', 'creatures', 'have', 'curve'];
  ok('recounting a deck gives the numbers it was built with', keys.every(x => JSON.stringify(tl.stats[x]) === JSON.stringify(A.stats[x])) && Math.abs(tl.stats.fit - A.stats.fit) < .05, [keys.filter(x => JSON.stringify(tl.stats[x]) !== JSON.stringify(A.stats[x])), tl.stats.fit, A.stats.fit]);

  document.getElementById('out').textContent = lines.join('\n') + `\n\n${failed ? failed + ' FAILED' : 'All ' + lines.length + ' checks passed'}`;
})().catch(e => { document.getElementById('out').textContent = 'Test crashed: ' + e.stack; });
