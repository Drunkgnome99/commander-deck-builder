// Page code: loads data, draws the three sections and saves changes through Backend (backend.js).
'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => n.toLocaleString();
const image = (c, size = 'normal') => `https://cards.scryfall.io/${size}/front/${c.im[0]}/${c.im[1]}/${c.im}.jpg`;
const mana = m => (m.match(/\{[^}]+\}/g) || []).map(x => { const t = x.slice(1, -1), k = t.match(/[WUBRG]/); return `<span class="pip ${k ? k[0] : ''}">${esc(t)}</span>`; }).join('');

const state = {
  owned: new Map(), decks: [], rev: { collection: '0', decks: '0' },
  cmd: null, partner: null, exclude: new Set(), include: new Set(), themesOff: new Set(), deck: null, saved: null,
  pending: null, colShown: 100, status: {},
};

function notice(msg, bad) { const n = $('#notice'); n.textContent = msg || ''; n.hidden = !msg; n.classList.toggle('bad', !!bad); if (msg) n.scrollIntoView({ block: 'nearest' }); }

// ------------------------------------------------------------ saving

async function loadStore(name) {
  const r = await Backend.load(name);
  state.rev[name] = r.rev;
  return r.data;
}
async function saveStore(name, data) {
  let r;
  try { r = await Backend.save(name, data, state.rev[name]); }
  catch (e) { notice(Backend.saveFailed, true); return false; }
  if (r.conflict) { await loadAll(); notice('Another device changed this first, so the latest version was loaded. Please make your change again.', true); return false; }
  if (!r.ok) { notice(Backend.saveFailed, true); return false; }
  state.rev[name] = r.rev;
  return true;
}
async function loadAll() {
  const col = await loadStore('collection'), decks = await loadStore('decks');
  state.owned = new Map((col && col.cards || []).map(([id, q]) => [id, q]));
  state.decks = decks && decks.decks || [];
  drawCollection(); drawDecks(); Scan.drawTray();
}
let saving = Promise.resolve();
const saveCollection = () => (saving = saving.then(() => saveStore('collection', { version: 1, cards: [...state.owned].map(([id, q]) => [id, q, (Engine.db.byId.get(id) || { n: '' }).n]) })));

// ------------------------------------------------------------ tabs

