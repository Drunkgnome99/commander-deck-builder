// Scanning screen: reads cards from the camera or from photos and collects them in a tray before they are saved.
'use strict';
(() => {
  const live = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia); // browsers allow this only on the PC itself or over https
  const tray = new Map(JSON.parse(localStorage.getItem('tray') || '[]'));
  let stream = null, running = 0, last = null, blank = 0, agree = { id: null, n: 0 }, sound = null;

  const canvas = document.createElement('canvas');
  let lean = 0; // how much the last card was tilted: people hold the next one much the same way
  async function read(source, sx, sy, sw, sh, turn = 0) {
    const k = Math.min(Backend.ocrSize / Math.max(sw, sh), 2), w = Math.round(sw * k), h = Math.round(sh * k), flip = turn % 180 !== 0;
    canvas.width = flip ? h : w; canvas.height = flip ? w : h;
    const g = canvas.getContext('2d');
    g.translate(canvas.width / 2, canvas.height / 2); g.rotate(turn * Math.PI / 180);
    g.drawImage(source, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
    return Identify.identify(await Backend.ocr(canvas));
  }
  // First only the strip with the name, which is quick. The whole card is read when that isn't clear.
  async function look(source, x, y, w, h) {
    const strip = async tilt => {
      const sw = w * 1.02, sh = h * .17, k = Math.min(900 / sw, 2), up = h / 2 - h * .065;
      canvas.width = Math.round(sw * k); canvas.height = Math.round(sh * k);
      const g = canvas.getContext('2d'), W = source.videoWidth || source.width, H = source.videoHeight || source.height;
      // Put the middle of the name strip, as it lies on a card tilted this much, in the middle of the picture.
      g.translate(canvas.width / 2, canvas.height / 2); g.rotate(-tilt); g.scale(k, k);
      g.translate(-(x + w / 2 + up * Math.sin(tilt)), -(y + h / 2 - up * Math.cos(tilt)));
      g.drawImage(source, 0, 0, W, H);
      return Identify.byName(await Backend.ocr(canvas));
    };
    const quick = await strip(lean);
    // Right after a card, a strip without words means it was taken away. No need to read the whole picture.
    if (quick.sure || (quick.blank && last && stream)) return quick;
    for (const t of [0, .05, -.05]) if (t !== lean) { const r = await strip(t); if (r.sure) { lean = t; return r; } }
    return read(source, x, y, w, h);
  }

  function add(c, n = 1) {
    tray.set(c.i, (tray.get(c.i) || 0) + n);
    if (tray.get(c.i) <= 0) tray.delete(c.i);
    localStorage.setItem('tray', JSON.stringify([...tray]));
    drawTray();
  }
  function beep() {
    try { sound = sound || new AudioContext(); const o = sound.createOscillator(), g = sound.createGain(); o.frequency.value = 880; g.gain.value = .08; o.connect(g).connect(sound.destination); o.start(); o.stop(sound.currentTime + .09); } catch (e) { /* sound is optional */ }
  }
  const say = (html) => { $('#scan-say').innerHTML = html; };
  const choices = r => r.options.length ? `Is it ${r.options.slice(0, 3).map(o => `<button data-scan-add="${o.c.i}">${esc(o.c.n)}</button>`).join(' ')} ?` : '';

  // ---------------------------------------------------------- camera

  async function start() {
    stop(); say('Starting the camera…'); showLast(null);
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 }, facingMode: 'environment' }, audio: false }); }
    catch (e) { say(e.name === 'NotAllowedError' ? 'Camera access was blocked. Allow it in the browser’s address bar, then try again.' : 'No camera could be opened. Close other apps that use it, then try again.'); return; }
    const v = $('#scan-video'); v.srcObject = stream; await v.play();
    $('#scan-live').hidden = false; $('#scan-start').textContent = 'Stop camera'; $('#scan').classList.add('on');
    const track = stream.getVideoTracks()[0], can = track.getCapabilities ? track.getCapabilities() : {};
    if (can.focusMode && can.focusMode.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    $('#scan-light').hidden = !can.torch; light(false);
    if (navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { if (stream) awake = l; else l.release(); }).catch(() => {});
    placeGuide(); $('#scan-live').scrollIntoView({ block: 'nearest' });
    last = null; blank = 0; agree = { id: null, n: 0 };
    say('Hold a card in the frame, name at the top.');
    loop(++running);
  }
  function stop() {
    running++;
    if (stream) stream.getTracks().forEach(t => t.stop());
    if (awake) { awake.release().catch(() => {}); awake = null; }
    stream = null; $('#scan-live').hidden = true; $('#scan-start').textContent = 'Scan with camera'; $('#scan').classList.remove('on');
  }
  let awake = null, lit = false, still = null;
  function light(on) {
    lit = on; $('#scan-light').setAttribute('aria-pressed', on);
    if (stream && !$('#scan-light').hidden) stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }).catch(() => {});
  }
  // The card-shaped frame on screen: as large as fits, in the middle.
  function guide() {
    const b = $('#scan-live'), W = b.clientWidth, H = b.clientHeight, h = Math.min(H * .94, W * .92 * 88 / 63), w = h * 63 / 88;
    return { W, H, w, h, x: (W - w) / 2, y: (H - h) / 2 };
  }
  function placeGuide() { const g = guide(), s = $('#scan-live .guide').style; s.left = g.x + 'px'; s.top = g.y + 'px'; s.width = g.w + 'px'; s.height = g.h + 'px'; }
  addEventListener('resize', () => { if (stream) placeGuide(); });
  // The same frame as a part of the camera picture, which fills the box and is cropped at the edges.
  function frame(v) {
    const g = guide(), k = Math.max(g.W / v.videoWidth, g.H / v.videoHeight);
    return [(g.x - (g.W - v.videoWidth * k) / 2) / k, (g.y - (g.H - v.videoHeight * k) / 2) / k, g.w / k, g.h / k];
  }
  // A tiny gray copy of the frame, to notice that nothing moved since the last card was counted.
  const tiny = document.createElement('canvas'); tiny.width = 12; tiny.height = 16;
  function glance(v, f) {
    const g = tiny.getContext('2d', { willReadFrequently: true }); g.drawImage(v, ...f, 0, 0, 12, 16);
    const d = g.getImageData(0, 0, 12, 16).data, out = []; for (let i = 0; i < d.length; i += 4) out.push((d[i] + d[i + 1] + d[i + 2]) / 3); return out;
  }
  const apart = (a, b) => a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length;
  const moved = (a, b) => apart(a, b) > 9;
  // Whether two glances show the same picture, however dim, blurry or slightly shifted: 1 is identical, 0 is unrelated.
  function alike(a, b) {
    let best = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) {
      let n = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
      for (let y = 1; y < 15; y++) for (let x = 2; x < 10; x++) { const p = a[y * 12 + x], q = b[(y + dy) * 12 + x + dx]; n++; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q; }
      const va = aa - sa * sa / n, vb = bb - sb * sb / n;
      if (va / n > 9 && vb / n > 9) best = Math.max(best, (ab - sa * sb / n) / Math.sqrt(va * vb)); // a bare table has almost no contrast
    }
    return best;
  }
  let seen = null; // how the counted card looked, so a blurry look at it isn't taken for an empty table
  async function loop(run) {
    const v = $('#scan-video');
    while (run === running) {
      try {
        const f = frame(v), now = glance(v, f);
        if (!(last && still && !moved(now, still))) {
          const r = await look(v, ...f);
          if (run !== running) return;
          const before = last;
          if (last && seen && !r.best && alike(now, seen) > .6) { await new Promise(x => setTimeout(x, 80)); continue; }
          onFrame(r);
          if (last && (last !== before || (r.sure && r.best.i === last))) seen = now;
          still = last && (last !== before || (r.sure && r.best.i === last)) ? now : null;
        }
      } catch (e) { if (run === running) { say(esc(e.message)); stop(); } return; }
      await new Promise(r => setTimeout(r, 80));
    }
  }
  // A card counts once two looks in a row agree on it. It must leave the frame before it can count again.
  function onFrame(r) {
    if (!r.best) { agree = { id: null, n: 0 }; if (++blank >= 2 && last) { last = null; say('Ready for the next card.'); } return; }
    if (!r.sure) {
      blank = 0;
      if (last && r.options.some(o => o.c.i === last)) return; // same card, blurrier look
      if (++agree.n >= 4 && agree.id === null) { agree.n = 0; say(choices(r)); }
      return;
    }
    blank = 0;
    agree = agree.id === r.best.i ? { id: r.best.i, n: agree.n + 1 } : { id: r.best.i, n: 1 };
    if (agree.n < 2 || last === r.best.i) return;
    last = r.best.i; agree = { id: null, n: 0 };
    add(r.best); beep(); if (navigator.vibrate) navigator.vibrate(60);
    showLast(r.best); say('Show the next card.');
  }
  // The card just counted, with its picture, so a wrong one is easy to spot and undo.
  function showLast(c) {
    const box = $('#scan-last'); box.hidden = !c; if (!c) { box.innerHTML = ''; return; }
    const n = tray.get(c.i) || 0;
    box.innerHTML = `<img src="${image(c, 'small')}" alt=""><div><button class="name" data-card="${c.i}">${esc(c.n)}</button><div class="soft small">${n ? `${fmt(n)} scanned` : 'Removed'}${state.owned.has(c.i) ? `, ${fmt(state.owned.get(c.i))} already in your collection` : ''}</div><div class="row"><button data-scan-again="${c.i}">+1 more</button>${n ? `<button data-scan-undo="${c.i}">Wrong card</button>` : ''}</div></div>`;
  }

  // ---------------------------------------------------------- photos

  async function photos(files) {
    const missed = []; let done = 0, ok = 0;
    for (const f of files) {
      say(`Reading photo ${++done} of ${files.length}…`);
      try {
        const pic = await createImageBitmap(f);
        let best = null;
        for (const turn of [0, 90, 270, 180]) {
          const r = await read(pic, 0, 0, pic.width, pic.height, turn);
          if (!best || (r.sure && !best.sure) || (r.detail && best.detail && r.sure === best.sure && r.detail.score > best.detail.score)) best = r;
          if (r.sure) break;
        }
        pic.close();
        if (best.sure) { add(best.best); ok++; } else missed.push({ f: f.name, r: best });
      } catch (e) { missed.push({ f: f.name, r: { options: [] }, e: e.message }); }
    }
    say(`<strong>${ok} of ${files.length} ${files.length === 1 ? 'photo' : 'photos'} recognized.</strong>` + missed.map(m => `<div class="scan-miss">${esc(m.f)}: ${m.r.options.length ? choices(m.r) : 'no card found. Try a sharper, straighter photo.'}</div>`).join(''));
  }

  // ---------------------------------------------------------- tray

  function drawTray() {
    const all = sum(tray), badge = $('#scan-badge'); badge.hidden = !all; badge.textContent = all > 99 ? '99+' : all;
    const list = [...tray].map(([id, n]) => ({ c: Engine.db.byId.get(id), n })).filter(x => x.c).reverse();
    $('#scan-tray').innerHTML = list.length ? `<h3>Scanned: ${fmt(list.reduce((a, x) => a + x.n, 0))} ${list.length === 1 && list[0].n === 1 ? 'card' : 'cards'}</h3><p class="unsaved"><strong>Not in your collection yet.</strong> Tap “Add to my collection” when you’re done scanning.</p>
      <div class="bad-list">${list.map(({ c, n }) => `<div class="table-row"><div><button class="name" data-card="${c.i}">${esc(c.n)}</button><div class="soft small">${esc(c.front)}</div></div><span class="mana">${mana(c.m)}</span><div class="stepper"><button data-scan-step="-1" data-id="${c.i}" aria-label="One fewer ${esc(c.n)}">−</button><output>${n}</output><button data-scan-step="1" data-id="${c.i}" aria-label="One more ${esc(c.n)}">+</button></div></div>`).join('')}</div>
      <div class="row"><button class="primary" id="scan-save">Add to my collection</button><button id="scan-clear">Discard scans</button></div>` : '';
  }

  $('#scan-start').hidden = !live;
  $('#scan-where').textContent = Backend.readsOn;
  $('#scan-start').addEventListener('click', () => { if (stream) { stop(); say(''); } else start(); });
  $('#scan-files').addEventListener('change', async e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) { stop(); await photos(f); } });
  $('#scan').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.scanAdd) { const c = Engine.db.byId.get(b.dataset.scanAdd); add(c); last = c.i; const m = b.closest('.scan-miss'); if (m) m.textContent = 'Added ' + c.n + '.'; else say(`<strong>Added ${esc(c.n)}</strong>.`); }
    if (b.id === 'scan-light') light(!lit);
    if (b.dataset.scanAgain || b.dataset.scanUndo) { const c = Engine.db.byId.get(b.dataset.scanAgain || b.dataset.scanUndo); add(c, b.dataset.scanAgain ? 1 : -1); showLast(c); }
    if (b.dataset.scanStep) add(Engine.db.byId.get(b.dataset.id), +b.dataset.scanStep);
    if (b.id === 'scan-clear' && confirm('Discard the scanned cards? Your saved collection is not affected.')) { tray.clear(); localStorage.removeItem('tray'); drawTray(); showLast(null); say(''); }
    if (b.id === 'scan-save') {
      const n = sum(tray), next = new Map(state.owned);
      for (const [id, q] of tray) next.set(id, (next.get(id) || 0) + q);
      state.owned = next;
      if (await saveCollection()) { tray.clear(); localStorage.removeItem('tray'); drawTray(); showLast(null); say(''); notice(`${fmt(n)} scanned ${n === 1 ? 'card' : 'cards'} added to your collection.`); }
      drawCollection();
    }
  });
  document.querySelectorAll('[role=tab]').forEach(b => b.addEventListener('click', () => { if (b.dataset.tab !== 'scanner' && stream) { stop(); say(''); } }));
  document.addEventListener('visibilitychange', () => { if (document.hidden && stream) { stop(); say('The camera was stopped while you were away.'); } });

  window.Scan = { drawTray, onFrame, read, look, frame, tray };
})();
