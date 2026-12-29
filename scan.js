// Scanning screen: reads cards from the camera or from photos and collects them in a tray before they are saved.
'use strict';
(() => {
  const live = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia); // browsers allow this only on the PC itself or over https
  const tray = new Map(JSON.parse(localStorage.getItem('tray') || '[]'));
  let stream = null, running = 0, last = null, blank = 0, agree = { id: null, n: 0 }, sound = null;

  const canvas = document.createElement('canvas');
  async function read(source, sx, sy, sw, sh, turn = 0) {
    const k = Math.min(Backend.ocrSize / Math.max(sw, sh), 2), w = Math.round(sw * k), h = Math.round(sh * k), flip = turn % 180 !== 0;
    canvas.width = flip ? h : w; canvas.height = flip ? w : h;
    const g = canvas.getContext('2d');
    g.translate(canvas.width / 2, canvas.height / 2); g.rotate(turn * Math.PI / 180);
    g.drawImage(source, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
    return Identify.identify(await Backend.ocr(canvas));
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
    stop(); say('Starting the camera…');
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 }, facingMode: 'environment' }, audio: false }); }
    catch (e) { say(e.name === 'NotAllowedError' ? 'Camera access was blocked. Allow it in the browser’s address bar, then try again.' : 'No camera could be opened. Close other apps that use it, then try again.'); return; }
    const v = $('#scan-video'); v.srcObject = stream; await v.play();
    $('#scan-live').hidden = false; $('#scan-start').textContent = 'Stop camera';
    last = null; blank = 0; agree = { id: null, n: 0 };
    say('Hold a card in the frame, name at the top.');
    loop(++running);
  }
  function stop() {
    running++;
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null; $('#scan-live').hidden = true; $('#scan-start').textContent = 'Scan with camera';
  }
  // The frame drawn on screen is this part of the picture.
  function frame(v) {
    const h = v.videoHeight * .92, w = Math.min(h * 63 / 88, v.videoWidth * .92);
    return [(v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h];
  }
  async function loop(run) {
    const v = $('#scan-video');
    while (run === running) {
      try {
        const r = await read(v, ...frame(v));
        if (run !== running) return;
        onFrame(r);
      } catch (e) { if (run === running) { say(esc(e.message)); stop(); } return; }
      await new Promise(r => setTimeout(r, 200));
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
    add(r.best); beep();
    say(`<strong>Added ${esc(r.best.n)}</strong>. Show the next card.`);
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
    if (b.dataset.scanStep) add(Engine.db.byId.get(b.dataset.id), +b.dataset.scanStep);
    if (b.id === 'scan-clear' && confirm('Discard the scanned cards? Your saved collection is not affected.')) { tray.clear(); localStorage.removeItem('tray'); drawTray(); say(''); }
    if (b.id === 'scan-save') {
      const n = sum(tray), next = new Map(state.owned);
      for (const [id, q] of tray) next.set(id, (next.get(id) || 0) + q);
      state.owned = next;
      if (await saveCollection()) { tray.clear(); localStorage.removeItem('tray'); drawTray(); say(''); notice(`${fmt(n)} scanned ${n === 1 ? 'card' : 'cards'} added to your collection.`); }
      drawCollection();
    }
  });
  document.querySelectorAll('[role=tab]').forEach(b => b.addEventListener('click', () => { if (b.dataset.tab !== 'collection' && stream) { stop(); say(''); } }));
  document.addEventListener('visibilitychange', () => { if (document.hidden && stream) { stop(); say('The camera was stopped while you were away.'); } });

  window.Scan = { drawTray, onFrame, read, tray };
})();