function show(tab) {
  for (const b of document.querySelectorAll('[role=tab]')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  for (const s of document.querySelectorAll('[role=tabpanel]')) s.hidden = s.id !== tab;
  if (tab === 'collection') drawCollection();
  if (tab === 'decks') drawDecks();
  if (tab === 'build' && !state.cmd) drawBuildEmpty();
}
document.querySelectorAll('[role=tab]').forEach(b => b.addEventListener('click', () => { notice(''); show(b.dataset.tab); window.scrollTo(0, 0); }));

// ------------------------------------------------------------ collection

const sum = m => [...m.values()].reduce((a, b) => a + b, 0);

function drawCollection() {
  if (!Engine.db) return;
  $('#col-count').textContent = state.owned.size ? `Your cards: ${fmt(sum(state.owned))} (${fmt(state.owned.size)} different)` : 'Your cards';
  const q = Engine.norm($('#col-search').value);
  const list = [...state.owned].map(([id, n]) => ({ c: Engine.db.byId.get(id), id, n })).filter(x => x.c && (!q || Engine.norm(x.c.n).includes(q) || x.c.t.toLowerCase().includes(q))).sort((a, b) => a.c.n.localeCompare(b.c.n));
  $('#col-list').innerHTML = !state.owned.size ? '<p class="soft">No cards yet. Load an export above to get started.</p>' : !list.length ? '<p class="soft">No cards match that search.</p>' :
    list.slice(0, state.colShown).map(({ c, n }) => `<div class="table-row"><div><button class="name" data-card="${c.i}">${esc(c.n)}</button><div class="soft small">${esc(c.front)}${c.l === 2 ? ', banned in Commander' : c.l === 0 ? ', not legal in Commander' : ''}</div></div><span class="mana">${mana(c.m)}</span>
      <div class="stepper"><button data-step="-1" data-id="${c.i}" aria-label="One fewer ${esc(c.n)}">−</button><output>${n}</output><button data-step="1" data-id="${c.i}" aria-label="One more ${esc(c.n)}">+</button></div></div>`).join('') +
    (list.length > state.colShown ? `<div class="row"><button id="col-more">Show more (${fmt(list.length - state.colShown)} left)</button></div>` : '');
  drawSettings();
}
$('#col-search').addEventListener('input', () => { state.colShown = 100; drawCollection(); });
$('#col-list').addEventListener('click', e => {
  if (e.target.id === 'col-more') { state.colShown += 200; drawCollection(); return; }
  const b = e.target.closest('[data-step]'); if (!b) return;
  const n = (state.owned.get(b.dataset.id) || 0) + +b.dataset.step;
  if (n > 0) state.owned.set(b.dataset.id, n); else state.owned.delete(b.dataset.id);
  drawCollection(); saveCollection();
});

function drawSettings() {
  const s = state.status;
  const dated = s.updated ? ', last updated ' + new Date(s.updated).toLocaleDateString() : '';
  $('#settings').innerHTML = (Backend.canUpdate ? `<h2>Card data</h2><p>Card text, banned cards and community labels come from Scryfall${dated}. Update after a new set or a banned-list change. It downloads about 32 MB.</p>
    <div class="row"><button id="update">Update card data</button><span id="update-msg" class="soft"></span></div>` : `<h2>Card data</h2><p>Card text, banned cards and community labels come from Scryfall${dated}. New card data arrives with updates to this app.</p>`) +
    `<h2>Back up your collection</h2><p>Saves your cards as a CSV file that the “Load a list” panel above can read back, here or on another device.</p><div class="row"><button id="backup">Download my collection</button></div>` +
    (Backend.kind !== 'pc' ? (Backend.extraSettings ? Backend.extraSettings() : '') : `
    ${s.phone && s.phone.length ? `<h2>Use it on your phone</h2><p>Connect your phone to the same home Wi-Fi and open this address once. Keep the last part private: it is the key to this app.</p>${s.phone.map(u => `<p><strong>${esc(u)}</strong></p>`).join('')}` : '<h2>Use it on your phone</h2><p>Phone access is off because this PC has no home-network address. It may be connected straight to the internet instead of through a router.</p>'}`);
  if ($('#update')) $('#update').onclick = updateCards;
  $('#backup').onclick = backup;
}
function backup() {
  const csvCell = v => /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  const rows = [...state.owned].map(([id, q]) => [Engine.db.byId.get(id), q]).filter(x => x[0]).sort((a, b) => a[0].n.localeCompare(b[0].n));
  const text = 'Quantity,Name\n' + rows.map(([c, q]) => q + ',' + csvCell(c.n)).join('\n') + '\n';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  a.download = 'my-collection-' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function updateCards() {
  $('#update').disabled = true;
  await Backend.update();
  for (;;) {
    await new Promise(r => setTimeout(r, 1000));
    const s = state.status = await Backend.status();
    if ($('#update-msg')) $('#update-msg').textContent = s.message;
    if (s.state !== 'working') { if (s.state === 'done') { await loadCards(); drawCollection(); if (state.cmd) pickCommander(Engine.db.byId.get(state.cmd.i)); } notice(s.message, s.state === 'failed'); break; }
  }
  if ($('#update')) $('#update').disabled = false;
}

function preview(text, label) {
  const r = state.pending = Engine.importText(text);
  const p = $('#preview');
  if (!r.total && !r.unknown.length) { p.innerHTML = `<p class="status short">No cards found in ${esc(label)}. The file needs a column called “Name” or “Card Name”, or one card per line.</p>`; return; }
  p.innerHTML = `<div class="status ${r.total ? 'ok' : 'short'}"><strong>${fmt(r.total)} cards recognized in ${esc(label)}</strong> (${fmt(r.cards.size)} different).${r.tokens ? ` ${fmt(r.tokens)} tokens were skipped.` : ''}</div>
    ${r.unknown.length ? `<h3>${r.unknown.length === 1 ? "1 name" : fmt(r.unknown.length) + " names"} not recognized</h3><div class="bad-list">${r.unknown.map((u, i) => `<div class="table-row"><span>${u.qty}x ${esc(u.name)}</span><span></span>${u.suggestion ? `<label class="check"><input type="checkbox" data-fix="${i}" checked> Use ${esc(u.suggestion.n)}</label>` : '<span class="soft small">No close match</span>'}</div>`).join('')}</div>` : ''}
    <div class="row">${state.owned.size ? '<button class="primary" data-import="replace">Replace my collection</button><button data-import="add">Add to my collection</button>' : '<button class="primary" data-import="replace">Save as my collection</button>'}<button data-import="cancel">Cancel</button></div>
    ${state.owned.size ? '<p class="soft small">Replace if this file is your whole collection. Add if it only has new cards.</p>' : ''}`;
  p.scrollIntoView({ block: 'nearest' });
}
$('#preview').addEventListener('click', async e => {
  const b = e.target.closest('[data-import]'); if (!b) return;
  if (b.dataset.import !== 'cancel') {
    const r = state.pending, base = b.dataset.import === 'add' ? new Map(state.owned) : new Map();
    for (const [id, q] of r.cards) base.set(id, (base.get(id) || 0) + q);
    document.querySelectorAll('[data-fix]:checked').forEach(x => { const u = r.unknown[+x.dataset.fix]; base.set(u.suggestion.i, (base.get(u.suggestion.i) || 0) + u.qty); });
    state.owned = base;
    if (await saveCollection()) notice(`Collection saved: ${fmt(sum(base))} cards. Pick a commander on the Build tab.`);
    drawCollection();
  }
  state.pending = null; $('#preview').innerHTML = ''; $('#file').value = '';
});
$('#file').addEventListener('change', async e => { const f = e.target.files[0]; if (f) { notice(''); preview(Engine.decode(await f.arrayBuffer()), f.name); } });
$('#paste-open').addEventListener('click', () => { $('#paste').hidden = false; $('#paste-text').focus(); });
$('#paste-go').addEventListener('click', () => preview($('#paste-text').value, 'your list'));
$('#sample').addEventListener('click', async () => preview(await (await fetch('sample-collection.csv')).text(), 'the sample collection'));

// ------------------------------------------------------------ choosing a commander

const combo = { items: [], at: -1 };
function commanderChoices(q) {
  const n = Engine.norm(q), out = [];
  if (!combo.all || combo.db !== Engine.db) { combo.db = Engine.db; combo.all = Engine.db.cards.filter(Engine.canCommand); }
  for (const c of combo.all) {
    const own = state.owned.has(c.i), name = Engine.norm(c.n);
    if (n ? !name.includes(n) : !own) continue;
    out.push({ c, own, s: (own ? 0 : 10) + (name.startsWith(n) ? 0 : 1) });
  }
  return out.sort((a, b) => a.s - b.s || (n ? (a.c.r || 1e6) - (b.c.r || 1e6) : a.c.n.localeCompare(b.c.n))).slice(0, n ? 40 : 300);
}
function drawCombo() {
  const inp = $('#cmd'), ul = $('#cmd-list');
  combo.items = commanderChoices(inp.dataset.picked === inp.value ? '' : inp.value);
  combo.at = -1;
  ul.innerHTML = combo.items.map((x, i) => `<li role="option" id="opt-${i}" data-i="${i}"><span>${esc(x.c.n)}</span><span class="soft small">${x.own ? 'Owned' : 'Not owned'}</span><span class="mana">${mana([...x.c.ci].map(z => `{${z}}`).join('') || '{C}')}</span></li>`).join('') || `<li class="soft">${inp.value ? 'No commander by that name' : 'No commanders in your collection yet. Type any name.'}</li>`;
  ul.hidden = false; inp.setAttribute('aria-expanded', 'true');
}
const closeCombo = () => { $('#cmd-list').hidden = true; $('#cmd').setAttribute('aria-expanded', 'false'); $('#cmd').removeAttribute('aria-activedescendant'); };
$('#cmd').addEventListener('input', drawCombo);
$('#cmd').addEventListener('focus', e => { e.target.select(); drawCombo(); });
$('#cmd').addEventListener('blur', () => setTimeout(closeCombo, 150));
$('#cmd').addEventListener('keydown', e => {
  if (e.key === 'Escape') return closeCombo();
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); if ($('#cmd-list').hidden) drawCombo();
    combo.at = Math.max(0, Math.min(combo.items.length - 1, combo.at + (e.key === 'ArrowDown' ? 1 : -1)));
    document.querySelectorAll('#cmd-list li').forEach((l, i) => { l.setAttribute('aria-selected', i === combo.at); if (i === combo.at) l.scrollIntoView({ block: 'nearest' }); });
    e.target.setAttribute('aria-activedescendant', 'opt-' + combo.at);
  }
  if (e.key === 'Enter' && combo.items.length) { e.preventDefault(); pickCommander(combo.items[Math.max(0, combo.at)].c); closeCombo(); }
});
$('#cmd-list').addEventListener('mousedown', e => { const l = e.target.closest('[data-i]'); if (l) { e.preventDefault(); pickCommander(combo.items[+l.dataset.i].c); closeCombo(); $('#cmd').blur(); } });

