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

  // Asks the browser not to delete this app's data to free up space. It may say no.
  const keep = async () => { try { return !!(navigator.storage && navigator.storage.persist) && ((await navigator.storage.persisted()) || await navigator.storage.persist()); } catch (e) { return false; } };
  const read = k => { try { return JSON.parse(localStorage.getItem(key(k))); } catch (e) { return null; } };
  const OLD = 'collection-old', KEEP = 2;

  return {
    kind: 'phone',

    // How safe the saved cards are in this browser.
    async safety() {
      let works = true;
      try { localStorage.setItem(key('try'), '1'); works = localStorage.getItem(key('try')) === '1'; localStorage.removeItem(key('try')); } catch (e) { works = false; }
      const ua = navigator.userAgent;
      return {
        works, kept: await keep(),
        installed: matchMedia('(display-mode: standalone)').matches || !!navigator.standalone,
        ios: /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1),
        android: /Android/.test(ua),
        inApp: /FBAN|FBAV|Instagram|Discord|Snapchat|Line\/|; wv\)/i.test(ua), // opened inside another app, which has its own separate storage
      };
    },
    // Earlier collections, newest first: [{ date, cards }]. One is kept each time the whole collection is replaced.
    old: () => read(OLD) || [],
    keepOld(cards) {
      let list = [{ date: new Date().toISOString(), cards }].concat(read(OLD) || []).slice(0, KEEP);
      for (; list.length; list = list.slice(0, -1)) { try { localStorage.setItem(key(OLD), JSON.stringify(list)); return true; } catch (e) { /* no room: keep fewer */ } }
      return false;
    },
    // Another open copy of the app saved something.
    onChange(f) { addEventListener('storage', e => { if (e.newValue && (e.key === key('rev:collection') || e.key === key('rev:decks'))) f(); }); },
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
      return { data: t ? JSON.parse(t) : null, rev: localStorage.getItem(key('rev:' + name)) || '0' };
    },
    // Refuses to overwrite what another open copy of the app saved since this one loaded.
    async save(name, data, rev) {
      try {
        const now = localStorage.getItem(key('rev:' + name));
        if (now && now !== rev && localStorage.getItem(key(name))) return { conflict: true };
        const text = JSON.stringify(data), next = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        try { localStorage.setItem(key(name), text); }
        catch (e) { localStorage.removeItem(key(OLD)); localStorage.setItem(key(name), text); } // full: give up the earlier copies first
        if (localStorage.getItem(key(name)) !== text) return { ok: false };
        localStorage.setItem(key('rev:' + name), next);
        return { ok: true, rev: next };
      } catch (e) { return { ok: false }; }
    },
    saveFailed: 'Your last change was NOT saved. This phone may be out of space, or this may be a private window. Tap “Back up” on the Collection tab before you close the app.',
    loadFailed: 'Could not load the card data. Connect to the internet once, then reload this page.',

    canUpdate: false,

    async ocr(canvas) {
      const w = await getReader();
      const { data } = await w.recognize(canvas.toDataURL('image/jpeg', .95)); // quicker than handing over the canvas itself
      const W = canvas.width, H = canvas.height;
      return (data.lines || []).map(l => ({ t: l.text.trim(), x: l.bbox.x0 / W, y: l.bbox.y0 / H, h: (l.bbox.y1 - l.bbox.y0) / H }))
        .filter(l => l.t).sort((a, b) => a.y - b.y);
    },
    readsOn: 'this phone',

    extraSettings() {
      const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      return (installed ? '' : `<h2>Put it on your home screen</h2><p>${ios ? 'In Safari, tap the Share button, then “Add to Home Screen”.' : 'In Chrome, open the ⋮ menu, then tap “Install app” or “Add to Home screen”.'} It then opens like an app and works without internet, except for card pictures.</p>`);
    },
  };
})();
