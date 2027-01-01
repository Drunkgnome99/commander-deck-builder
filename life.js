// Life counter rules: life, commander damage, poison, commander tax, undo and history. Pure logic with no page access.
'use strict';
const Life = (() => {
  const LETHAL = 21, POISON = 10, JOIN = 2000, KEEP = 400;
  const count = n => Math.max(1, Math.min(6, Math.round(n) || 4)), FOES = 5;
  // Someone tracking only themselves still takes commander damage from opponents, who have a name here but no life total.
  const foe = (i, old) => ({ name: old ? old.name : `Opponent ${i + 1}`, two: !!(old && old.two) });
  const source = (g, k) => g.players[k] || (g.foes || [])[k - g.players.length] || { name: 'Opponent', two: false };
  function addFoe(g) { if (g.foes.length < FOES) g.foes.push(foe(g.foes.length)); }

  function create(opts = {}) {
    const n = count(opts.players), start = Math.max(1, Math.min(999, Math.round(opts.life) || 40)), old = opts.from || [];
    return { version: 1, start, log: [], foes: n > 1 ? [] : Array.from({ length: Math.max(3, (opts.foes || []).length) }, (_, i) => foe(i, (opts.foes || [])[i])), players: Array.from({ length: n }, (_, i) => ({ name: old[i] ? old[i].name : `Player ${i + 1}`, two: !!(old[i] && old[i].two), life: start, poison: 0, tax: [0, 0], cmd: {} })) };
  }

  // `what` is life, poison, tax:0, tax:1 or cmd:<player>:<0 or 1> (damage taken from that player's first or second commander).
  const read = (p, what) => { const [k, a, b] = what.split(':'); return k === 'life' ? p.life : k === 'poison' ? p.poison : k === 'tax' ? p.tax[+a] : p.cmd[a + ':' + b] || 0; };
  function add(p, what, d) {
    const [k, a, b] = what.split(':');
    if (k === 'life') p.life += d; else if (k === 'poison') p.poison += d; else if (k === 'tax') p.tax[+a] += d;
    else { const key = a + ':' + b; p.cmd[key] = (p.cmd[key] || 0) + d; if (!p.cmd[key]) delete p.cmd[key]; p.life -= d; } // commander damage is also ordinary damage
  }
  // Changes one number and remembers it. Quick taps on the same number count as one step, for undo and the history.
  function change(g, i, what, d, now = Date.now()) {
    const p = g.players[i]; if (!p || !d) return 0;
    if (what !== 'life') d = Math.max(-read(p, what), d); // only life can go below zero
    if (!d) return 0;
    add(p, what, d);
    const last = g.log[g.log.length - 1];
    if (last && last.p === i && last.what === what && now - last.t < JOIN) { last.d += d; last.t = now; if (!last.d) g.log.pop(); }
    else { g.log.push({ p: i, what, d, t: now }); if (g.log.length > KEEP) g.log.shift(); }
    return d;
  }
  function undo(g) { const e = g.log.pop(); if (e) add(g.players[e.p], e.what, -e.d); return e || null; }

  // Why a player has lost, or an empty text. It follows the numbers, so fixing a mistake brings the player back.
  function out(g, i) {
    const p = g.players[i], hit = Object.entries(p.cmd).find(([, n]) => n >= LETHAL);
    if (p.life <= 0) return 'No life left';
    if (hit) return `${hit[1]} commander damage from ${source(g, +hit[0].split(':')[0]).name}`;
    return p.poison >= POISON ? `${p.poison} poison counters` : '';
  }
  function winner(g) { if (g.players.length < 2) return -1; const left = g.players.map((_, i) => i).filter(i => !out(g, i)); return left.length === 1 ? left[0] : -1; }
  const worst = p => Math.max(0, ...Object.values(p.cmd));
  function say(g, e) {
    const who = g.players[e.p].name, n = Math.abs(e.d), [k, a, b] = e.what.split(':');
    if (k === 'life') return `${who} ${e.d < 0 ? 'lost' : 'gained'} ${n} life`;
    if (k === 'poison') return `${who} ${e.d < 0 ? 'lost' : 'got'} ${n} poison`;
    const which = (p, x) => p.two ? (x === '1' ? ' second' : ' first') : '';
    if (k === 'tax') return e.d > 0 ? `${who} cast their${which(g.players[e.p], a)} commander${n > 1 ? ` ${n} times` : ''}` : `${who} took back ${n} commander ${n > 1 ? 'casts' : 'cast'}`;
    return `${who} ${e.d > 0 ? 'took' : 'took back'} ${n} damage from ${source(g, +a).name}’s${which(source(g, +a), b)} commander`;
  }
  // A saved game, or null when it can't be used.
  function open(raw) {
    const num = x => Number.isFinite(x);
    if (!raw || raw.version !== 1 || !Array.isArray(raw.players) || raw.players.length < 1 || raw.players.length > 6 || !Array.isArray(raw.log)) return null;
    raw.foes = (Array.isArray(raw.foes) ? raw.foes : []).filter(f => f && typeof f.name === 'string').slice(0, FOES);
    return raw.players.every(p => p && typeof p.name === 'string' && num(p.life) && num(p.poison) && Array.isArray(p.tax) && p.tax.length === 2 && p.cmd && typeof p.cmd === 'object') ? raw : null;
  }
  return { source, addFoe, FOES, create, change, undo, out, winner, worst, say, read, open, LETHAL, POISON };
})();