function pickCommander(c, partner = null) {
  Object.assign(state, { cmd: c, partner, exclude: new Set(), include: new Set(), themesOff: new Set(), saved: null });
  $('#cmd').value = $('#cmd').dataset.picked = c.n;
  notice(''); rebuild();
}
$('#free-basics').addEventListener('change', e => { localStorage.setItem('freeBasics', e.target.checked ? '1' : ''); if (state.cmd && !state.saved) rebuild(); });

function rebuild() {
  state.saved = null;
  state.deck = Engine.build({ commanders: [state.cmd, state.partner].filter(Boolean), owned: state.owned, freeBasics: $('#free-basics').checked, exclude: state.exclude, include: state.include, themesOff: state.themesOff });
  drawCommander(); drawDeck();
}

function drawBuildEmpty() {
  $('#deck').innerHTML = '';
  $('#commander').innerHTML = state.owned.size ? '<p class="soft">Pick a commander to read its abilities and build a deck from your cards.</p>' :
    '<div class="panel"><h2>Start with your collection</h2><p>Load the cards you own, then come back here and pick a commander.</p><div class="row"><button class="primary" id="go-col">Load cards</button></div></div>';
  if ($('#go-col')) $('#go-col').onclick = () => show('collection');
}

function drawCommander() {
  const { cmd, partner, deck } = state;
  const partners = Engine.possiblePartners(cmd).sort((a, b) => state.owned.has(b.i) - state.owned.has(a.i) || a.n.localeCompare(b.n));
  const themes = deck.themes.filter(t => t.hits || t.strength >= 2).slice(0, 8);
  $('#commander').innerHTML = `<div class="panel commander"><div class="pics">${[cmd, partner].filter(Boolean).map(c => `<img src="${image(c)}" alt="${esc(c.n)}">`).join('')}</div><div>
    <h2>${esc([cmd, partner].filter(Boolean).map(c => c.n).join(' and '))}</h2>
    ${[cmd, partner].filter(Boolean).map(c => `<p class="soft small">${esc(c.t)}${state.owned.has(c.i) ? '' : ' (not in your collection)'}</p><div class="rules">${esc(c.o)}</div>`).join('')}
    ${partners.length ? `<div class="field"><label for="partner">Second commander</label><select id="partner"><option value="">None</option>${partners.map(p => `<option value="${p.i}" ${partner && partner.i === p.i ? 'selected' : ''}>${esc(p.n)}${state.owned.has(p.i) ? '' : ' (not owned)'}</option>`).join('')}</select></div>` : ''}
    <h3>What this commander wants</h3>
    <p class="soft small">Read from its rules text and weighed by what you own. Untick a plan to build without it.</p>
    ${themes.length ? `<ul class="themes">${themes.map((t, i) => `<li class="${t.w ? '' : 'off'}"><input type="checkbox" id="th-${i}" data-theme="${esc(t.id)}" ${state.themesOff.has(t.id) ? '' : 'checked'}><label for="th-${i}">${esc(t.label)}${t.snippet ? `<br><q class="soft small">${esc(t.snippet)}</q>` : t.via ? `<br><span class="soft small" style="font-weight:400">Supports ${esc(t.via[0].toLowerCase() + t.via.slice(1))}</span>` : ''}</label><span class="soft small">${t.hits} of your cards${t.w || state.themesOff.has(t.id) ? '' : ', not used'}</span></li>`).join('')}</ul>` : '<p>No specific plan found, so general good cards are used.</p>'}
  </div></div>`;
  if ($('#partner')) $('#partner').onchange = e => { state.partner = Engine.db.byId.get(e.target.value) || null; state.themesOff.clear(); rebuild(); };
}
$('#commander').addEventListener('change', e => {
  const id = e.target.dataset.theme; if (!id) return;
  e.target.checked ? state.themesOff.delete(id) : state.themesOff.add(id);
  const at = e.target.id; rebuild(); if (document.getElementById(at)) document.getElementById(at).focus();
});

