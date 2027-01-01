// The life counter's screens: setting up a game, the table everyone taps on, and each player's other counters.
'use strict';
const Table = (() => {
  const box = $('#table'), dlg = $('#life-dialog'), KEY = 'cdb:life';
  let game = null, setup = { players: 4, life: 40 }, sheet = null, lock = null, first = -1, shownWinner = -1;
  const delta = new Map(); // life changes still shown next to each total: player -> { d, timer }
  try { game = Life.open(JSON.parse(localStorage.getItem(KEY))); } catch (e) { /* start fresh */ }
  if (game) setup = { players: game.players.length, life: game.start };
  let warned = false;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(game)); } catch (e) { if (!warned) { warned = true; notice('This browser can’t save the game, so keep the app open while you play.', true); } } };
  const signed = d => (d < 0 ? '−' : '+') + Math.abs(d);
  const started = () => !!game && game.log.length > 0;

  // ---------------------------------------------------------- the Life tab

  function draw() {
    const pick = (name, list, on) => `<div class="row choices" role="group" aria-label="${name}">${list.map(n => `<button type="button" data-set="${name === 'Players' ? 'players' : 'life'}" data-n="${n}" aria-pressed="${n === on}">${n}</button>`).join('')}</div>`;
    $('#life').innerHTML = `${game ? `<div class="panel"><h2>Your game</h2><ul class="standing">${game.players.map((p, i) => `<li><i class="seat s${i}"></i><span>${esc(p.name)}${Life.out(game, i) ? `<span class="soft small">Out: ${esc(Life.out(game, i))}</span>` : ''}</span><b>${p.life}</b></li>`).join('')}</ul><div class="row"><button class="primary" data-go-table>${started() ? 'Continue game' : 'Open the table'}</button></div></div>` : ''}
      <div class="panel"><h2>${game ? 'New game' : 'Life counter'}</h2><p class="soft">Put the phone in the middle of the table. Everyone gets their own side to tap. Or pick 1 to track only yourself.</p>
      <h3>Players</h3>${pick('Players', [1, 2, 3, 4, 5, 6], setup.players)}<h3>Starting life</h3>${pick('Starting life', [20, 25, 30, 40], setup.life)}
      <div class="row"><button ${game ? '' : 'class="primary"'} data-new>Start ${game ? 'a new game' : 'game'}</button></div></div>`;
  }
  $('#life').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const D = b.dataset;
    if (D.set) { setup[D.set] = +D.n; draw(); $(`#life [data-set="${D.set}"][data-n="${D.n}"]`).focus(); }
    if (D.goTable !== undefined) enter();
    if (D.new !== undefined) { if (started() && !confirm('Start a new game? The current one will be cleared.')) return; fresh(setup); enter(); }
  });
  function fresh(s) { game = Life.create({ players: s.players, life: s.life, from: game && game.players, foes: game && game.foes }); first = shownWinner = -1; for (const x of delta.values()) clearTimeout(x.timer); delta.clear(); save(); }

  // ---------------------------------------------------------- the table

  // Keeps the screen on while the table is open, where the browser allows it.
  async function awake() { try { if (!box.hidden && navigator.wakeLock && document.visibilityState === 'visible' && (!lock || lock.released)) lock = await navigator.wakeLock.request('screen'); } catch (e) { /* not allowed */ } }
  document.addEventListener('visibilitychange', awake);
  function enter() { history.pushState({ table: true }, ''); sync(); }
  function leave() { if (history.state && history.state.table) history.back(); else sync(); }
  // The table is a step in the Back history, so the phone's Back button closes it instead of leaving the app.
  function sync() {
    const on = !!game && !!(history.state && (history.state.table || (history.state.dialog && !box.hidden)));
    if (on !== box.hidden) { if (on) lay(); return; }
    box.hidden = !on; document.documentElement.classList.toggle('at-table', on);
    if (on) { lay(); awake(); } else { if (lock) { lock.release().catch(() => {}); lock = null; } draw(); }
  }
  addEventListener('popstate', () => setTimeout(sync));
  let wide = null;
  const isWide = () => innerWidth > innerHeight;
  addEventListener('resize', () => { if (!box.hidden && isWide() !== wide) lay(); });

  // Where each player sits: upright phones seat them along the long sides, sideways ones above and below.
  function seats(n, across) {
    if (n === 1) return { cols: 1, rows: 1, at: [[1, 1, 0]] };
    if (n === 2) return { cols: 1, rows: 2, at: [[1, 1, 180], [2, 1, 0]] };
    if (across) { const c = Math.ceil(n / 2), top = Math.floor(n / 2), k = top * c; return { cols: k, rows: 2, at: Array.from({ length: n }, (_, i) => i < top ? [1, i * (k / top) + 1, 180, k / top] : [2, (i - top) * (k / c) + 1, 0, k / c]) }; }
    return { cols: 2, rows: Math.ceil(n / 2), at: Array.from({ length: n }, (_, i) => n % 2 && i === n - 1 ? [Math.ceil(n / 2), 1, 0, 2] : [Math.floor(i / 2) + 1, i % 2 + 1, i % 2 ? 270 : 90]) };
  }
  function lay() {
    wide = isWide(); const s = seats(game.players.length, wide);
    box.style.gridTemplateColumns = `repeat(${s.cols}, minmax(0, 1fr))`; box.style.gridTemplateRows = `repeat(${s.rows}, minmax(0, 1fr))`;
    box.innerHTML = s.at.map(([r, c, turn, span], i) => `<section class="seat s${i}" data-seat="${i}" style="grid-row:${r};grid-column:${c} / span ${span || 1}"><div class="face t${turn}">
      <button class="half minus" data-d="-1"><span aria-hidden="true">−</span></button><button class="half plus" data-d="1"><span aria-hidden="true">+</span></button>
      <p class="who"></p><output class="total"></output><p class="delta" aria-hidden="true"></p><button class="more-counts" data-counts="${i}"></button></div></section>`).join('') + '<button id="table-menu" aria-label="Game menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>';
    // The menu sits where corners of seats meet, or at the left edge when none do, so it covers no names.
    const n = game.players.length, m = $('#table-menu').style; m.top = n === 1 ? 'calc(34px + env(safe-area-inset-top))' : s.rows === 3 ? 'calc(100% / 3)' : '50%'; m.left = n < 4 || (wide && n === 5) ? 'calc(34px + env(safe-area-inset-left))' : wide && n === 6 ? 'calc(100% / 3)' : '50%';
    game.players.forEach((_, i) => paint(i));
  }
  function paint(i) {
    const el = box.querySelector(`[data-seat="${i}"]`); if (!el) return;
    const p = game.players[i], why = Life.out(game, i), won = Life.winner(game) === i, x = delta.get(i), worst = Life.worst(p), casts = p.tax[0] + p.tax[1];
    el.classList.toggle('out', !!why); el.classList.toggle('first', first === i); el.classList.toggle('won', won);
    el.querySelector('.who').textContent = p.name + (won ? ' wins!' : why ? ' is out' : first === i ? ' goes first' : '');
    const t = el.querySelector('.total'); t.textContent = p.life; t.dataset.len = String(p.life).length;
    el.querySelector('.delta').textContent = x && x.d ? signed(x.d) : '';
    el.querySelector('.minus').setAttribute('aria-label', `${p.name}: lose 1 life`); el.querySelector('.plus').setAttribute('aria-label', `${p.name}: gain 1 life`);
    const bits = [worst && `Commander ${worst}/${Life.LETHAL}`, p.poison && `Poison ${p.poison}/${Life.POISON}`, casts && `Tax +${p.tax.map(n => n * 2).filter((n, k) => n && (k === 0 || p.two)).join(', +')}`].filter(Boolean);
    const m = el.querySelector('.more-counts'); m.textContent = bits.join('   ') || 'Commander damage'; m.setAttribute('aria-label', `${p.name}: commander damage, poison and tax. ${bits.join(', ')}`);
  }
  const paintAll = () => game.players.forEach((_, i) => paint(i));
  function life(i, d) {
    Life.change(game, i, 'life', d); bump(i, d); save(); first = -1; paintAll();
  }
  function bump(i, d) {
    const x = delta.get(i) || { d: 0 }; clearTimeout(x.timer); x.d += d; x.timer = setTimeout(() => { delta.delete(i); if (!box.hidden) paint(i); }, 2000); delta.set(i, x);
  }
  // Each finger is followed by itself, so several players can tap at once. Holding changes life by 10.
  const fingers = new Map();
  box.addEventListener('pointerdown', e => {
    const b = e.target.closest('.half'); if (!b || e.button) return;
    const i = +b.closest('[data-seat]').dataset.seat, d = +b.dataset.d, f = { b, i, d, x: e.clientX, y: e.clientY, held: false };
    const ten = () => { f.held = true; life(i, d * 10); f.timer = setTimeout(ten, 700); };
    f.timer = setTimeout(ten, 550); fingers.set(e.pointerId, f); b.classList.add('down');
    if (b.hasPointerCapture && b.hasPointerCapture(e.pointerId)) b.releasePointerCapture(e.pointerId);
  });
  const lift = (e, count) => {
    const f = fingers.get(e.pointerId); if (!f) return;
    clearTimeout(f.timer); fingers.delete(e.pointerId); f.b.classList.remove('down');
    if (count && !f.held && Math.hypot(e.clientX - f.x, e.clientY - f.y) < 40) life(f.i, f.d);
  };
  addEventListener('pointerup', e => lift(e, true)); addEventListener('pointercancel', e => lift(e, false));
  box.addEventListener('contextmenu', e => e.preventDefault());
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.classList.contains('half')) { if (e.detail === 0) life(+b.closest('[data-seat]').dataset.seat, +b.dataset.d); return; } // keyboard and screen readers
    if (b.dataset.counts) { sheet = { kind: 'player', i: +b.dataset.counts }; fill(); openDialog(dlg); dlg.scrollTop = 0; }
    if (b.id === 'table-menu') { sheet = { kind: 'menu' }; fill(); openDialog(dlg); dlg.scrollTop = 0; }
  });

  // ---------------------------------------------------------- windows on top of the table

  const step = (text, what, value, note, warn, seat) => { const label = esc(text); return `<div class="count-row"><span>${seat === undefined ? '' : `<i class="seat s${seat}"></i>`}${label}${note ? `<span class="soft small">${note}</span>` : ''}</span><div class="stepper"><button type="button" data-what="${what}" data-by="-1" aria-label="One less: ${label}" ${value ? '' : 'disabled'}>−</button><output class="${warn ? 'warn' : ''}">${value}</output><button type="button" data-what="${what}" data-by="1" aria-label="One more: ${label}">+</button></div></div>`; };
  function fill() {
    const head = t => `<form method="dialog" class="row between"><h2>${t}</h2><button>Done</button></form>`;
    if (sheet.kind === 'player') {
      const i = sheet.i, p = game.players[i], why = Life.out(game, i);
      const solo = game.players.length === 1, from = game.players.concat(game.foes).flatMap((q, k) => k === i ? [] : (q.two ? [0, 1] : [0]).map(c => { const what = `cmd:${k}:${c}`, v = Life.read(p, what); return step(`${q.name}${q.two ? (c ? ', second' : ', first') : ''}`, what, v, '', v >= Life.LETHAL, k); }));
      dlg.innerHTML = `${head(esc(p.name))}<p class="big-life"><b>${p.life}</b> life${why ? ` <span class="warn small">Out: ${esc(why)}</span>` : ''}</p>
        <h3>Commander damage taken from</h3><p class="soft small">This lowers life too. 21 from one commander and you’re out.</p>${from.join('')}${solo && game.foes.length < Life.FOES ? '<div class="row"><button type="button" data-do="foe">Add an opponent</button></div>' : ''}
        <h3>Other</h3>${step('Poison', 'poison', p.poison, '10 and you’re out', p.poison >= Life.POISON)}
        ${(p.two ? [0, 1] : [0]).map(c => step(p.two ? `Times cast, ${c ? 'second' : 'first'} commander` : 'Times you cast your commander', `tax:${c}`, p.tax[c], p.tax[c] ? `Next time costs ${p.tax[c] * 2} extra` : 'Each time adds 2 to the cost of the next')).join('')}
        <h3>${solo ? 'You' : 'Player'}</h3><label>Name<input type="text" id="seat-name" maxlength="20" value="${esc(p.name)}" autocomplete="off"></label><label class="check"><input type="checkbox" id="seat-two" ${p.two ? 'checked' : ''}> Has two commanders</label>
        ${solo ? `<details class="more"><summary><span>Opponents’ names</span></summary>${game.foes.map((f, k) => `<label>Opponent ${k + 1}<input type="text" data-foe="${k}" maxlength="20" value="${esc(f.name)}" autocomplete="off"></label><label class="check"><input type="checkbox" data-foe-two="${k}" ${f.two ? 'checked' : ''}> Has two commanders</label>`).join('')}</details>` : ''}`;
    } else if (sheet.kind === 'menu') {
      const last = game.log[game.log.length - 1];
      dlg.innerHTML = `${head('Game')}<div class="stack"><button type="button" data-do="undo" ${last ? '' : 'disabled'}>Undo${last ? `: ${esc(Life.say(game, last))}` : ''}</button>${game.players.length > 1 ? '<button type="button" data-do="first">Pick who goes first</button>' : ''}<button type="button" data-do="roll">Roll a 20-sided die</button><button type="button" data-do="again">Start over${game.players.length > 1 ? ' with the same players' : ''}</button><button type="button" data-do="leave">Close the table</button></div>
        <p id="roll" class="roll" role="status"></p><p class="soft small">Tap a side to change life by 1. Hold it to change by 10. Your game is saved as you play.</p>
        <h3>What happened</h3>${game.log.length ? `<ol class="happened">${game.log.slice(-40).reverse().map(e => `<li>${esc(Life.say(game, e))}</li>`).join('')}</ol>` : '<p class="soft">Nothing yet.</p>'}`;
    }
  }
  dlg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !sheet) return; const D = b.dataset;
    if (D.what) {
      const was = game.players[sheet.i].life; Life.change(game, sheet.i, D.what, +D.by); const d = game.players[sheet.i].life - was; if (d) bump(sheet.i, d);
      save(); paintAll(); refill();
      const at = dlg.querySelector(`[data-what="${D.what}"][data-by="${D.by}"]`); (at.disabled ? dlg.querySelector(`[data-what="${D.what}"][data-by="1"]`) : at).focus({ preventScroll: true });
    }
    if (D.do === 'undo') { const u = Life.undo(game); if (u) { delta.delete(u.p); save(); paintAll(); fill(); const at = dlg.querySelector('[data-do=undo]'); if (!at.disabled) at.focus(); } }
    if (D.do === 'roll') $('#roll').textContent = `You rolled ${1 + Math.floor(Math.random() * 20)}.`;
    if (D.do === 'foe') { Life.addFoe(game); save(); refill(); (dlg.querySelector('[data-do=foe]') || dlg.querySelector(`[data-what="cmd:${game.foes.length}:0"][data-by="1"]`)).focus({ preventScroll: true }); }
    if (D.do === 'first') { closeDialog(dlg); pickFirst(); }
    if (D.do === 'again') { if (started() && !confirm('Start over? Everyone goes back to their starting life.')) return; fresh({ players: game.players.length, life: game.start }); closeDialog(dlg); lay(); }
    if (D.do === 'leave') { dlg.close(); history.go(-2); }
  });
  // Draws the window again without moving it or closing what is open.
  function refill() { const y = dlg.scrollTop, open = !!dlg.querySelector('details[open]'); fill(); if (open && dlg.querySelector('details')) dlg.querySelector('details').open = true; dlg.scrollTop = y; }
  const rename = () => { const v = $('#seat-name'); if (!v || !sheet || sheet.kind !== 'player') return; game.players[sheet.i].name = v.value.trim() || `Player ${sheet.i + 1}`; save(); paintAll(); };
  dlg.addEventListener('input', e => {
    if (e.target.id === 'seat-name') rename();
    if (e.target.dataset.foe) { const k = +e.target.dataset.foe; game.foes[k].name = e.target.value.trim() || `Opponent ${k + 1}`; save(); }
  });
  dlg.addEventListener('change', e => {
    if (e.target.dataset.foeTwo) { const k = e.target.dataset.foeTwo; game.foes[+k].two = e.target.checked; save(); refill(); dlg.querySelector(`[data-foe-two="${k}"]`).focus({ preventScroll: true }); }
    if (e.target.dataset.foe) { const k = e.target.dataset.foe; setTimeout(() => { const at = document.activeElement, next = at && dlg.contains(at) ? (at.id ? '#' + at.id : ['foe', 'foe-two', 'what'].filter(a => at.hasAttribute('data-' + a)).map(a => `[data-${a}="${at.getAttribute('data-' + a)}"]${a === 'what' ? `[data-by="${at.dataset.by}"]` : ''}`)[0]) : ''; if (sheet && sheet.kind === 'player' && dlg.open) { refill(); if (next && dlg.querySelector(next)) dlg.querySelector(next).focus({ preventScroll: true }); } }, 250); } if (e.target.id === 'seat-two') { game.players[sheet.i].two = e.target.checked; save(); paintAll(); fill(); $('#seat-two').focus(); } });
  dlg.addEventListener('close', () => { if (!box.hidden && game) paintAll(); });
  let spin = 0;
  function pickFirst() {
    const n = game.players.length, end = Math.floor(Math.random() * n), calm = matchMedia('(prefers-reduced-motion: reduce)').matches; let left = calm ? 0 : n * 2 + end, run = ++spin;
    const next = () => { if (run !== spin || !game) return; first = calm ? end : (n * 2 + end - left) % n; paintAll(); if (left-- > 0) setTimeout(next, 90 + (left < 4 ? 90 : 0)); else setTimeout(() => { if (run === spin && first === end) { first = -1; if (!box.hidden) paintAll(); } }, 6000); };
    next();
  }
  draw(); setTimeout(sync);
  return { draw };
})();
