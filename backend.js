// Where the app keeps its data: this phone version needs no PC.
// Your collection and decks stay in this browser's storage on the phone. Card data comes with the app,
// and cards are read by Tesseract.js, a text reader that runs inside the browser.
'use strict';
const Backend = (() => {
  const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  const key = name => 'cdb:' + name;
  let reader = null;

  const sayScan = t => { const s = document.getElementById('scan-say'); if (s) s.textContent = t; };
  function loadScript(src) {
    return new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src; s.crossOrigin = 'anonymous'; s.onload = ok; s.onerror = () => fail(new Error('The card reader could not be downloaded. Connect to the internet once, then try again.')); document.head.append(s); });
  }
  function getReader() {
    if (!reader) reader = (async () => {
      sayScan('Getting the card reader ready. The first time this downloads about 10 MB.');
      if (!window.Tesseract) await loadScript(TESSERACT);
      const w = await Tesseract.createWorker('eng', 1, {});
      await w.setParameters({ tessedit_pageseg_mode: '6' }); // one block of text: read best on card pictures in tests
      return w;
    })().catch(e => { reader = null; throw e; });
    return reader;
  }

  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  return {
    kind: 'phone',
    ocrSize: 1100,

    async status() {
      try { return Object.assign({ cards: true }, await (await fetch('cards-info.json')).json()); }
      catch (e) { return { cards: true }; }
    },
    async cards() {
      const r = await fetch('cards.gz');
      if (!r.ok) throw new Error('cards');
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return JSON.parse(new TextDecoder().decode(bytes)); // the host already unpacked it
      if (!window.DecompressionStream) throw new Error('This browser is too old to unpack the card data.');
      return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
    },

    async load(name) {
      const t = localStorage.getItem(key(name));
      return { data: t ? JSON.parse(t) : null, rev: '0' };
    },
    async save(name, data) {
      try { localStorage.setItem(key(name), JSON.stringify(data)); return { ok: true, rev: '0' }; }
      catch (e) { return { ok: false }; }
    },
    saveFailed: 'Could not save on this phone. It may be out of storage space.',
    loadFailed: 'Could not load the card data. Connect to the internet once, then reload this page.',

    canUpdate: false,

    async ocr(canvas) {
      const w = await getReader();
      const { data } = await w.recognize(canvas);
      const W = canvas.width, H = canvas.height;
      return (data.lines || []).map(l => ({ t: l.text.trim(), x: l.bbox.x0 / W, y: l.bbox.y0 / H, h: (l.bbox.y1 - l.bbox.y0) / H }))
        .filter(l => l.t).sort((a, b) => a.y - b.y);
    },
    readsOn: 'this phone',

    extraSettings() {
      const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      return `<h2>Your data</h2><p>Your collection and saved decks are kept on this phone only. Download a backup now and then: deleting the app or clearing the browser's data deletes them.</p>` +
        (installed ? '' : `<h2>Put it on your home screen</h2><p>${ios ? 'In Safari, tap the Share button, then “Add to Home Screen”.' : 'In Chrome, open the ⋮ menu, then tap “Install app” or “Add to Home screen”.'} It then opens like an app and works without internet, except for card pictures.</p>`);
    },
  };
})();