// ------------------------------------------------------------ showing a deck

const ORDER = ['Synergy', 'Ramp', 'Card draw', 'Removal', 'Board wipes', 'Protection', 'Win conditions', 'Other', 'Lands'];
const cardRow = (qty, c, why, act) => `<div class="card"><span class="qty">${qty}</span><div><button class="name" data-card="${c.i}">${esc(c.n)}</button><span class="why">${esc(why)}</span></div><span class="mana">${mana(c.m)}</span>${act || ''}</div>`;

function drawDeck() {
  const d = state.deck, s = d.stats, live = !state.saved, el = $('#deck');
  const legal = d.check.legal, other = d.check.problems.filter(p => !/^Has \d+ cards/.test(p) && !(d.missing.length && /^Uses 1 /.test(p) && d.commanders.some(c => p.includes(c.n))));
  const jobs = Object.entries(Engine.ROLES), max = Math.max(1, ...s.curve);
  el.innerHTML = `
    <div class="status ${legal ? 'ok' : 'short'}"><strong class="${legal ? 'ok' : 'short'}">${legal ? 'Legal 100-card deck, all from your collection' : d.check.total === 100 ? (other.length ? 'This deck is not legal' : 'Complete, except that you don’t own the commander') : `Incomplete: ${d.check.total} of 100 cards`}</strong>
      ${legal && $('#free-basics').checked && live ? '<br>Basic lands are assumed, not checked against your collection.' : ''}
      ${!legal ? `<ul>${d.missing.concat(other).map(m => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}</div>
    ${d.notes.length ? `<div class="notice" style="width:100%;margin:0 0 1.1rem"><strong>Weak spots</strong><ul style="margin:.3rem 0 0;padding-left:1.2rem">${d.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}
    <div class="row">${live ? '<button class="primary" data-act="save">Save deck</button>' : ''}<button data-act="copy">Copy list</button><button data-act="txt">Download text</button><button data-act="csv">Download CSV with reasons</button></div>
    <div class="panel facts"><div><h3>What's in it</h3><table>
      <tr><td>Cards that fit the plan</td><td>${s.synergy}</td></tr>
      ${jobs.map(([k, r]) => `<tr><td>${r.label} <span class="soft small">(about ${r.target} is normal)</span></td><td>${s.have[k]}</td></tr>`).join('')}
      <tr><td>Creatures</td><td>${s.creatures}</td></tr><tr><td>Lands</td><td>${s.lands}</td></tr>
      <tr><td>Game Changers <span class="soft small">(cards on the official power list)</span></td><td>${d.changers.length}</td></tr></table>
      <p class="soft small">One card can do several jobs.${d.changers.length ? ' Game Changers: ' + esc(d.changers.join(', ')) + '.' : ''}</p></div>
      <div><h3>Mana costs</h3><div class="curve" role="img" aria-label="Nonland cards by mana value: ${s.curve.slice(1).map((n, i) => `${i ? i + 1 : '0 to 1'}${i === 6 ? ' or more' : ''}: ${n}`).join(', ')}">${s.curve.slice(1).map((n, i) => `<div>${n}<i style="height:${Math.round(90 * n / max)}px"></i>${i === 0 ? '0–1' : i === 6 ? '7+' : i + 1}</div>`).join('')}</div></div></div>
    ${ORDER.map(g => { const list = d.cards.filter(e => e.group === g); return list.length ? `<div class="group"><h3>${g} <span class="soft">${list.reduce((a, e) => a + e.qty, 0)}</span></h3>${list.map(e => cardRow(e.qty, e.card, e.why, live && !e.card.basic ? `<button class="link drop" data-drop="${e.card.i}" aria-label="Swap out ${esc(e.card.n)}">Swap out</button>` : '')).join('')}</div>` : ''; }).join('')}
    ${live && state.exclude.size ? `<div class="group"><h3>Swapped out</h3>${[...state.exclude].map(id => Engine.db.byId.get(id)).map(c => cardRow('', c, '', `<button class="link drop" data-undo="${c.i}">Allow again</button>`)).join('')}</div>` : ''}
    ${live && d.bench.length ? `<div class="group"><h3>Next best cards you own</h3>${d.bench.filter(b => b.v > 0).map(b => cardRow('', b.card, b.why, `<button class="link drop" data-add="${b.card.i}" aria-label="Add ${esc(b.card.n)}">Add to deck</button>`)).join('')}</div>` : ''}`;
}
$('#deck').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const D = b.dataset;
  const y = window.scrollY;
  if (D.drop) { state.exclude.add(D.drop); state.include.delete(D.drop); rebuild(); window.scrollTo(0, y); }
  else if (D.undo) { state.exclude.delete(D.undo); rebuild(); window.scrollTo(0, y); }
  else if (D.add) { state.include.add(D.add); rebuild(); window.scrollTo(0, y); }
  else if (D.act === 'save') {
    const d = state.deck, rec = { id: String(Date.now()), name: d.commanders.map(c => c.n.split(/,| \/\/ /)[0]).join(' and '), date: new Date().toISOString(), freeBasics: $('#free-basics').checked, commanders: d.commanders.map(c => c.i), cards: d.cards.map(x => [x.card.i, x.qty, x.group, x.why]), stats: d.stats, notes: d.notes };
    state.decks.unshift(rec);
    if (await saveStore('decks', { version: 1, decks: state.decks })) { b.textContent = 'Saved'; b.disabled = true; drawDecks(); }
  } else if (D.act) exportDeck(state.deck, D.act);
});

