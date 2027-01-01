// Which copies are where: a saved deck sets its cards aside, so other decks can only use the copies that are left.
// Nothing here changes what it is given. Changing a deck returns a new record, ready to save.
'use strict';
const Stock = (() => {
  const card = id => Engine.db.byId.get(id), and = list => list.length < 3 ? list.join(' and ') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
  // A deck saved with "I have plenty of basic lands" doesn't set basic lands aside.
  const counts = (r, id) => !(r.freeBasics !== false && card(id) && card(id).basic);
  const size = r => r.commanders.length + r.cards.reduce((a, x) => a + x[1], 0);

  // Card id -> the decks it is in: [{ deck, n, lead }].
  function uses(decks, skip) {
    const out = new Map(), add = (id, deck, n, lead) => {
      const list = out.get(id) || [], old = list.find(x => x.deck === deck);
      if (old) { old.n += n; old.lead = old.lead || lead; } else list.push({ deck, n, lead });
      out.set(id, list);
    };
    for (const r of decks) if (r.id !== skip) { for (const id of r.commanders) add(id, r, 1, true); for (const [id, n] of r.cards) if (counts(r, id)) add(id, r, n, false); }
    return out;
  }
  const used = list => (list || []).reduce((a, x) => a + x.n, 0);
  // The copies left over for a new deck. `skip` is a deck being changed, which may use its own cards again.
  function free(owned, decks, skip) {
    const u = uses(decks, skip), out = new Map();
    for (const [id, n] of owned) { const k = n - used(u.get(id)); if (k > 0) out.set(id, k); }
    return out;
  }
  // Decks can share a name, so the later ones get a number.
  function names(decks) {
    const seen = new Map(), out = new Map();
    for (const r of [...decks].sort((a, b) => +a.id - +b.id)) { const k = (seen.get(r.name) || 0) + 1; seen.set(r.name, k); out.set(r.id, k > 1 ? `${r.name} (${k})` : r.name); }
    return out;
  }
  // "your Krenko deck", "your Krenko and Atraxa decks"
  const yours = (list, label) => `your ${and(list.map(x => label.get(x.deck.id)))} deck${list.length > 1 ? 's' : ''}`;
  // Owned cards with no copy left, and the sentence that says where they are.
  function held(owned, decks, skip) {
    const u = uses(decks, skip), label = names(decks), out = new Map();
    for (const [id, list] of u) { const n = owned.get(id) || 0; if (n > 0 && used(list) >= n) out.set(id, `${n === 1 ? 'Your only copy is' : n === 2 ? 'Both of your copies are' : `All ${n} of your copies are`} in ${yours(list, label)}.`); }
    return out;
  }
  // Cards that two or more decks use, without enough copies for all of them. Decks saved by older versions can have these.
  function shared(owned, decks) {
    return [...uses(decks)].map(([id, list]) => ({ card: card(id), id, in: list, need: used(list), have: owned.get(id) || 0 })).filter(x => x.card && x.in.length > 1 && x.need > x.have).sort((a, b) => a.card.n.localeCompare(b.card.n));
  }
  const list = r => JSON.stringify([[...r.commanders].sort(), r.cards.map(x => [x[0], x[1]]).sort((a, b) => a[0] < b[0] ? -1 : 1)]);

  // ---- changing a saved deck
  const counted = (r, cards, pool) => {
    const cmds = r.commanders.map(card).filter(Boolean), known = cards.filter(x => card(x[0]));
    const t = Engine.tally(cmds, known.map(x => ({ card: card(x[0]), qty: x[1] })), pool, new Set(r.themesOff));
    if (r.stats && r.stats.landGoal) t.stats.landGoal = r.stats.landGoal;
    return t;
  };
  const changed = (r, cards, pool, more) => Object.assign({}, r, { cards, stats: counted(r, cards, pool).stats, edited: new Date().toISOString() }, more);
  const fewer = (cards, id) => cards.map(x => x[0] === id ? [x[0], x[1] - 1, ...x.slice(2)] : x).filter(x => x[1] > 0);
  // Takes one copy out. `to` is the deck it went to, if any. A card that was simply removed is not picked again when the deck is rebuilt.
  function take(r, id, pool, to) {
    const cards = fewer(r.cards, id), still = cards.some(x => x[0] === id);
    return changed(r, cards, pool, { include: still ? r.include : (r.include || []).filter(x => x !== id), exclude: to || still ? r.exclude || [] : [...new Set([...(r.exclude || []), id])], gone: (r.gone || []).concat({ id, to: to || '' }) });
  }
  // Why this card can't go in a deck, or '' when it can.
  function cant(r, c) {
    const cmds = r.commanders.map(card).filter(Boolean), has = (r.cards.find(x => x[0] === c.i) || [0, 0])[1];
    if (r.commanders.includes(c.i)) return 'It is the commander.';
    if (has >= Engine.copyLimit(c)) return 'It is already in this deck.';
    return Engine.cantUse(c, Engine.identity(cmds), new Map([[c.i, 1]]));
  }
  // The card to take out when a full deck gets a new one: whichever leaves the deck with the best score.
  function makeRoom(r, c, pool) {
    if (size(r) < 100) return null;
    const keep = new Set(r.include), t = counted(r, r.cards, pool);
    const can = t.cards.filter(e => e.card.land === c.land && !keep.has(e.card.i) && e.card !== c);
    const rate = e => 3 * Math.min(1, e.syn) + 1.5 * Engine.quality(e.card), try_ = (can.length ? can : t.cards.filter(e => e.card !== c)).sort((a, b) => rate(a) - rate(b)).slice(0, 12);
    let best = null, top = -Infinity;
    for (const e of try_) {
      const n = counted(r, fewer(r.cards, e.card.i).concat([[c.i, 1]]), pool), d = { commanders: r.commanders.map(card).filter(Boolean), cards: n.cards, stats: n.stats, missing: [], check: { total: 100, legal: true, problems: [] } };
      const s = Report.grade(d, Report.plans(d, null)).exact; if (s > top) { top = s; best = e.card; }
    }
    return best;
  }
  function put(r, c, pool, out) {
    const cards = (out ? fewer(r.cards, out.i) : r.cards).filter(x => x[0] !== c.i), had = r.cards.find(x => x[0] === c.i), all = cards.concat([[c.i, (had ? had[1] : 0) + 1]]);
    const e = counted(r, all, pool).cards.find(x => x.card === c), at = (r.gone || []).findIndex(g => g.id === c.i), gone = (r.gone || []).filter((g, i) => i !== (at < 0 ? 0 : at)); // a new card fills one gap
    return changed(r, cards.concat([[c.i, e.qty, e.group, e.why]]), pool, { include: [...new Set([...(r.include || []), c.i])], exclude: (r.exclude || []).filter(x => x !== c.i), gone: out ? r.gone || [] : gone });
  }
  // What to say about a deck that is not full, such as "1 card short. Sol Ring is now in your Atraxa deck."
  function short(r, decks) {
    const n = 100 - size(r); if (n <= 0) return '';
    const label = names(decks), by = new Map(); for (const g of r.gone || []) { const to = label.has(g.to) && g.to !== r.id ? g.to : ''; if (card(g.id)) by.set(to, (by.get(to) || []).concat(card(g.id).n.split(' // ')[0])); }
    return [`${n} ${n === 1 ? 'card' : 'cards'} short.`, ...[...by].map(([to, l]) => `${l.length > 4 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : and(l)} ${l.length > 1 ? 'were' : 'was'} ${to ? `moved to your ${label.get(to)} deck` : 'taken out'}.`)].join(' ');
  }
  return { uses, used, free, held, names, yours, shared, take, put, cant, makeRoom, short, size, same: (a, b) => list(a) === list(b) };
})();
