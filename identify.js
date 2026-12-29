// Works out which card a photo shows from the text read off it. Pure logic, no page access.
'use strict';
const Identify = (() => {
  let db = null, names = [], grams = new Map(), words = new Map(), bodies = [], kinds = [], totals = [];

  const letters = s => Engine.norm(s).replace(/[^a-z0-9]+/g, '');
  const tokens = s => (Engine.norm(s).match(/[a-z]{3,}/g) || []);
  const trigrams = s => { const p = '  ' + s, out = new Set(); for (let i = 0; i + 3 <= p.length; i++) out.add(p.slice(i, i + 3)); return out; };

  const rare = w => Math.log(40000 / words.get(w).length); // uncommon words say more about which card it is

  function prepare() {
    if (db === Engine.db) return;
    db = Engine.db; names = []; grams = new Map(); words = new Map(); bodies = []; kinds = [];
    const seen = new Set();
    for (const c of db.cards) {
      const faces = c.n.split(' // '), types = c.t.split(' // '), texts = c.o.split('\n//\n');
      const add = (name, type, text) => {
        const key = letters(name);
        if (key.length < 2 || seen.has(key + c.i)) return;
        seen.add(key + c.i);
        const id = names.length;
        names.push({ c, key });
        for (const g of trigrams(key)) { const l = grams.get(g); if (l) l.push(id); else grams.set(g, [id]); }
        const body = new Set(tokens(type + ' ' + text.split(name).join(' ')));
        bodies.push(body); kinds.push(tokens(type));
        for (const w of body) { const l = words.get(w); if (l) l.push(id); else words.set(w, [id]); }
      };
      // A second half counts as a title only where it is printed as one, so not for adventures and the like.
      faces.forEach((f, i) => (i === 0 || /^(transform|modal_dfc|split|flip|meld)$/.test(c.ly)) && add(f, types[i] || c.t, texts[i] !== undefined ? texts[i] : c.o));
      if (c.fn) add(c.fn, c.t, c.o);
    }
    totals = bodies.map(b => { let n = 0; for (const w of b) n += rare(w); return n; });
  }

  function edits(a, b) {
    let p = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const q = [i];
      for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      p = q;
    }
    return p;
  }
  // Best match of a name against the start of a line, so a misread mana cost after the name does no harm.
  // The further the line runs past the name, the weaker the match: "Elf" is not a match for "Elf creature tokens".
  function nameMatch(key, line) {
    const row = edits(key, line.slice(0, key.length + 4));
    let best = 0;
    row.forEach((d, len) => { best = Math.max(best, 1 - d / key.length - Math.max(0, line.length - len - 1) * (.3 / key.length + .02)); });
    return best;
  }

  // lines: [{ t: text, y: distance from the top, h: height }], both as fractions of the picture.
  function identify(lines) {
    prepare();
    const found = new Map(), read = new Set(lines.flatMap(l => tokens(l.t)));
    const usable = lines.map(l => ({ ...l, key: letters(l.t) })).filter(l => l.key.length >= 3 && l.key.length <= 45 && !/^\s*[-–—"“]/.test(l.t)); // not flavor text or its signature
    if (!usable.length) return { best: null, sure: false, options: [] };
    const top = usable[0].y;
    for (const l of usable) {
      const hits = new Map();
      for (const g of trigrams(l.key)) for (const id of grams.get(g) || []) hits.set(id, (hits.get(id) || 0) + 1);
      const near = [...hits].map(([id, n]) => [id, 2 * n / (names[id].key.length + l.key.length)]).sort((a, b) => b[1] - a[1]).slice(0, 25);
      for (const [id] of near) {
        const name = nameMatch(names[id].key, l.key);
        if (name < .6) continue;
        const v = name - Math.min(.3, (l.y - top) * .6); // the name is the first line on a card
        const o = found.get(id);
        if (!o || o.v < v) found.set(id, { v, name });
      }
    }
    // Stylised names often cannot be read, so also look for cards whose rules text matches.
    const weigh = new Map();
    for (const w of read) { const l = words.get(w); if (l && l.length < 6000) for (const id of l) weigh.set(id, (weigh.get(id) || 0) + rare(w)); }
    for (const [id] of [...weigh].map(([id, n]) => [id, n * n / totals[id]]).sort((a, b) => b[1] - a[1]).slice(0, 12)) if (!found.has(id)) found.set(id, { v: 0, name: 0 });

    const ranked = [...found].map(([id, f]) => {
      const b = bodies[id]; let hit = 0, all = 0, extra = 0;
      for (const w of b) { const k = rare(w); all += k; if (read.has(w)) hit += k; }
      for (const w of read) if (!b.has(w)) extra++;
      const body = all ? hit / all : 0, precise = read.size ? 1 - extra / read.size : 0;
      return { c: names[id].c, name: f.name, body, size: b.size, kind: kinds[id].some(w => read.has(w)), score: Math.max(.55 * f.v + .35 * body + .1 * precise, b.size >= 10 ? .55 * body + .2 * precise : 0) };
    }).sort((a, b) => b.score - a.score);
    const options = [];
    for (const r of ranked) if (!options.some(o => o.c === r.c)) { options.push(r); if (options.length === 4) break; }
    const a = options[0], gap = a ? a.score - (options[1] ? options[1].score : 0) : 0;
    const sure = !!a && (a.name >= .85 && a.body >= .6 && gap >= .15) || !!a && a.kind && ((a.name >= .8 && a.body >= .35 && gap >= .06) || (a.name >= .95 && a.body >= .2 && gap >= .04) || (a.body >= .8 && a.size >= 10 && gap >= .1));
    return { best: a && a.score >= .4 ? a.c : null, sure, options: options.filter(o => o.score >= .35), detail: a };
  }

  // A fast look at only the name strip. Sure when one name fits closely and no other comes near it.
  function byName(lines) {
    prepare();
    const found = new Map();
    // The card's edge and mana cost are often read as stray letters around the name, so try without them too.
    const tries = new Set();
    for (const l of lines) {
      const w = l.t.trim().split(/\s+/), n = x => letters(x).length; let a = 0, b = w.length;
      while (a < b && n(w[a]) <= 2) a++;
      while (b > a && (n(w[b - 1]) <= 3 || !/^[\p{L}’',.!?-]+$/u.test(w[b - 1]))) b--;
      tries.add(letters(l.t)).add(letters(w.slice(a).join(' '))).add(letters(w.slice(a, b).join(' ')));
    }
    for (const line of tries) {
      if (line.length < 5 || line.length > 45) continue;
      const hits = new Map();
      for (const g of trigrams(line)) for (const id of grams.get(g) || []) hits.set(id, (hits.get(id) || 0) + 1);
      for (const [id] of [...hits].map(([id, n]) => [id, 2 * n / (names[id].key.length + line.length)]).sort((a, b) => b[1] - a[1]).slice(0, 25)) {
        const c = names[id].c, o = found.get(c), key = names[id].key; if (c.n.includes('___')) continue; // joke cards with a blank in the name
        // A name that is only the second half of another card loses to the card really called that.
        const v = nameMatch(key, line) - (c.l === 0 ? .1 : 0) - (key === letters(c.n.split(' // ')[0]) || (c.fn && key === letters(c.fn)) ? 0 : .1);
        if (!o || o.v < v) found.set(c, { v, len: names[id].key.length });
      }
    }
    const top = [...found].map(([c, f]) => ({ c, ...f })).sort((a, b) => b.v - a.v), a = top[0];
    const sure = !!a && a.len >= 6 && a.v >= .88 && a.v - (top[1] ? top[1].v : 0) >= .08;
    return { best: sure ? a.c : null, sure, options: [], detail: a, blank: ![...tries].some(t => t.length >= 5) };
  }

  return { identify, byName, prepare };
})();