function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function exportDeck(d, how) {
  const name = d.commanders.map(c => c.n.split(/,| \/\/ /)[0]).join(' and ').replace(/[\\/:*?"<>|]/g, '');
  if (how === 'txt') download(name + '.txt', Engine.toText(d), 'text/plain');
  if (how === 'csv') download(name + '.csv', Engine.toCsv(d), 'text/csv');
  if (how === 'copy') {
    const t = Engine.toText(d); let ok = false;
    try { await navigator.clipboard.writeText(t); ok = true; } catch (e) { // phones on a plain http address have no clipboard API
      const a = document.createElement('textarea'); a.value = t; document.body.append(a); a.select(); ok = document.execCommand('copy'); a.remove();
    }
    notice(ok ? 'Decklist copied.' : 'Copying was blocked. Use Download text instead.', !ok);
  }
}

// ------------------------------------------------------------ saved decks

function drawDecks() {
  if (!Engine.db) return;
  $('#decks').innerHTML = `<h2>Saved decks</h2>${state.decks.length ? state.decks.map(d => { const n = d.commanders.length + d.cards.reduce((a, c) => a + c[1], 0); return `<div class="table-row"><div><button class="name" data-open="${esc(d.id)}">${esc(d.name)}</button><div class="soft small">${new Date(d.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}, ${n} cards</div></div><button data-open="${esc(d.id)}">Open</button><button data-del="${esc(d.id)}" aria-label="Delete ${esc(d.name)}">Delete</button></div>`; }).join('') : '<p class="soft">Decks you save on the Build tab appear here.</p>'}`;
}
$('#decks').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.del) {
    const d = state.decks.find(x => x.id === b.dataset.del);
    if (!confirm(`Delete the saved deck “${d.name}”? This can't be undone.`)) return;
    state.decks = state.decks.filter(x => x !== d); await saveStore('decks', { version: 1, decks: state.decks }); drawDecks();
  } else if (b.dataset.open) openSaved(state.decks.find(x => x.id === b.dataset.open));
});
function openSaved(r) {
  const get = id => Engine.db.byId.get(id), cmds = r.commanders.map(get).filter(Boolean);
  const d = { commanders: cmds, cards: r.cards.filter(x => get(x[0])).map(([id, qty, group, why]) => ({ card: get(id), qty, group, why })), stats: r.stats, notes: r.notes || [], missing: [], bench: [] };
  d.check = Engine.validate(d, state.owned, { freeBasics: r.freeBasics });
  if (d.check.total < 100) d.missing.push(`${100 - d.check.total} more cards are needed.`);
  d.changers = cmds.concat(d.cards.map(x => x.card)).filter(c => c.g).map(c => c.n);
  Object.assign(state, { cmd: cmds[0], partner: cmds[1] || null, deck: d, saved: r });
  $('#cmd').value = $('#cmd').dataset.picked = cmds[0].n;
  show('build');
  $('#commander').innerHTML = `<div class="panel"><h2>${esc(r.name)}</h2><p class="soft">Saved ${new Date(r.date).toLocaleDateString()}. Commander: ${esc(cmds.map(c => c.n).join(' and '))}.</p><div class="row"><button id="again">Build again with my current cards</button></div></div>`;
  $('#again').onclick = () => pickCommander(cmds[0], cmds[1] || null);
  drawDeck(); window.scrollTo(0, 0);
}

