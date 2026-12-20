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

  document.getElementById('out').textContent = lines.join('\n') + `\n\n${failed ? failed + ' FAILED' : 'All ' + lines.length + ' checks passed'}`;
})().catch(e => { document.getElementById('out').textContent = 'Test crashed: ' + e.stack; });