// ------------------------------------------------------------ card pictures

const fine = matchMedia('(hover: hover) and (pointer: fine)');
document.addEventListener('mouseover', e => {
  const b = fine.matches && e.target.closest('[data-card]'), p = $('#peek');
  if (!b) { p.hidden = true; return; }
  const c = Engine.db.byId.get(b.dataset.card), r = b.getBoundingClientRect();
  p.firstElementChild.src = image(c); p.hidden = false;
  p.style.left = Math.min(r.right + 16, innerWidth - 260) + 'px'; p.style.top = Math.max(8, Math.min(r.top - 60, innerHeight - 350)) + 'px';
});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-card]'); if (!b) return;
  const c = Engine.db.byId.get(b.dataset.card), d = $('#card-dialog'); $('#peek').hidden = true;
  d.innerHTML = `<img src="${image(c)}" alt="${esc(c.n)}"><p class="rules small">${esc(c.o)}</p><form method="dialog"><button class="primary">Close</button></form>`;
  d.showModal();
});
$('#card-dialog').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });

// ------------------------------------------------------------ start

async function loadCards() { Engine.load(await Backend.cards()); }
(async () => {
  $('#free-basics').checked = localStorage.getItem('freeBasics') === '1';
  notice('Loading card data…');
  try {
    for (;;) {
      state.status = await Backend.status();
      if (state.status.cards || state.status.state !== 'working') break;
      notice('Preparing card data for the first time. This takes a few seconds.');
      await new Promise(r => setTimeout(r, 1000));
    }
    if (!state.status.cards) { // no card data at all: only the update button is useful
      show('collection'); drawSettings();
      notice(state.status.message || 'Card data is needed first. Use “Update card data” at the bottom of this page.', state.status.state === 'failed');
      return;
    }
    await loadCards(); await loadAll();
    notice(''); show('build');
  } catch (e) { console.error(e); notice(Backend.loadFailed, true); }
})();
