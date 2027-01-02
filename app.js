// Page code: loads data, draws the three sections and saves changes through Backend (backend.js).
'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => n.toLocaleString();
const image = (c, size = 'normal') => `https://cards.scryfall.io/${size}/front/${c.im[0]}/${c.im[1]}/${c.im}.jpg`;
const mana = m => (m.match(/\{[^}]+\}/g) || []).map(x => { const t = x.slice(1, -1), k = t.match(/[WUBRG]/); return `<span class="pip ${k ? k[0] : ''}">${esc(t)}</span>`; }).join('');

const state = {
  owned: new Map(), decks: [], rev: { collection: '0', decks: '0' },
  cmd: null, partner: null, exclude: new Set(), include: new Set(), themesOff: new Set(), deck: null, saved: null, from: null, // `from` is the saved deck that the open deck changes
  pending: null, colShown: 100, status: {}, cards: 0, built: 0, // `cards` goes up whenever the collection changes; `built` is its value when the deck was built
};

// A message at the bottom of the screen. Good news goes away by itself; problems stay until tapped.
let noticeTimer = 0;
function notice(msg, bad) {
  const n = $('#notice'); clearTimeout(noticeTimer);
  n.textContent = msg || ''; n.hidden = !msg; n.classList.toggle('bad', !!bad);
  if (msg && !bad && !msg.endsWith('…')) noticeTimer = setTimeout(() => notice(''), 3000 + msg.length * 60);
}
$('#notice').addEventListener('click', () => notice(''));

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
  if (r.conflict) { await loadAll(); notice('This app was changed somewhere else first, in another tab or on another device. The latest version is loaded now, so please make your last change again.', true); return false; }
  if (!r.ok) { notice(Backend.saveFailed, true); return false; }
  state.rev[name] = r.rev;
  drawSafe();
  return true;
}
async function loadAll() {
  const col = await loadStore('collection'), decks = await loadStore('decks');
  state.owned = new Map((col && col.cards || []).map(([id, q]) => [id, q]));
  state.decks = decks && decks.decks || []; state.cards++;
  afterDecks(); Scan.drawTray(); drawSafe();
}
// Saves a new list of decks. Nothing changes here when it can't be saved.
async function saveDecks(next) {
  const was = state.decks; state.decks = next; state.cards++;
  const ok = await saveStore('decks', { version: 1, decks: next });
  if (!ok && state.decks === next) { state.decks = was; state.cards++; }
  return ok;
}
const deckById = id => state.decks.find(d => d.id === id);
// Everything that shows decks, or says which cards are free, is drawn again.
function afterDecks() {
  drawCollection(); drawDecks(); if (Engine.db && !$('#lookup').hidden) drawLookup();
  if (state.from && !deckById(state.from)) state.from = null;
  if (!state.saved || !Engine.db) return;
  const r = deckById(state.saved.id);
  if (r) { state.saved = r; state.deck = savedDeck(r); drawDeck(); } else { Object.assign(state, { cmd: null, partner: null, deck: null, saved: null }); $('#cmd').value = $('#cmd').dataset.picked = ''; drawBuildEmpty(); }
}
// The cards this deck may use: everything except copies in other saved decks.
const freeCards = skip => Stock.free(state.owned, state.decks, skip === undefined ? state.from : skip);
const heldCards = skip => Stock.held(state.owned, state.decks, skip === undefined ? state.from : skip);
let saving = Promise.resolve();
const saveCollection = () => (state.cards++, saving = saving.then(() => saveStore('collection', { version: 1, cards: [...state.owned].map(([id, q]) => [id, q, (Engine.db.byId.get(id) || { n: '' }).n]) })));

// ------------------------------------------------------------ keeping the collection safe

const plural = (n, one) => `${fmt(n)} ${one}${n === 1 ? '' : 's'}`;
const day = d => new Date(d).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
// A short fingerprint of the cards and decks, to tell whether they changed since the last backup.
const mark = () => { let h = 0; for (const x of JSON.stringify([[...state.owned].sort((a, b) => a[0] < b[0] ? -1 : 1), state.decks.map(d => d.edited ? d.id + d.edited : d.id)])) h = (h * 31 + x.charCodeAt(0)) | 0; return String(h); };
const lastBackup = () => { try { return JSON.parse(localStorage.getItem('cdb:backup')); } catch (e) { return null; } };
// Puts a new collection in place of the current one, keeping the current one as an earlier copy.
async function replaceCollection(next) {
  const before = state.owned;
  if (before.size && Backend.keepOld && !Backend.keepOld([...before]) && !confirm('There is no room to keep a copy of your current collection. Replace it anyway?')) return false;
  state.owned = next;
  return saveCollection();
}
function drawSafe() {
  const box = $('#safe'), s = state.safety, n = sum(state.owned), b = lastBackup(), any = n || state.decks.length;
  if (!Engine.db) return;
  const phone = Backend.kind === 'phone', changed = b && b.mark !== mark();
  let word = '', why = '', level = 'good';
  if (!phone) { word = n ? `${plural(n, 'card')} saved on your PC` : 'No cards saved yet'; why = 'They are kept in the app’s folder on the PC.'; }
  else if (s && !s.works) { level = 'weak'; word = 'This browser is not saving anything'; why = 'This may be a private window. Open the app in a normal Safari or Chrome window.'; }
  else if (!any) { level = 'ok'; word = 'No cards saved here yet'; why = 'Had cards here before? Tap “Restore a backup” if you have one. Safari, Chrome and the home screen app can each keep their own separate cards, so also try opening the app the way you did before.'; }
  else {
    const what = [n && plural(n, 'card'), state.decks.length && plural(state.decks.length, 'deck')].filter(Boolean).join(' and ');
    word = `${what} saved on this phone`;
    const risk = !s ? '' : s.inApp ? 'You opened this inside another app, which can forget your cards when you close it. Open it in Safari or Chrome instead.'
      : s.ios && !s.installed ? 'iPhone browsers can delete them if you don’t open this page for about a week.'
      : !s.installed && !s.kept ? 'Your browser can delete them if the phone runs low on space.' : '';
    if (risk) { level = 'ok'; why = risk + ' '; }
    if (!b) { level = level === 'good' ? 'ok' : level; why += 'You have no backup yet. Make one so you can’t lose them.'; }
    else if (changed) { level = 'ok'; why += 'They changed since your last backup, so make a new one.'; }
    else why += risk ? 'Your backup is up to date.' : 'Your backup is up to date. You’re safe.';
  }
  const how = phone && s && !s.installed && s.works ? `<details><summary><span>Make it safer: put the app on your home screen</span></summary><ol class="plain">${s.ios
    ? '<li>Tap “Back up” here and save the file, for example with “Save to Files”.</li><li>In Safari, tap the Share button, then “Add to Home Screen”.</li><li>Open the app from your home screen. It starts empty, because iPhones keep it separate from Safari.</li><li>Tap “Restore a backup” there and choose the file.</li><li>From then on, only use the home screen app.</li>'
    : '<li>Tap “Back up” here first.</li><li>In Chrome, open the ⋮ menu, then tap “Install app” or “Add to Home screen”.</li><li>Open the app from your home screen. If your cards aren’t there, tap “Restore a backup”.</li>'}</ol></details>` : '';
  const old = Backend.old ? Backend.old() : [];
  const wasOpen = box.querySelector('.more') && box.querySelector('.more').open;
  box.innerHTML = `<h2 class="sr">Are my cards saved?</h2><p class="safe-word ${level}"><strong>${esc(word)}</strong></p><p>${esc(why)}</p>
    <div class="row">${any ? `<button id="backup-all" class="${b && !changed ? '' : 'primary'}">Back up</button>` : ''}<label class="button${any ? '' : ' primary'}" for="restore">Restore a backup</label><input id="restore" type="file" accept=".txt,.json,.csv,text/plain,text/csv,application/json" class="sr"></div>
    <details class="more" ${wasOpen ? 'open' : ''}><summary><span>More about keeping cards safe</span></summary>${any ? `<p class="soft small">${b ? `Last backup: ${esc(day(b.date))}, ${plural(b.n, 'card')}.` : 'Last backup: never.'} Keep the file off this phone too, such as in iCloud Drive, Google Drive or an email to yourself.</p>` : ''}
    ${how}${old.length ? `<details><summary><span>Bring back an earlier collection</span></summary><p class="soft small">A copy is kept each time you replace your whole collection.</p>${old.map((o, i) => `<div class="row"><button data-old="${i}">Bring back ${plural(o.cards.reduce((a, x) => a + x[1], 0), 'card')}</button><span class="soft small">replaced ${esc(day(o.date))}</span></div>`).join('')}</details>` : ''}${!how && !old.length && !any ? '<p class="soft small">Backups are files you keep yourself, such as in iCloud Drive or Google Drive.</p>' : ''}</details>`;
}
// One file with the cards and the saved decks. It is a text file so phones can share it to Files, Drive or email.
function backupText() {
  return JSON.stringify({ app: 'commander-deck-builder', version: 1, date: new Date().toISOString(), cards: [...state.owned].map(([id, q]) => [id, q, (Engine.db.byId.get(id) || { n: '' }).n]), decks: state.decks });
}
async function backupAll() {
  const text = backupText(), check = readBackup(text);
  if (!check || check.cards.size !== [...state.owned.keys()].filter(id => Engine.db.byId.has(id)).length) { notice('The backup could not be made. Nothing was saved to a file.', true); return; }
  const file = new File([text], `deck-builder-backup-${new Date().toLocaleDateString('en-CA')}.txt`, { type: 'text/plain' }), m = mark(), n = sum(state.owned);
  const touch = Backend.kind === 'phone' && state.safety && (state.safety.ios || state.safety.android);
  let shared = false;
  if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); shared = true; }
    catch (e) { if (e.name === 'AbortError') { notice('No backup was made.', true); return; } }
  }
  if (!shared) download(file.name, text, 'text/plain');
  localStorage.setItem('cdb:backup', JSON.stringify({ date: new Date().toISOString(), n, mark: m }));
  notice(shared ? 'Backup shared. Check that the file is where you saved it.' : 'Backup file downloaded. Look in your Downloads or Files.');
  drawSafe();
}
// Returns the cards and decks in a backup file, or null when the text is something else, such as a card list.
function readBackup(text) {
  let d; try { d = JSON.parse(text.trim().replace(/^\uFEFF/, '')); } catch (e) { return null; }
  if (!d || d.app !== 'commander-deck-builder' || !Array.isArray(d.cards)) return null;
  const cards = new Map(), lost = [];
  for (const [id, q, name] of d.cards) {
    const c = Engine.db.byId.get(id) || Engine.db.byName.get(Engine.norm(name || ''));
    if (c && Number.isInteger(q) && q > 0) cards.set(c.i, (cards.get(c.i) || 0) + q); else lost.push(name || 'unnamed card');
  }
  const decks = (Array.isArray(d.decks) ? d.decks : []).filter(x => x && x.id && Array.isArray(x.commanders) && Array.isArray(x.cards) && x.commanders.some(i => Engine.db.byId.has(i)));
  return { cards, decks, lost, date: d.date };
}
async function restore(b) {
  const n = sum(b.cards), here = sum(state.owned), back = new Map(b.decks.map(d => [d.id, d])), differ = state.decks.filter(d => back.has(d.id) && JSON.stringify(back.get(d.id)) !== JSON.stringify(d)).length;
  if ((here || differ) && !confirm(`Replace the ${plural(here, 'card')} here with the ${plural(n, 'card')} from this backup?${differ ? ` ${plural(differ, 'saved deck')} will also go back to how ${differ === 1 ? 'it was' : 'they were'} then.` : ''}`)) return;
  if (!await replaceCollection(b.cards)) return;
  const have = new Set(state.decks.map(d => d.id)), extra = b.decks.filter(d => !have.has(d.id));
  if ((extra.length || differ) && !await saveDecks(state.decks.map(d => back.get(d.id) || d).concat(extra))) { afterDecks(); return; }
  afterDecks(); drawSafe();
  notice(`Restored ${plural(n, 'card')}${b.decks.length ? ` and ${plural(b.decks.length, 'deck')}` : ''}.${b.lost.length ? ` Not recognized: ${b.lost.join(', ')}.` : ''}`, !!b.lost.length);
}
async function openFile(f) {
  notice('');
  const text = Engine.decode(await f.arrayBuffer()), b = readBackup(text);
  if (b) await restore(b);
  else if (/^\s*\{/.test(text)) notice(`${f.name} is not a complete backup, so nothing was changed. Try another copy of it.`, true);
  else preview(text, f.name);
}
$('#safe').addEventListener('change', async e => { if (e.target.id === 'restore' && e.target.files[0]) { const f = e.target.files[0]; e.target.value = ''; await openFile(f); } });
$('#safe').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'backup-all') backupAll();
  if (b.dataset.old) {
    const o = Backend.old()[+b.dataset.old], n = o.cards.reduce((a, x) => a + x[1], 0);
    if (state.owned.size && !confirm(`Replace the ${plural(sum(state.owned), 'card')} here with those ${plural(n, 'card')}?`)) return;
    if (await replaceCollection(new Map(o.cards))) { notice(`Your earlier collection is back: ${plural(n, 'card')}.`); drawCollection(); }
  }
});

// ------------------------------------------------------------ tabs

// Each tab has its own address, so the phone's Back button goes to the tab before instead of leaving the app.
const TABS = ['build', 'lookup', 'scanner', 'collection', 'decks', 'life'];
const goTab = () => show(TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'build', true);
addEventListener('popstate', () => { const d = $('dialog[open]'); if (d) { d.close(); return; } if (Engine.db && !(history.state && history.state.dialog)) { goTab(); } });
function openDialog(d) {
  if (d.open) return;
  d.showModal(); history.pushState({ dialog: true }, '');
}
// Closes a card or menu and takes its step out of the Back history.
function closeDialog(d) {
  if (!d.open) return;
  d.close(); if (history.state && history.state.dialog) history.back();
}
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('submit', e => { e.preventDefault(); closeDialog(d); }); // the Close button
  d.addEventListener('cancel', e => { e.preventDefault(); closeDialog(d); }); // the Esc key
  d.addEventListener('click', e => { if (e.target === d) closeDialog(d); }); // a tap outside
}
function show(tab, quiet) {
  if (!quiet && location.hash.slice(1) !== tab && !(location.hash === '' && tab === 'build')) history.pushState(null, '', '#' + tab);
  for (const b of document.querySelectorAll('[role=tab]')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  for (const s of document.querySelectorAll('[role=tabpanel]')) s.hidden = s.id !== tab;
  if (tab === 'collection') drawCollection();
  if (tab === 'decks') drawDecks();
  if (tab === 'lookup') drawLookup();
  if (tab === 'life') Table.draw();
  if (tab === 'build') state.cmd ? freshen() : drawBuildEmpty();
}
document.querySelectorAll('[role=tab]').forEach(b => b.addEventListener('click', () => { notice(''); show(b.dataset.tab); window.scrollTo(0, 0); }));

// ------------------------------------------------------------ collection

const sum = m => [...m.values()].reduce((a, b) => a + b, 0);

function drawCollection() {
  if (!Engine.db) return;
  $('#col-count').textContent = state.owned.size ? `Your cards: ${fmt(sum(state.owned))} (${fmt(state.owned.size)} different)` : 'Your cards';
  const q = Engine.norm($('#col-search').value);
  $('#filters').hidden = !state.owned.size;
  if (!state.owned.size && !$('#load').dataset.set) { $('#load').open = true; } $('#load').dataset.set = '1';
  if (state.owned.size) drawFilters();
  if (state.owned.size && filter.view === 'combos') { drawCombos(q); drawSettings(); return; }
  if (state.owned.size && filter.view === 'synergy') { drawSynergies(q); drawSettings(); return; }
  const list = filterCards(q), uses = Stock.uses(state.decks), label = Stock.names(state.decks), gone = (id, n) => uses.has(id) && Stock.used(uses.get(id)) >= n;
  const set = [...uses].reduce((a, [id, l]) => a + Math.min(state.owned.get(id) || 0, Stock.used(l)), 0);
  $('#f-count').textContent = !state.owned.size || list.length === state.owned.size ? '' : filterCmd() ? `${fmt(list.length)} cards fit ${shortName(filterCmd())}’s colors. ${fmt(list.filter(x => x.fit >= .45).length)} work well with it and come first.` : `${fmt(list.length)} of ${fmt(state.owned.size)} different cards match.`;
  $('#col-list').innerHTML = (set && state.owned.size ? `<p class="soft small">${plural(set, 'card')} ${set === 1 ? 'is' : 'are'} in your saved decks. Greyed out means no copy is left for another deck. Tap a card to take it out or move it.</p>` : '') + (!state.owned.size ? '<p class="soft">No cards yet. Scan some, or load a list from another app.</p>' : !list.length ? '<p class="soft">No cards match. Try removing a filter.</p>' :
    (pics('col') ? `<div class="pics">${list.slice(0, state.colShown).map(({ c, n }) => picture(c, n > 1 ? n : '', gone(c.i, n) ? `In ${label.get(uses.get(c.i)[0].deck.id)}${uses.get(c.i).length > 1 ? ` and ${uses.get(c.i).length - 1} more` : ''}` : '')).join('')}</div>` : list.slice(0, state.colShown).map(({ c, n, fit }) => `<div class="table-row${gone(c.i, n) ? ' used' : ''}"><div><button class="name" data-card="${c.i}">${esc(c.n)}</button><div class="soft small">${esc(c.front)}${c.l === 2 ? ', banned in Commander' : c.l === 0 ? ', not legal in Commander' : ''}${fit >= .45 ? ', <strong>works with this commander</strong>' : ''}</div>${whereLine(uses.get(c.i), n, label)}</div><span class="mana">${mana(c.m)}</span>
      <div class="stepper"><button data-step="-1" data-id="${c.i}" aria-label="One fewer ${esc(c.n)}">−</button><output>${n}</output><button data-step="1" data-id="${c.i}" aria-label="One more ${esc(c.n)}">+</button></div></div>`).join('')) +
    (list.length > state.colShown ? `<div class="row"><button id="col-more">Show more (${fmt(list.length - state.colShown)} left)</button></div>` : ''));
  drawSettings();
}
// Under a card's name: which decks it is in, and how many copies are free when some are.
const whereLine = (list, n, label) => { if (!list) return ''; const left = Math.max(0, n - Stock.used(list)); return `<div class="where small">${left ? `${left} of ${n} free. ` : ''}In ${esc(Stock.yours(list, label))}</div>`; };
$('#col-search').addEventListener('input', () => { state.colShown = 100; drawCollection(); });

// Filters for the collection. They only change what is shown, never what is saved.
const filter = { view: 'cards', colors: new Set(), only: false, free: false, cost: '', type: '', job: '', cmd: '', sort: 'name' };
const TYPES = ['Creature', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Planeswalker', 'Land', 'Legendary', 'Battle'];
const typeName = t => t === 'Sorcery' ? 'Sorceries' : t === 'Legendary' ? t : t + 's';
// Buttons that count each card type and show only that type. A card with two types, such as an artifact creature, counts in both.
function typeChips(cards, on) {
  const count = t => cards.reduce((a, x) => a + (!t || x.c.front.includes(t) ? x.n : 0), 0);
  return `<div class="chips" role="group" aria-label="Card type">${['', ...TYPES].map(t => ({ t, n: count(t) })).filter(x => !x.t || x.n || x.t === on).map(({ t, n }) => `<button type="button" data-type="${t}" aria-pressed="${t === on}">${t === '' ? 'All' : typeName(t)} <b>${fmt(n)}</b></button>`).join('')}</div>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('.chips [data-type]'); if (!b) return;
  const box = '#' + b.closest('#deck, #f-types, #look-types').id, type = b.dataset.type;
  setTimeout(() => { const on = $(`${box} .chips [data-type="${type}"]`); if (on) on.parentElement.scrollLeft = on.offsetLeft - 60; });
});
const filterCmd = () => filter.cmd ? Engine.db.byId.get(filter.cmd) : null;
// `part` leaves some filters out: 'types' ignores the card type, 'colors' uses only the color and commander filters.
function filterCards(q, part) {
  const cmd = filterCmd(), fits = cmd ? Engine.fits([cmd], [...state.owned.keys()].map(id => Engine.db.byId.get(id)).filter(Boolean)) : null;
  const colorOk = c => {
    const f = filter.colors; if (!f.size) return true;
    if (!c.ci) return f.has('C');
    const mine = [...c.ci];
    return filter.only ? mine.every(x => f.has(x)) : mine.some(x => f.has(x));
  };
  const costOk = c => filter.cost === '' || (!c.land && (filter.cost === '7' ? c.c >= 7 : Math.floor(c.c) === +filter.cost));
  const out = [], spare = filter.free && part !== 'colors' ? freeCards('') : null;
  for (const [id, n] of state.owned) {
    const c = Engine.db.byId.get(id); if (!c || c === cmd || (spare && !spare.has(id))) continue;
    if (!colorOk(c) || (fits && !fits.has(c))) continue;
    if (part !== 'colors' && (!costOk(c) || (!part && filter.type && !c.front.includes(filter.type)) || (filter.job && !((Engine.roles(c)[filter.job] || 0) >= .5)))) continue;
    const name = Engine.norm(c.n), hit = !q ? 0 : name.startsWith(q) ? 0 : name.includes(q) ? 1 : c.t.toLowerCase().includes(q) ? 2 : Engine.norm(c.o).includes(q) ? 3 : -1;
    if (hit >= 0) out.push({ c, id, n, hit, fit: fits ? fits.get(c) : 0 });
  }
  const by = { name: () => 0, low: (a, b) => a.c.land - b.c.land || a.c.c - b.c.c, high: (a, b) => a.c.land - b.c.land || b.c.c - a.c.c, popular: (a, b) => (a.c.r || 1e6) - (b.c.r || 1e6), count: (a, b) => b.n - a.n }[filter.sort];
  return out.sort((a, b) => a.hit - b.hit || (fits && filter.sort === 'name' ? b.fit - a.fit : 0) || by(a, b) || a.c.n.localeCompare(b.c.n));
}
function drawFilters() {
  for (const b of document.querySelectorAll('#filters [data-view]')) b.setAttribute('aria-pressed', b.dataset.view === filter.view);
  for (const b of document.querySelectorAll('[data-color]')) b.setAttribute('aria-pressed', filter.colors.has(b.dataset.color));
  const s = $('#f-cmd'), key = [...state.owned.keys()].length + '|' + (state.cmd ? state.cmd.i : '') + '|' + filter.cmd;
  if (s.dataset.key !== key) {
    s.dataset.key = key;
    const mine = [...state.owned.keys()].map(id => Engine.db.byId.get(id)).filter(c => c && Engine.canCommand(c)).sort((a, b) => a.n.localeCompare(b.n));
    for (const c of [filterCmd(), state.cmd]) if (c && !mine.includes(c)) mine.unshift(c);
    s.innerHTML = '<option value="">Any commander</option>' + mine.map(c => `<option value="${c.i}">${esc(c.n)}${c === state.cmd ? ' (your current pick)' : ''}</option>`).join('');
    s.value = filter.cmd;
  }
  if (filter.view === 'cards') $('#f-types').innerHTML = typeChips(filterCards(Engine.norm($('#col-search').value), 'types').map(x => ({ c: x.c, n: 1 })), filter.type);
  const on = filter.colors.size + [filter.only].concat(filter.view === 'cards' ? [filter.cost, filter.job, filter.free] : [], filter.cmd).filter(Boolean).length;
  $('#f-more > summary').firstElementChild.textContent = on ? `Filters (${on} on)` : 'Filters';
  $('#f-pics').textContent = pics('col') ? 'Show as list' : 'Show pictures'; $('#f-pics').hidden = filter.view !== 'cards';
  const cards = filter.view === 'cards';
  document.querySelectorAll('.cards-only').forEach(x => { x.hidden = !cards; });
  $('#f-clear').hidden = !(filter.colors.size || filter.only || filter.free || filter.cost || filter.type || filter.job || filter.cmd || $('#col-search').value);
}
const cardLink = c => `<button class="name" data-card="${c.i}">${esc(c.n)}</button>`;
const comboHow = x => `<p>${esc(x.how)}${x.after ? ' ' + esc(x.after) : ''}</p>`;
function drawCombos(q) {
  const cmd = filterCmd(), ok = x => !q || x.pieces.concat(x.also, x.missing || []).some(c => Engine.norm(c.n).includes(q)) || Engine.norm(x.how).includes(q);
  const inColor = x => { const all = x.pieces.concat(x.missing ? x.missing.slice(0, 1) : []); return !filter.colors.size || (filter.only ? all.every(c => [...c.ci].every(y => filter.colors.has(y))) : all.some(c => [...c.ci].some(y => filter.colors.has(y)) || (!c.ci && filter.colors.has('C')))); };
  const { full, near } = Engine.combos(c => state.owned.has(c.i) || (cmd && c === cmd), cmd ? Engine.identity([cmd]) : undefined);
  const first = (x, y) => y.pieces.includes(cmd) - x.pieces.includes(cmd); // combos that use the chosen commander come first
  const a = full.filter(x => ok(x) && inColor(x)).sort(first), b = near.filter(x => ok(x) && inColor(x)).sort(first);
  const row = x => `<div class="combo-row"><h4>${x.pieces.map(cardLink).join(' + ')}${x.missing ? ` + <span class="need">${x.missing.slice(0, 3).map(cardLink).join(' or ')}</span>` : ''}</h4><p class="soft small"><strong>${esc(x.label)}</strong>${x.missing ? ', if you get the missing card' : ''}${x.also.length ? `. You also own ${esc(x.also.map(c => c.n).join(', '))}, which can fill the same role` : ''}</p>${comboHow(x)}</div>`;
  $('#f-count').textContent = '';
  $('#col-list').innerHTML = `<p class="soft small">A combo is a few cards that win or repeat forever together. This app knows about ${Wins.COMBOS.length} well-known ones, so your cards may have more. Some groups don’t enjoy them, so ask before you play one.</p>
    <h3>Combos you own (${a.length})</h3>${a.map(row).join('') || '<p class="soft">None of the ones this app knows' + (cmd ? ', in this commander’s colors' : '') + '.</p>'}
    <h3 style="margin-top:1.2rem">One card away (${b.length})</h3>${b.map(row).join('') || '<p class="soft">None.</p>'}`;
}
// Groups of owned cards that work together, by theme.
const syn = { open: new Set(), all: new Set() };
function drawSynergies(q) {
  const list = filterCards('', 'colors').map(x => x.c), cmd = filterCmd(); if (cmd) list.push(cmd);
  const has = x => !q || Engine.norm(x.label).includes(q) || x.pay.concat(x.feed).some(y => Engine.norm(y.card.n).includes(q));
  const held = heldCards(''), found = Engine.synergies(list.filter(c => c.l === 1)).filter(has);
  $('#f-count').textContent = '';
  const part = (x, k, title) => { const all = syn.all.has(x.id + k), rows = x[k]; return `<h4>${title} <span class="soft">${rows.length}</span></h4>${rows.slice(0, all ? 1e4 : 8).map(y => cardRow('', y.card, y.why + (k === 'pay' && Engine.canCommand(y.card) ? '. Can be your commander' : '') + '.' + (held.has(y.card.i) ? ' ' + held.get(y.card.i) : ''), '')).join('')}${rows.length > 8 && !all ? `<button class="link" data-syn-all="${esc(x.id + k)}">Show all ${rows.length}</button>` : ''}`; };
  $('#col-list').innerHTML = `<p class="soft small">Your cards, grouped by what they do well together. Pair cards that reward a plan with cards that feed it. Use Filters to see one color or commander.</p>
    ${found.slice(0, syn.more || q ? 1e3 : 12).map(x => `<details class="syn" data-syn="${esc(x.id)}" ${syn.open.has(x.id) ? 'open' : ''}><summary><span>${esc(x.label)}<span class="soft small">${plural(x.pay.length, 'card')} ${x.pay.length === 1 ? 'rewards' : 'reward'} it, ${fmt(x.feed.length)} ${x.feed.length === 1 ? 'feeds' : 'feed'} it</span></span></summary>${syn.open.has(x.id) ? part(x, 'pay', 'Reward it') + part(x, 'feed', 'Feed it') : ''}</details>`).join('') || `<p class="soft">${q ? 'No group matches that search.' : 'No groups yet. Add more cards, or clear the filters.'}</p>`}${found.length > 12 && !syn.more && !q ? `<div class="row"><button id="syn-more">Show ${found.length - 12} smaller groups</button></div>` : ''}`;
}
$('#col-list').addEventListener('click', e => {
  const s = e.target.closest('.syn > summary'), b = e.target.closest('[data-syn-all]');
  if (b) { syn.all.add(b.dataset.synAll); drawCollection(); return; }
  if (e.target.id === 'syn-more') { syn.more = true; drawCollection(); return; }
  if (!s) return;
  e.preventDefault(); const id = s.parentElement.dataset.syn; // cards are drawn only for open groups, which keeps the page quick
  syn.open.has(id) ? syn.open.delete(id) : syn.open.add(id);
  drawCollection(); const again = document.querySelector(`.syn[data-syn="${CSS.escape(id)}"] > summary`); if (again) again.focus({ preventScroll: true });
});
$('#filters').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.type !== undefined) { filter.type = b.dataset.type; state.colShown = 100; drawCollection(); $(`#f-types [data-type="${b.dataset.type}"]`).focus({ preventScroll: true }); return; }
  if (b.id === 'f-pics') setPics('col', !pics('col'));
  else if (b.dataset.view) filter.view = b.dataset.view;
  else if (b.dataset.color) filter.colors.has(b.dataset.color) ? filter.colors.delete(b.dataset.color) : filter.colors.add(b.dataset.color);
  else if (b.id === 'f-clear') { Object.assign(filter, { colors: new Set(), only: false, free: false, cost: '', type: '', job: '', cmd: '' }); $('#col-search').value = ''; $('#f-only').checked = $('#f-free').checked = false; for (const s of ['cost', 'job', 'cmd']) $('#f-' + s).value = ''; }
  state.colShown = 100; drawCollection();
});
$('#filters').addEventListener('change', e => {
  if (e.target.type === 'checkbox') filter[e.target.id.slice(2)] = e.target.checked; else if (e.target.id.startsWith('f-')) filter[e.target.id.slice(2)] = e.target.value;
  state.colShown = 100; drawCollection();
});

$('#f-job').innerHTML = '<option value="">Anything</option>' + Object.entries({ ramp: 'Gives extra mana', draw: 'Draws cards', removal: 'Removes a problem card', wipe: 'Clears the table', protect: 'Protects my creatures', win: 'Can win the game' }).map(([k, t]) => `<option value="${k}">${t}</option>`).join('');
document.querySelectorAll('[data-add-cards]').forEach(b => b.addEventListener('click', () => { if (b.dataset.addCards === 'scanner') show('scanner'); else { $('#load').open = true; $('#load').scrollIntoView({ block: 'start' }); } }));
$('#col-list').addEventListener('click', e => {
  if (e.target.id === 'col-more') { state.colShown += 200; drawCollection(); return; }
  const b = e.target.closest('[data-step]'); if (!b) return;
  const n = (state.owned.get(b.dataset.id) || 0) + +b.dataset.step;
  if (n > 0) state.owned.set(b.dataset.id, n); else state.owned.delete(b.dataset.id);
  saveCollection(); afterDecks();
});

function drawSettings() {
  const s = state.status;
  const dated = s.updated ? ', last updated ' + new Date(s.updated).toLocaleDateString() : '';
  $('#settings').innerHTML = (Backend.canUpdate ? `<h2>Card data</h2><p>Card text, banned cards and community labels come from Scryfall${dated}. Update after a new set or a banned-list change. It downloads about 32 MB.</p>
    <div class="row"><button id="update">Update card data</button><span id="update-msg" class="soft"></span></div>` : `<h2>Card data</h2><p>Card text, banned cards and community labels come from Scryfall${dated}. New card data arrives with updates to this app.</p>`) +
    `<h2>Card list for other apps</h2><p>Saves your cards as a CSV file for a spreadsheet or another Magic app. To keep your cards safe, use “Back up” at the top of this page.</p><div class="row"><button id="backup">Download card list</button></div>` +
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
    if (s.state !== 'working') { if (s.state === 'done') { await loadCards(); drawCollection(); if (state.saved) afterDecks(); else if (state.cmd) pickCommander(Engine.db.byId.get(state.cmd.i), state.partner && Engine.db.byId.get(state.partner.i), state.from); } notice(s.message, s.state === 'failed'); break; }
  }
  if ($('#update')) $('#update').disabled = false;
}

function preview(text, label) {
  const r = state.pending = Engine.importText(text);
  const p = $('#preview'); $('#load').open = true;
  if (!r.total && !r.unknown.length) { p.innerHTML = `<p class="status short">No cards found in ${esc(label)}. The file needs a column called “Name” or “Card Name”, or one card per line.</p>`; return; }
  p.innerHTML = `<p class="unsaved"><strong>Not saved yet.</strong> Check the list, then tap a button at the end of it.</p><div class="status ${r.total ? 'ok' : 'short'}"><strong>${fmt(r.total)} cards recognized in ${esc(label)}</strong> (${fmt(r.cards.size)} different).${r.tokens ? ` ${fmt(r.tokens)} tokens were skipped.` : ''}</div>
    ${r.unknown.length ? `<h3>${r.unknown.length === 1 ? "1 name" : fmt(r.unknown.length) + " names"} not recognized</h3><div class="bad-list">${r.unknown.map((u, i) => `<div class="table-row"><span>${u.qty}x ${esc(u.name)}</span><span></span>${u.suggestion ? `<label class="check"><input type="checkbox" data-fix="${i}" checked> Use ${esc(u.suggestion.n)}</label>` : '<span class="soft small">No close match</span>'}</div>`).join('')}</div>` : ''}
    <div class="row">${state.owned.size ? '<button data-import="add">Add to my collection</button><button data-import="replace">Replace my collection</button>' : '<button class="primary" data-import="replace">Save as my collection</button>'}<button data-import="cancel">Cancel</button></div>
    ${state.owned.size ? `<p class="soft small">Add if it only has new cards. Replace removes the ${plural(sum(state.owned), 'card')} you have now, so only use it if this list is your whole collection.</p>` : ''}`;
  p.scrollIntoView({ block: 'nearest' });
}
$('#preview').addEventListener('click', async e => {
  const b = e.target.closest('[data-import]'); if (!b) return;
  if (b.dataset.import !== 'cancel') {
    const r = state.pending, base = b.dataset.import === 'add' ? new Map(state.owned) : new Map();
    for (const [id, q] of r.cards) base.set(id, (base.get(id) || 0) + q);
    document.querySelectorAll('[data-fix]:checked').forEach(x => { const u = r.unknown[+x.dataset.fix]; base.set(u.suggestion.i, (base.get(u.suggestion.i) || 0) + u.qty); });
    let saved;
    if (b.dataset.import === 'add') { state.owned = base; saved = await saveCollection(); } else saved = await replaceCollection(base);
    if (saved) notice(`Collection saved: ${fmt(sum(base))} cards. Pick a commander on the Build tab.`);
    drawCollection();
  }
  state.pending = null; $('#preview').innerHTML = ''; $('#file').value = '';
});
$('#file').addEventListener('change', async e => { const f = e.target.files[0]; if (f) { e.target.value = ''; await openFile(f); } });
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
  const inp = $('#cmd'), ul = $('#cmd-list'), held = heldCards('');
  combo.items = commanderChoices(inp.dataset.picked === inp.value ? '' : inp.value);
  combo.at = -1;
  ul.innerHTML = combo.items.map((x, i) => `<li role="option" id="opt-${i}" data-i="${i}"><span>${esc(x.c.n)}</span><span class="soft small">${held.has(x.c.i) ? 'In a deck' : x.own ? 'Owned' : 'Not owned'}</span><span class="mana">${mana([...x.c.ci].map(z => `{${z}}`).join('') || '{C}')}</span></li>`).join('') || `<li class="soft">${inp.value ? 'No commander by that name' : 'No commanders in your collection yet. Type any name.'}</li>`;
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

function pickCommander(c, partner = null, from = null) {
  Object.assign(state, { cmd: c, partner, from, exclude: new Set(), include: new Set(), themesOff: new Set(), saved: null, view: 'report', type: '' });
  $('#cmd').value = $('#cmd').dataset.picked = c.n;
  notice(''); rebuild();
}
$('#free-basics').addEventListener('change', e => { localStorage.setItem('freeBasics', e.target.checked ? '1' : ''); if (state.cmd && !state.saved) rebuild(); });

// The bracket to build for: 2, 3, 4, or 0 for no limit. The last choice is used for the next deck too.
const AIMS = { 0: 'Any strength, use my best cards', 2: 'Bracket 2, casual', 3: 'Bracket 3, in between', 4: 'Bracket 4, strong' };
function lastBracket() { const n = +localStorage.getItem('cdb:bracket'); return AIMS[n] ? n : 0; }
const bracketOptions = on => Object.entries(AIMS).map(([n, t]) => `<option value="${n}" ${+n === on ? 'selected' : ''}>${t}</option>`).join('');
const bracketPick = id => `<div class="field"><label for="${id}">Build for</label><select id="${id}" data-aim>${bracketOptions(state.bracket)}</select></div>`;
state.bracket = lastBracket(); $('#bracket').innerHTML = bracketOptions(state.bracket);
$('#build').addEventListener('change', e => {
  if (e.target.dataset.aim === undefined) return;
  const n = +e.target.value, id = e.target.id; state.bracket = n; try { localStorage.setItem('cdb:bracket', n); } catch (err) { /* only a preference */ }
  if (id === 'bracket') return;
  rebuildAndSay((came, went) => `${n ? `Now built for bracket ${n}.` : 'Now built with no limit.'}${went ? ` Out: ${went}.` : ''}${came ? ` In: ${came}.` : ''}${!went && !came ? ' No cards had to change.' : ''}`);
  $('#bracket').value = n; const at = document.getElementById(id); if (at) at.focus({ preventScroll: true });
});
const buildDeck = (owned, include) => Report.build({ commanders: [state.cmd, state.partner].filter(Boolean), owned, held: heldCards(), freeBasics: $('#free-basics').checked, exclude: state.exclude, include, themesOff: state.themesOff }, state.bracket);
// The collection changed while a deck was open, so the deck is built again with the new cards.
const outdated = () => !!state.deck && !state.saved && state.built !== state.cards;
function freshen() {
  if (!Engine.db || !outdated()) return;
  rebuildAndSay((came, went) => came || went ? `Your cards changed, so this deck did too.${came ? ` In: ${came}.` : ''}${went ? ` Out: ${went}.` : ''}` : 'Checked your cards. This deck is still your best one.');
}
$('#card-dialog').addEventListener('close', () => { if (!$('#build').hidden) freshen(); });
function rebuild() {
  state.saved = null; state.built = state.cards;
  state.deck = buildDeck(freeCards(), state.include);
  drawDeck(); saveDraft();
}

// The start screen: what to do first, or the commanders you own.
const home = { colors: new Set(), shown: 24, sort: '' };
const COLORS = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' };
const picture = (c, badge, used) => `<button class="pic${used ? ' used' : ''}" data-card="${c.i}"${used ? ` aria-label="${esc(c.n)}. ${esc(used)}"` : ''}><span>${esc(c.n)}</span><img src="${image(c)}" alt="" loading="lazy">${used ? `<em>${esc(used)}</em>` : ''}${badge ? `<b>${badge}</b>` : ''}</button>`;
function drawBuildEmpty() {
  $('#build').classList.remove('has-deck');
  $('#deck').innerHTML = '';
  if (!state.owned.size) {
    $('#commander').innerHTML = `<div class="panel start"><h2>Build a Commander deck from cards you own</h2><ol class="steps"><li><strong>Add your cards.</strong> Scan them, or load a list from another app.</li><li><strong>Pick a commander.</strong> You’ll see the ones you own here.</li><li><strong>Get your deck.</strong> All 100 cards, with a reason for each one and a score.</li></ol>
      <div class="row"><button class="primary" data-go="scanner">Scan cards</button><button data-go="load">Load a list</button></div></div>`;
    return;
  }
  const all = [...state.owned.keys()].map(id => Engine.db.byId.get(id)).filter(c => c && Engine.canCommand(c) && [...home.colors].every(x => c.ci.includes(x))).sort((a, b) => (a.r || 1e6) - (b.r || 1e6));
  // How far each one can be filled from this collection. When cards run short, the closest come first unless the player says otherwise.
  const far = Engine.reach(all, freeCards(''), $('#free-basics').checked), held = heldCards(''), full = all.filter(c => far.get(c) === 100).length, gaps = full < all.length;
  const sort = home.sort || (gaps && full < 6 ? 'near' : 'played');
  if (sort === 'near') all.sort((a, b) => far.get(b) - far.get(a) || (a.r || 1e6) - (b.r || 1e6));
  all.sort((a, b) => held.has(a.i) - held.has(b.i)); // commanders already leading a deck come last
  $('#commander').innerHTML = `<div class="row between"><h2>Commanders you own</h2>${gaps ? `<label class="small">Show first <select id="home-sort"><option value="near" ${sort === 'near' ? 'selected' : ''}>Closest to finished</option><option value="played" ${sort === 'played' ? 'selected' : ''}>Most played</option></select></label>` : '<span class="soft small">Most played first</span>'}</div>
    ${gaps ? `<p class="soft small">${full ? `You have enough cards for ${full} of these ${all.length}. The others show` : 'You don’t have enough cards to finish a deck yet. Each picture shows'} how many of the 100 cards you could fill.</p>` : ''}
    ${state.decks.length ? '<p class="soft small">Cards in your saved decks are set aside, so a new deck uses what’s left.</p>' : ''}
    <div class="row colors" role="group" aria-label="Color">${Object.entries(COLORS).map(([k, t]) => `<button data-home-color="${k}" aria-pressed="${home.colors.has(k)}" aria-label="${t}"><i class="pip ${k}"></i><span>${t}</span></button>`).join('')}</div>
    ${all.length ? `<div class="pics big">${all.slice(0, home.shown).map(c => `<button class="pic${held.has(c.i) ? ' used' : ''}" data-pick="${c.i}"><span>${esc(c.n)}</span><img src="${image(c)}" alt="" loading="lazy">${held.has(c.i) ? '<em>In a deck</em>' : far.get(c) < 100 ? `<b>${far.get(c)} of 100</b>` : ''}</button>`).join('')}</div>${all.length > home.shown ? `<div class="row"><button data-home-more>Show more (${fmt(all.length - home.shown)} left)</button></div>` : ''}` : `<p class="soft">${home.colors.size ? 'You don’t own a commander with all of those colors.' : 'You don’t own a commander yet. You can still type any name above.'}</p>`}`;
}
function goHome() { state.bracket = lastBracket(); $('#bracket').value = state.bracket; Object.assign(state, { cmd: null, partner: null, deck: null, saved: null, from: null }); $('#cmd').value = ''; $('#cmd').dataset.picked = ''; saveDraft(); drawBuildEmpty(); window.scrollTo(0, 0); }

$('#commander').addEventListener('change', e => { if (e.target.id === 'home-sort') { home.sort = e.target.value; drawBuildEmpty(); $('#home-sort').focus(); } });

// The deck being worked on is remembered, because phones close apps in the background.
function saveDraft() {
  try {
    if (!state.cmd || state.saved) localStorage.removeItem('cdb:draft');
    else localStorage.setItem('cdb:draft', JSON.stringify({ cmds: [state.cmd, state.partner].filter(Boolean).map(c => c.i), exclude: [...state.exclude], include: [...state.include], themesOff: [...state.themesOff], bracket: state.bracket, from: state.from }));
  } catch (e) { /* only a convenience */ }
}
function openDraft() {
  let d; try { d = JSON.parse(localStorage.getItem('cdb:draft')); } catch (e) { return; }
  const cmds = d && d.cmds ? d.cmds.map(i => Engine.db.byId.get(i)) : []; if (!cmds[0] || !state.owned.size) return;
  Object.assign(state, { cmd: cmds[0], partner: cmds[1] || null, saved: null, exclude: new Set(d.exclude), include: new Set(d.include), themesOff: new Set(d.themesOff), bracket: d.bracket || 0 });
  // Older versions didn't note which saved deck this was. Without it, the deck would be kept from its own cards.
  const twin = r => sig(r.commanders) === sig(d.cmds) && ['include', 'exclude', 'themesOff'].every(k => sig(r[k]) === sig(d[k])) && (r.bracket || 0) === (d.bracket || 0), old = d.from === undefined ? state.decks.find(twin) : deckById(d.from);
  $('#cmd').value = $('#cmd').dataset.picked = cmds[0].n;
  if (old && d.from === undefined) { Object.assign(state, { deck: savedDeck(old), saved: old, view: 'report' }); drawDeck(); saveDraft(); return; } // shown just as it was saved
  state.from = old ? old.id : null;
  rebuild();
}
const sig = list => [...(list || [])].sort().join();
// What would be saved for the open deck.
const record = () => { const d = state.deck; return { id: state.from || String(Date.now()), name: d.commanders.map(shortName).join(' and '), date: new Date().toISOString(), freeBasics: $('#free-basics').checked, commanders: d.commanders.map(c => c.i), cards: d.cards.map(x => [x.card.i, x.qty, x.group, x.why]), stats: d.stats, notes: d.notes, include: [...state.include], exclude: [...state.exclude], themesOff: [...state.themesOff], bracket: state.bracket }; };
const unsaved = r => { const now = record(); return !Stock.same(r, now) || ['include', 'exclude', 'themesOff'].some(k => sig(r[k]) !== sig(now[k])) || (r.bracket || 0) !== now.bracket || !!r.freeBasics !== now.freeBasics; };
// Cards of this saved deck that another saved deck also counts on, without enough copies for both.
const sharedIn = id => id ? Stock.shared(state.owned, state.decks).filter(x => x.in.some(y => y.deck.id === id)) : [];

// The card at the top of a deck: who leads it, how good it is, and what you can do with it.
const VIEWS = { report: 'Is it good?', wins: 'How it wins', cards: 'Cards', change: 'Change it' };
function drawCommander() {
  const { cmd, partner, deck: d } = state, live = !state.saved, cmds = [cmd, partner].filter(Boolean);
  const g = state.grade, pw = state.power, legal = d.check.legal, total = d.check.total, base = live && state.from ? deckById(state.from) : null, dirty = base && unsaved(base), both = live ? [] : sharedIn(state.saved.id);
  const tile = (to, big, small, label) => `<button class="stat" data-jump="${to}"><b>${big}${small ? `<small>${small}</small>` : ''}</b><span>${label}</span></button>`;
  $('#build').classList.add('has-deck');
  $('#commander').innerHTML = `<div class="panel hero"><div class="lead${cmds.length > 1 ? ' two' : ''}">${cmds.map(c => picture(c)).join('')}</div><div class="who">
      <h2>${esc(state.saved || base ? Stock.names(state.decks).get((state.saved || base).id) : cmds.map(c => c.n).join(' and '))}</h2>
      <p class="grade ${g.level}"><strong>${esc(g.word)}</strong></p>
      <p class="small ${legal ? 'soft' : 'warn'}">${legal ? `100 cards, legal, ${both.length ? `${both.length} shared with another deck` : 'all yours'}` : total === 100 ? 'See “Is it good?” for a problem' : `${total} of 100 cards`}${state.saved ? `. Saved ${esc(day(state.saved.date))}` : ''}</p>${dirty ? '<p class="small">Your changes to this saved deck are not saved yet.</p>' : ''}</div>
    ${g.done ? `<div class="stats">${tile('score', g.score, '/100', 'Score')}${tile('power', pw.level, '/10', 'Power level')}${tile('power', pw.bracket.n, '/5', 'Bracket')}</div>` : ''}
    <div class="acts">${live ? `<button class="primary" data-act="save" ${base && !dirty ? 'disabled' : ''}>${!base ? 'Save deck' : dirty ? 'Save changes' : 'Saved'}</button>` : '<button class="primary" id="again">Rebuild with my current cards</button>'}<button data-act="share">Share</button><button data-home>${live ? 'New deck' : 'Close'}</button></div></div>`;
  if ($('#again')) $('#again').onclick = () => {
    // Keeps the choices that were made for this deck.
    const r = state.saved;
    Object.assign(state, { from: r.id, saved: null, bracket: r.bracket || 0, include: new Set(r.include), exclude: new Set(r.exclude), themesOff: new Set(r.themesOff), view: 'report', type: '' });
    notice(''); rebuild();
  };
}
function drawChange() {
  const { cmd, partner, deck } = state;
  const partners = Engine.possiblePartners(cmd).sort((a, b) => state.owned.has(b.i) - state.owned.has(a.i) || a.n.localeCompare(b.n));
  const themes = deck.themes.filter(t => t.hits || t.strength >= 2).slice(0, 8), no = new Map(deck.unfit.map(u => [u.card.i, u.why]));
  const mine = [...state.include].map(id => Engine.db.byId.get(id)).filter(Boolean);
  return `<div class="panel"><h3 class="tight">Choose your own cards</h3><p class="soft small">Cards you choose always stay in this deck. The rest is built around them.</p>
    <input id="own-q" type="search" placeholder="Search your cards by name" aria-label="Search your cards by name" autocomplete="off" spellcheck="false"><div id="own-list" aria-live="polite"></div>
    ${state.decks.some(x => x.id !== state.from) ? '<p class="soft small">Cards in your other saved decks are set aside. Search for one here to take it from that deck.</p>' : ''}${mine.length ? `<h4>Always in this deck <span class="soft">${mine.length}</span></h4>${mine.map(c => cardRow('', c, no.get(c.i) ? `Not in the deck. ${no.get(c.i)}` : 'You chose this card.', `<button class="link drop" data-unkeep="${c.i}" aria-label="Stop keeping ${esc(c.n)}">Remove</button>`)).join('')}` : ''}</div>
  <div class="panel">
    <label class="check"><input type="checkbox" id="basics-here" ${$('#free-basics').checked ? 'checked' : ''}><span>I have plenty of basic lands<br><span class="soft small">Untick to use only the basic lands in your collection.</span></span></label>
    ${bracketPick('aim-change')}
    ${partners.length ? `<div class="field"><label for="partner">Second commander</label><select id="partner"><option value="">None</option>${partners.map(p => `<option value="${p.i}" ${partner && partner.i === p.i ? 'selected' : ''}>${esc(p.n)}${state.owned.has(p.i) ? '' : ' (not owned)'}</option>`).join('')}</select></div>` : ''}
    <h3>What the deck is built around</h3>
    <p class="soft small">Read from the commander’s text and weighed by what you own. Untick a plan to build without it.</p>
    ${themes.length ? `<ul class="themes">${themes.map((t, i) => `<li class="${t.w ? '' : 'off'}"><input type="checkbox" id="th-${i}" data-theme="${esc(t.id)}" ${state.themesOff.has(t.id) ? '' : 'checked'}><label for="th-${i}">${esc(t.label)}${t.snippet ? `<br><q class="soft small">${esc(t.snippet)}</q>` : t.via ? `<br><span class="soft small" style="font-weight:400">Supports ${esc(t.via[0].toLowerCase() + t.via.slice(1))}</span>` : ''}</label><span class="soft small">${t.hits} of your cards${t.w || state.themesOff.has(t.id) ? '' : ', not used'}</span></li>`).join('')}</ul>` : '<p>No specific plan found, so general good cards are used.</p>'}</div>
    ${state.exclude.size ? `<div class="group"><h3>Swapped out</h3>${[...state.exclude].map(id => Engine.db.byId.get(id)).map(c => cardRow('', c, '', `<button class="link drop" data-undo="${c.i}">Allow again</button>`)).join('')}</div>` : ''}
    ${deck.bench.length ? `<div class="group"><h3>Next best cards you own</h3>${deck.bench.filter(b => b.v > 0).map(b => cardRow('', b.card, b.why, `<button class="link drop" data-add="${b.card.i}" aria-label="Add ${esc(b.card.n)}">Add to deck</button>`)).join('')}</div>` : ''}`;
}
// Finds owned cards to put in the deck, and says why others can't go in.
function drawOwn() {
  const q = Engine.norm($('#own-q').value), el = $('#own-list'), d = state.deck, ci = Engine.identity(d.commanders);
  if (q.length < 2) { el.innerHTML = ''; return; }
  const inside = new Set(d.cards.map(e => e.card.i)), lead = new Set(d.commanders.map(c => c.i)), out = [], own = freeCards(), held = heldCards();
  for (const c of Engine.db.cards) {
    const n = Engine.norm(c.n); if (c.basic || !(n.startsWith(q) || n.includes(' ' + q))) continue;
    out.push({ c, no: lead.has(c.i) ? 'This is your commander.' : Engine.cantUse(c, ci, own, held), at: n.startsWith(q) ? 0 : 1 });
  }
  out.sort((a, b) => !!a.no - !!b.no || !(state.owned.has(a.c.i)) - !(state.owned.has(b.c.i)) || a.at - b.at || (a.c.r || 1e6) - (b.c.r || 1e6));
  const act = ({ c, no }) => no ? '' : state.include.has(c.i) ? '<span class="soft small">Chosen</span>' : `<button class="link drop" data-add="${c.i}" aria-label="${inside.has(c.i) ? 'Keep' : 'Add'} ${esc(c.n)}">${inside.has(c.i) ? 'Keep in deck' : 'Add to deck'}</button>`;
  el.innerHTML = out.length ? out.slice(0, 8).map(x => cardRow('', x.c, x.no || (inside.has(x.c.i) ? 'Already in this deck.' : x.c.front), act(x))).join('') + (out.length > 8 ? '<p class="soft small">Type more of the name to see other cards.</p>' : '') : '<p class="soft">No card by that name.</p>';
}
$('#deck').addEventListener('input', e => { if (e.target.id === 'own-q') drawOwn(); });
$('#deck').addEventListener('change', e => {
  if (e.target.id === 'partner') { state.partner = Engine.db.byId.get(e.target.value) || null; state.themesOff.clear(); rebuild(); return; }
  if (e.target.id === 'basics-here') { $('#free-basics').checked = e.target.checked; $('#free-basics').dispatchEvent(new Event('change')); return; }
  const id = e.target.dataset.theme; if (!id) return;
  e.target.checked ? state.themesOff.delete(id) : state.themesOff.add(id);
  const at = e.target.id; rebuild(); if (document.getElementById(at)) document.getElementById(at).focus();
});
$('#build').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const D = b.dataset;
  if (D.go) { if (D.go === 'load') { show('collection'); $('#load').open = true; $('#load').scrollIntoView(); } else if (D.go === 'safe') { show('collection'); $('#safe').scrollIntoView(); } else { show(D.go); window.scrollTo(0, 0); } }
  if (D.pick) { pickCommander(Engine.db.byId.get(D.pick)); window.scrollTo(0, 0); }
  if (D.homeColor) { home.colors.has(D.homeColor) ? home.colors.delete(D.homeColor) : home.colors.add(D.homeColor); home.shown = 24; drawBuildEmpty(); $(`[data-home-color="${D.homeColor}"]`).focus(); }
  if (D.homeMore !== undefined) { home.shown += 48; drawBuildEmpty(); }
  if (D.home !== undefined) goHome();
  if (D.jump) { if (state.view !== 'report') { state.view = 'report'; drawDeck(); } const at = document.getElementById(D.jump); if (at) { at.scrollIntoView(); at.focus({ preventScroll: true }); } }
  if (D.view) { state.view = D.view; drawDeck(); const top = $('.subnav').getBoundingClientRect().top; if (top < 60) window.scrollBy(0, top - ($('.top').offsetHeight || 0)); $(`[data-view="${D.view}"].sub`).focus({ preventScroll: true }); }
  if (D.pics !== undefined) { setPics('deck', !pics('deck')); drawDeck(); }
  if (D.type !== undefined) { state.type = D.type; drawDeck(); $(`#deck [data-type="${D.type}"]`).focus({ preventScroll: true }); }
});
// In a deck, whether picking a card type hides everything else. Off unless the player turns it on.
const typeOnly = () => localStorage.getItem('cdb:type-only') === '1';
$('#deck').addEventListener('change', e => {
  if (e.target.id !== 'type-only') return;
  try { localStorage.setItem('cdb:type-only', e.target.checked ? '1' : '0'); } catch (err) { /* only a preference */ }
  const y = window.scrollY; drawDeck(); window.scrollTo(0, y); $('#type-only').focus({ preventScroll: true });
});
// Pictures or a list, remembered for each screen.
const pics = where => localStorage.getItem('cdb:pics-' + where) === '1';
const setPics = (where, on) => { try { localStorage.setItem('cdb:pics-' + where, on ? '1' : '0'); } catch (e) { /* only a preference */ } };

// ------------------------------------------------------------ showing a deck

const ORDER = ['Synergy', 'Ramp', 'Card draw', 'Removal', 'Board wipes', 'Protection', 'Win conditions', 'Other', 'Lands'];
const cardRow = (qty, c, why, act) => `<div class="card"><span class="qty${qty === 1 ? ' one' : ''}">${qty}</span><div><button class="name" data-card="${c.i}">${esc(c.n)}</button><span class="why">${esc(why)}</span></div><span class="mana">${mana(c.m)}</span>${act || ''}</div>`;

const LEVEL = { good: 'Good', ok: 'Okay', weak: 'Weak' };
// Owned cards for a weak spot. Each is tried in the deck for real: it is only recommended when the whole score goes up.
function helpers(d, g, c) {
  const tried = d.tried || (d.tried = new Map());
  for (const x of c.add) if (!tried.has(x)) { const next = buildDeck(freeCards(), new Set([...state.include, x.i])); tried.set(x, next.cards.some(e => e.card === x) ? Report.grade(next, Report.plans(next, null)).exact - g.exact : -1); }
  const up = c.add.filter(x => tried.get(x) >= .5), rest = c.add.filter(x => !up.includes(x));
  return (up.length ? `<p class="fix">You own cards that raise the score: ${up.map(x => `<button class="link" data-add="${x.i}">Add ${esc(x.n)}</button>`).join(' ')}</p>` : '') +
    (rest.length ? `<p class="soft small">You also own ${rest.map(cardLink).join(', ')}, but adding ${rest.length === 1 ? 'it' : 'them'} would not make the whole deck better. Tap a name to see why.</p>` : '');
}
const meter = part => `<i class="meter" aria-hidden="true"><i style="width:${Math.round(100 * part)}%"></i></i>`;
function drawPower(d, p, live) {
  const b = p.bracket, over = live && d.target && b.n > d.target;
  return `<div class="panel report" id="power" tabindex="-1"><h3>Power level ${p.level} of 10: ${esc(p.word.toLowerCase())}</h3>
    <p>How strong and fast this deck is next to other decks. The score above is different: it says how well the deck is put together.</p>
    <ul class="parts">${p.parts.map(x => `<li><span>${esc(x.ask)}<span class="soft small">${esc(x.say)}</span></span>${meter(x.part)}</li>`).join('')}</ul>
    <h3>Official bracket ${b.n} of 5: ${esc(b.name)}</h3>
    <ol class="brackets" aria-hidden="true">${[1, 2, 3, 4, 5].map(n => `<li class="${n === b.n ? 'on' : ''}"><b>${n}</b><span>${esc(Report.BRACKETS[n])}</span></li>`).join('')}</ol>
    <p>${b.say ? esc(b.say) + ' ' : ''}${b.turns ? `Players here expect a game to last at least ${b.turns} turns or so.` : 'Anything legal goes here.'}</p>
    ${live ? bracketPick('aim-power') : ''}${over ? `<p class="warn">You asked for bracket ${d.target}, but your commander or cards you chose yourself put it higher.</p>` : ''}
    ${live && d.barred && d.barred.size ? drawBarred(d) : ''}
    ${b.why.length ? `<p>What puts it there:</p><ul class="plain">${b.why.map(w => `<li>${esc(w.text)}<br>${w.cards.map(cardLink).join(', ')}</li>`).join('')}</ul>${live ? `<p class="soft small">${over ? 'Tap a card, then “Swap out”, to bring it down.' : 'Playing with a more casual group? Pick a lower bracket above.'}</p>` : ''}` : ''}
    <p class="soft small">Brackets are Wizards’ own scale, using the rules from December 14, 2026. The app checks what it can count, so tell your group what your deck does. The 1 to 10 level is this app’s own estimate, and other apps may give a different number.</p></div>`;
}
// Owned cards that stayed out because of the chosen bracket.
function drawBarred(d) {
  const ci = Engine.identity(d.commanders), own = freeCards(), list = [...d.barred.keys()].map(i => Engine.db.byId.get(i)).filter(c => own.get(c.i) > 0 && Engine.inIdentity(c, ci) && c.l === 1).sort((a, b) => (a.r || 1e6) - (b.r || 1e6));
  return list.length ? `<details class="more"><summary><span>${list.length} of your cards left out for this bracket</span></summary><p>${list.map(cardLink).join(', ')}</p><p class="soft small">Tap one to see why. You can still add it yourself.</p></details>` : '';
}
function drawReport(d, g, live) {
  // Weak and okay checks are open, with the most points to gain first.
  return `<div class="panel report" id="score" tabindex="-1"><p>${esc(g.line)}${live && g.done && g.score < 85 ? ` This is the best mix the app found in your collection${d.target ? ` for bracket ${d.target}` : ''}, so new cards are the main way up.` : ''}</p>
    <ul class="checks">${[...g.checks].sort((a, b) => (a.level === 'good') - (b.level === 'good') || (b.max - b.exact) - (a.max - a.exact)).map(c => `<li><details ${c.level === 'good' ? '' : 'open'}><summary><span class="mark ${c.level}">${LEVEL[c.level]}</span><span>${esc(c.ask)}<span class="soft small">${c.points} of ${c.max} points</span>${meter(c.exact / c.max)}</span></summary><p>${esc(c.say)}</p>${live && c.add.length ? helpers(d, g, c) : live && c.none ? '<p class="soft small">You don’t own any more cards for this in these colors.</p>' : ''}</details></li>`).join('')}</ul>
    <p class="soft small">The score adds up the points above. It judges the card list, so it can’t tell how well you’ll do in a real game.</p></div>`;
}
// A saved deck stays as it was. When the collection can do better by now, this says so.
function drawBetter(d, g) {
  const r = state.saved; if (!state.owned.size) return '';
  const next = Report.build({ commanders: d.commanders, owned: freeCards(r.id), held: heldCards(r.id), freeBasics: r.freeBasics, exclude: new Set(r.exclude), include: new Set(r.include), themesOff: new Set(r.themesOff) }, r.bracket), g2 = Report.grade(next, Report.plans(next, null));
  if (!g2.done || (g.done && g2.score <= g.score)) return '';
  const had = new Set(d.cards.map(e => e.card.i)), came = next.cards.filter(e => !had.has(e.card.i) && !e.card.basic);
  return `<div class="panel better"><p><strong>Your cards can make this deck better now: ${g.done ? `${g.score} to ${g2.score}` : `${g2.score}`} out of 100.</strong></p>${came.length ? `<p class="small">New in it: ${came.slice(0, 5).map(e => cardLink(e.card)).join(', ')}${came.length > 5 ? ` and ${came.length - 5} more` : ''}.</p>` : ''}<div class="row"><button class="primary" data-upgrade>Update the deck</button></div></div>`;
}
// Cards the player doesn't own yet that would finish or improve this deck.
function drawWants(d) {
  const short = d.check.total < 100;
  return `<details class="panel" id="wants" ${short ? 'open' : ''}><summary>${short ? 'Cards that would finish this deck' : 'Cards worth getting'}</summary><div id="wants-in"><p class="soft">Looking for cards…</p></div></details>`;
}
function fillWants() {
  const box = $('#wants-in'), d = state.deck; if (!box || box.dataset.done || !$('#wants').open) return;
  box.dataset.done = '1';
  setTimeout(() => { // lets the page show first, since this looks through thousands of cards
    if (!document.body.contains(box) || state.deck !== d) return;
    const list = d.wants(), short = d.check.total < 100, before = state.grade;
    if (!list.length) { box.innerHTML = `<p>${short ? 'Only basic lands are missing. The list above says which.' : 'No card was found that would clearly help.'}</p>`; return; }
    // Builds the deck again as if these cards were owned, to give the real difference.
    const owned = new Map(freeCards()), include = new Set(state.include); for (const x of list) { owned.set(x.card.i, 1); include.add(x.card.i); }
    const next = buildDeck(owned, include), g = Report.grade(next, Report.plans(next, null));
    const say = short ? (g.done ? `With ${list.length === 1 ? 'this card' : `these ${list.length} cards`}, the deck would be complete and score ${g.score} out of 100.` : 'These would fill the spells. You would still need the lands listed above.')
      : g.score > before.score ? `With all ${list.length}, this deck would go from ${before.score} to ${g.score} out of 100.` : 'These suit the deck, but would not raise the score by much.';
    const row = x => cardRow('', x.card, x.why, '');
    const lead = d.commanders.filter(c => !state.owned.get(c.i)).map(c => c.n).join(' and ');
    box.innerHTML = `<p>${esc(say)}${lead ? ` You also need the commander, ${esc(lead)}.` : ''}</p><p class="soft small">These are cards you don’t own. This app doesn’t know prices, so check before you buy.</p>${list.slice(0, 10).map(row).join('')}${list.length > 10 ? `<details class="more"><summary>${list.length - 10} more cards</summary>${list.slice(10).map(row).join('')}</details>` : ''}<div class="row"><button data-copy-wants>Copy this list</button></div>`;
  }, 60);
}
// Commanders this collection can take further than the current one.
function drawCloser(d) {
  const all = [...state.owned.keys()].map(id => Engine.db.byId.get(id)).filter(c => c && Engine.canCommand(c) && !d.commanders.includes(c)), far = Engine.reach(all, freeCards(''), $('#free-basics').checked);
  const held = heldCards(''), list = all.filter(c => far.get(c) > d.check.total && !held.has(c.i)).sort((a, b) => far.get(b) - far.get(a) || (a.r || 1e6) - (b.r || 1e6)).slice(0, 3);
  return list.length ? `<div class="panel"><h3 class="tight">Commanders you’re closer to finishing</h3><div class="pics">${list.map(c => `<button class="pic" data-pick="${c.i}" aria-label="Build with ${esc(c.n)}"><span>${esc(c.n)}</span><img src="${image(c)}" alt="" loading="lazy"><b>${far.get(c)} of 100</b></button>`).join('')}</div></div>` : '';
}
function drawWins(p) {
  const names = b => b.cards.map(x => shortName(x.card)).concat((b.combos || []).map(x => x.pieces.map(shortName).join(' + '))).join(', ');
  const how = (b, i) => `<li><details ${i ? '' : 'open'}><summary><span>${esc(b.title)}<span class="soft small">${esc(names(b))}</span></span></summary><p>${esc(b.how)}</p>
    ${b.cards.length ? `<ul class="plain">${b.cards.map(x => `<li>${cardLink(x.card)}: ${esc(x.how)}</li>`).join('')}</ul>` : ''}
    ${(b.combos || []).map(x => `<p>${x.pieces.map(cardLink).join(' + ')} (${esc(lowerFirst(x.label))}): ${esc(x.how)}${x.after ? ' ' + esc(x.after) : ''}</p>`).join('')}
    <p class="soft small">What stops it: ${esc(lowerFirst(b.stop))}</p></details></li>`;
  return `<div class="panel report"><h3>Main plan: ${esc(lowerFirst(p.main.title))}</h3><p>${esc(p.main.text)}</p>
    ${p.main.cards.length ? `<ul class="plain">${p.main.cards.map(x => `<li>${cardLink(x.card)}: ${esc(x.how)}</li>`).join('')}</ul>` : ''}
    <h4>If that doesn’t work</h4><p>${esc(p.say)}</p>
    ${p.backups.length ? `<p class="soft small">Tap one to see how it works.</p><ol class="plans">${p.backups.map(how).join('')}</ol>` : ''}
    ${p.long.length ? `<details class="long"><summary><span>Long shots, not counted as backups<span class="soft small">${esc(p.long.map(x => shortName(x.card)).join(', '))}</span></span></summary><ul class="plain">${p.long.map(x => `<li>${cardLink(x.card)}: ${esc(x.how)}</li>`).join('')}</ul></details>` : ''}
    ${p.spare.length ? `<h4>Combos you own that aren’t in this deck</h4>${p.spare.slice(0, 4).map(x => `<div class="combo-row"><p>${x.pieces.map(cardLink).join(' + ')} (${esc(lowerFirst(x.label))}): ${esc(x.how)}${x.after ? ' ' + esc(x.after) : ''}</p><button data-addall="${x.add.map(c => c.i).join(' ')}">Add ${x.add.length === 1 ? esc(x.add[0].n) : `these ${x.add.length} cards`}</button></div>`).join('')}` : ''}</div>`;
}
const shortName = c => c.n.split(/,| \/\/ /)[0];
const lowerFirst = s => s[0].toLowerCase() + s.slice(1);

function drawDeck() {
  const d = state.deck, s = d.stats, live = !state.saved, el = $('#deck');
  if (!VIEWS[state.view] || (state.view === 'change' && !live)) state.view = 'report';
  const p = Report.plans(d, live ? freeCards() : null), g = state.grade = Report.grade(d, p), pw = state.power = Report.power(d, p), v = state.view;
  if (d.barred) p.spare = p.spare.filter(x => !(d.target < 4 && x.pieces.length === 2) && !x.add.some(c => d.barred.has(c.i)));
  drawCommander();
  const legal = d.check.legal, other = d.check.problems.filter(x => !/^Has \d+ cards/.test(x) && !(d.missing.length && /^Uses 1 /.test(x) && d.commanders.some(c => x.includes(c.n))));
  const jobs = Object.entries(Engine.ROLES), max = Math.max(1, ...s.curve);
  const held = live ? heldCards() : new Map(), ci = Engine.identity(d.commanders), away = d.check.total < 100 ? [...held.keys()].map(i => Engine.db.byId.get(i)).filter(c => c && !c.basic && c.l === 1 && Engine.inIdentity(c, ci) && !d.commanders.includes(c)).length : 0;
  const both = live ? [] : sharedIn(state.saved.id), label = Stock.names(state.decks);
  const clash = both.length ? `<details class="panel" ${both.length < 6 ? 'open' : ''}><summary>${plural(both.length, 'card')} also in another deck</summary><p class="small">You don’t have enough copies for every deck. Tap a card to take it out of one.</p>${both.map(x => cardRow('', x.card, sharedWhy(x, label), '')).join('')}</details>` : '';
  const cause = live && d.check.total < 100 ? whyShort(d, ci, away) : null;
  const problem = legal ? '' : cause ? `<div class="status short"><strong class="short">${esc(cause.title)}</strong><p>${esc(cause.text)}</p><div class="row">${cause.acts}</div></div>` : `<div class="status short"><strong class="short">${d.check.total === 100 ? (other.length ? 'This deck is not legal' : d.commanders.some(c => held.has(c.i)) ? 'Complete, except that the commander is in another deck' : 'Complete, except that you don’t own the commander') : `Incomplete: ${d.check.total} of 100 cards`}</strong><ul>${d.missing.concat(other, away ? [`${away === 1 ? '1 more of your cards fits' : `${fmt(away)} more of your cards fit`} this deck, but ${away === 1 ? 'it is' : 'they are'} in your other saved decks.`] : []).map(m => `<li>${esc(m)}</li>`).join('')}</ul></div>`;
  const numbers = `<details class="panel"><summary>Show the numbers</summary><div class="facts"><div><h3>What's in it</h3><table>
      <tr><td>Cards that fit the plan</td><td>${s.synergy}</td></tr>
      ${jobs.map(([k, r]) => `<tr><td>${r.label} <span class="soft small">(about ${r.target} is normal)</span></td><td>${s.have[k]}</td></tr>`).join('')}
      <tr><td>Creatures</td><td>${s.creatures}</td></tr><tr><td>Lands</td><td>${s.lands}</td></tr>
      <tr><td>Game Changers <span class="soft small">(cards on the official power list)</span></td><td>${d.changers.length}</td></tr></table>
      <p class="soft small">One card can do several jobs.${d.changers.length ? ' Game Changers: ' + esc(d.changers.join(', ')) + '.' : ''}</p></div>
      <div><h3>Mana costs</h3><div class="curve" role="img" aria-label="Nonland cards by mana value: ${s.curve.slice(1).map((n, i) => `${i ? i + 1 : '0 to 1'}${i === 6 ? ' or more' : ''}: ${n}`).join(', ')}">${s.curve.slice(1).map((n, i) => `<div>${n}<i style="height:${Math.round(90 * n / max)}px"></i>${i === 0 ? '0–1' : i === 6 ? '7+' : i + 1}</div>`).join('')}</div></div></div></details>`;
  const groups = () => {
    const shown = pics('deck'), all = d.cards.map(e => ({ c: e.card, n: e.qty })), type = state.type && all.some(x => x.c.front.includes(state.type)) ? state.type : '', only = typeOnly();
    return `<div class="row between"><span class="soft small">${live ? 'Tap a card to read it, swap it out or keep it.' : 'Tap a card to read it.'}${$('#free-basics').checked && live ? ' Basic lands are assumed, not checked.' : ''}</span><button data-pics>${shown ? 'Show as list' : 'Show pictures'}</button></div>${typeChips(all, type)}<label class="check"><input type="checkbox" id="type-only" ${only ? 'checked' : ''}><span>Show only the type I pick<br><span class="soft small">Off: that type comes first and the rest of the deck stays below.</span></span></label>` +
      (type ? section(typeName(type), d.cards.filter(e => e.card.front.includes(type))) + (only ? '' : '<h2 class="rest">The rest of your deck</h2>') : '') +
      (type && only ? '' : ORDER.map(k => section(k, d.cards.filter(e => e.group === k && !(type && e.card.front.includes(type))))).join(''));
  };
  const section = (k, list) => { const shown = pics('deck'); return list.length ? `<div class="group"><h3>${k} <span class="soft">${list.reduce((a, e) => a + e.qty, 0)}</span></h3>${shown ? `<div class="pics">${list.map(e => picture(e.card, e.qty > 1 ? e.qty : '')).join('')}</div>` : `<div class="cols">${list.map(e => cardRow(e.qty, e.card, e.why, live && !e.card.basic ? `<span class="two-acts"><button class="link drop" data-drop="${e.card.i}" aria-label="Swap out ${esc(e.card.n)}">Swap out</button><button class="link drop" data-${state.include.has(e.card.i) ? 'unkeep' : 'keep'}="${e.card.i}" aria-pressed="${state.include.has(e.card.i)}" aria-label="Keep ${esc(e.card.n)}">${state.include.has(e.card.i) ? 'Kept' : 'Keep'}</button></span>` : '')).join('')}</div>`}</div>` : ''; };
  el.innerHTML = `<div class="subnav" role="group" aria-label="Deck views">${Object.entries(VIEWS).filter(([k]) => live || k !== 'change').map(([k, t]) => `<button class="sub" data-view="${k}" aria-pressed="${k === v}">${t}</button>`).join('')}</div>
    ${v === 'report' ? problem + clash + (live && !g.done ? drawWants(d) + drawCloser(d) : '') + (live ? '' : drawBetter(d, g)) + drawReport(d, g, live) + (g.done ? drawPower(d, pw, live) : '') + (live && g.done ? drawWants(d) : '') + numbers : v === 'wins' ? drawWins(p) : v === 'cards' ? groups() : drawChange()}`;
  if ($('#wants')) { $('#wants').addEventListener('toggle', fillWants); fillWants(); }
}
// Why a new deck found none of the player's own cards to use, and what to do about it. Nothing when it found some.
function whyShort(d, ci, away) {
  const go = (to, text, first) => `<button ${first ? 'class="primary" ' : ''}data-go="${to}">${text}</button>`, phone = Backend.kind === 'phone';
  if (!state.owned.size) return {
    title: phone ? 'No cards are saved in this copy of the app' : 'No cards are saved yet',
    text: `So this deck is only your commander${d.cards.length ? ' and basic lands' : ''}. ${phone ? 'If you added cards before, they may be in another browser or in the home screen app, because each keeps its own. Open the app the way you did then, or restore a backup.' : 'Add your cards or restore a backup, and the deck fills itself in.'}`,
    acts: go('safe', 'Find my cards', true) + go('scanner', 'Scan cards') + go('load', 'Load a list'),
  };
  const fits = [...freeCards().keys()].map(i => Engine.db.byId.get(i)).some(c => c && !c.land && c.l === 1 && Engine.inIdentity(c, ci) && !d.commanders.includes(c));
  if (fits) return null;
  const colors = ci ? `${[...ci].map(x => COLORS[x].toLowerCase()).join(', ')} or colorless` : 'colorless';
  if (away) return {
    title: 'Your cards for this deck are in other saved decks',
    text: `${away === 1 ? '1 card you own fits' : `${fmt(away)} cards you own fit`} this commander, but ${away === 1 ? 'it is' : 'they are'} set aside. Take cards out of a deck, or delete a deck, to use them here.`,
    acts: go('decks', 'See my decks', true) + '<button data-home>Pick another commander</button>',
  };
  return {
    title: 'None of your cards fit this commander',
    text: `You have ${plural(sum(state.owned), 'card')} saved, but this commander can only use ${colors} cards and you have none apart from lands.`,
    acts: '<button class="primary" data-home>Pick another commander</button>' + go('load', 'Add cards'),
  };
}
// Keeping a card changes nothing else in the deck, so it is not built again.
function keep(id, on) {
  on ? state.include.add(id) : state.include.delete(id);
  const c = Engine.db.byId.get(id), y = window.scrollY, was = !state.deck.cards.some(e => e.card.i === id);
  state.deck.unfit = state.deck.unfit.filter(u => u.card.i !== id);
  drawDeck(); saveDraft(); window.scrollTo(0, y);
  notice(on ? `${shortName(c)} will stay in this deck.` : was ? `${shortName(c)} is off your list.` : `${shortName(c)} can be swapped again.`);
}
// What changed after a swap, said in one line.
function rebuildAndSay(text) {
  const before = new Map(state.deck.cards.map(e => [e.card.i, e.card])), y = window.scrollY;
  rebuild(); window.scrollTo(0, y);
  const now = new Set(state.deck.cards.map(e => e.card.i)), came = state.deck.cards.filter(e => !before.has(e.card.i) && !e.card.basic).map(e => e.card), went = [...before.values()].filter(c => !now.has(c.i) && !c.basic);
  notice(text(came.map(shortName).slice(0, 3).join(', '), went.map(shortName).slice(0, 3).join(', ')));
}
function swapOut(id) {
  state.exclude.add(id); state.include.delete(id); const c = Engine.db.byId.get(id);
  rebuildAndSay(came => `${shortName(c)} is out${came ? `, ${came} is in` : ''}. Undo it under “Change it”.`);
}
function addCard(id) {
  if (state.deck.cards.some(e => e.card.i === id)) { keep(id, true); return; }
  state.include.add(id); state.exclude.delete(id);
  rebuildAndSay((came, went) => { const c = Engine.db.byId.get(id), u = state.deck.unfit.find(x => x.card === c); return u ? `${shortName(c)} could not go in. ${u.why}` : `${shortName(c)} is in${went ? `, ${went} ${went.includes(',') ? 'are' : 'is'} out` : ''}.`; });
}
$('#deck').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const D = b.dataset;
  if (D.keep || D.unkeep) { const id = D.keep || D.unkeep; keep(id, !!D.keep); const at = $(`#deck [data-keep="${id}"], #deck [data-unkeep="${id}"]`); if (at) at.focus({ preventScroll: true }); }
  else if (D.copyWants !== undefined) { try { await navigator.clipboard.writeText(state.deck.commanders.filter(c => !state.owned.get(c.i)).concat(state.deck.wants().map(x => x.card)).map(c => '1 ' + c.n).join('\n')); notice('List copied.'); } catch (err) { notice('Copying was blocked by the browser.', true); } }
  else if (D.upgrade !== undefined) $('#again').click();
  else if (D.drop) swapOut(D.drop);
  else if (D.undo) { state.exclude.delete(D.undo); rebuildAndSay(() => `${shortName(Engine.db.byId.get(D.undo))} can be used again.`); }
  else if (D.add) addCard(D.add);
  else if (D.addall) { for (const id of D.addall.split(' ')) { state.include.add(id); state.exclude.delete(id); } rebuildAndSay((came, went) => `${came || 'Those cards'} ${came.includes(',') ? 'are' : 'is'} in${went ? `, ${went} out` : ''}.`); }
});
$('#commander').addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return; const D = b.dataset;
  if (D.act === 'save') {
    const old = state.from && deckById(state.from), rec = record(); if (old) rec.edited = rec.date;
    b.disabled = true;
    if (await saveDecks(old ? state.decks.map(x => x === old ? rec : x) : [rec, ...state.decks])) {
      state.from = rec.id; state.built = state.cards; // the deck was built from these same cards, so it stays as it is
      saveDraft(); drawCommander(); afterDecks(); notice(old ? 'Changes saved.' : 'Deck saved, and its cards are set aside for it. Find it on the Decks tab.');
    } else b.disabled = false;
  } else shareDeck();
});

function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// One place for every way to get the list out of the app.
function shareDeck() {
  const d = $('#share-dialog'), can = !!navigator.share;
  d.innerHTML = `<form method="dialog" class="row between"><h2>Share this deck</h2><button>Close</button></form><div class="stack">${can ? '<button class="primary" data-out="send">Send the list</button>' : ''}<button ${can ? '' : 'class="primary"'} data-out="copy">Copy the list</button><button data-out="txt">Save as a text file</button><button data-out="csv">Save as a spreadsheet, with reasons</button></div><p class="soft small">The list can be pasted into Moxfield, Archidekt or ManaBox.</p>`;
  openDialog(d);
}
$('#share-dialog').addEventListener('click', async e => {
  const b = e.target.closest('[data-out]'); if (!b) return;
  if (b.dataset.out === 'send') { try { await navigator.share({ title: state.deck.commanders.map(shortName).join(' and '), text: Engine.toText(state.deck) }); } catch (err) { if (err.name !== 'AbortError') notice('Sharing didn’t work. Copy the list instead.', true); } }
  else await exportDeck(state.deck, b.dataset.out);
  closeDialog($('#share-dialog'));
});
async function exportDeck(d, how) {
  const name = d.commanders.map(c => c.n.split(/,| \/\/ /)[0]).join(' and ').replace(/[\\/:*?"<>|]/g, '');
  if (how === 'txt') download(name + '.txt', Engine.toText(d), 'text/plain');
  if (how === 'csv') download(name + '.csv', Engine.toCsv(d), 'text/csv');
  if (how === 'copy') {
    const t = Engine.toText(d); let ok = false;
    try { await navigator.clipboard.writeText(t); ok = true; } catch (e) { // phones on a plain http address have no clipboard API
      const a = document.createElement('textarea'); a.value = t; ($('dialog[open]') || document.body).append(a); a.select(); ok = document.execCommand('copy'); a.remove();
    }
    notice(ok ? 'Decklist copied.' : 'Copying was blocked. Save it as a text file instead.', !ok);
  }
}

// ------------------------------------------------------------ saved decks

const sharedWhy = (x, label) => `You own ${x.have}. In ${Stock.yours(x.in, label)}.`;
function drawShared(label) {
  const list = Stock.shared(state.owned, state.decks); if (!list.length) return '';
  const row = x => cardRow('', x.card, sharedWhy(x, label), ''), twins = state.decks.filter((a, i) => state.decks.some((b, k) => k > i && Stock.same(a, b)));
  return `<div class="panel" id="shared"><h3 class="tight">${plural(list.length, 'card')} in more decks than you have copies</h3><p class="small">Your decks were left as they are. To fix one, tap the card and take it out of a deck.${twins.length ? ` Some decks are exact copies, such as ${esc(label.get(twins[0].id))}. Deleting the extra one fixes them all at once.` : ''}</p>${list.slice(0, 5).map(row).join('')}${list.length > 5 ? `<details class="more"><summary><span>${list.length - 5} more</span></summary>${list.slice(5).map(row).join('')}</details>` : ''}</div>`;
}
function drawDecks() {
  if (!Engine.db || $('#decks').hidden) return; // opening the tab draws it
  const label = Stock.names(state.decks);
  const tile = d => {
    const lead = d.commanders.map(i => Engine.db.byId.get(i)).filter(Boolean), n = Stock.size(d), both = sharedIn(d.id).length, name = label.get(d.id), short = Stock.short(d, state.decks);
    let marks = ''; if (lead.length) { const x = savedDeck(d), p = Report.plans(x, null), g = Report.grade(x, p); if (g.done) { const w = Report.power(x, p); marks = `<p class="small"><strong>Score ${g.score}</strong>, power ${w.level} of 10, bracket ${w.bracket.n}</p>`; } }
    return `<li class="panel deck-tile"><button class="pic" data-open="${esc(d.id)}" aria-label="Open ${esc(name)}">${lead[0] ? `<img src="${image(lead[0])}" alt="" loading="lazy">` : ''}</button><div><h3>${esc(name)}</h3>${marks}<p class="soft small">${esc(day(d.date))}, ${n < 100 ? `${n} of 100` : n} cards</p>${short ? `<p class="small warn">${esc(short)}</p>` : ''}${both ? `<p class="small warn">${plural(both, 'card')} also in another deck.</p>` : ''}<div class="row"><button class="primary" data-open="${esc(d.id)}">Open</button><button data-del="${esc(d.id)}" aria-label="Delete ${esc(name)}">Delete</button></div></div></li>`;
  };
  $('#decks').innerHTML = `<h2>Saved decks</h2>${state.decks.length ? `<p class="soft small">Each deck’s cards are set aside for it. Delete a deck to free them.</p>${drawShared(label)}<ul class="deck-tiles">${state.decks.map(tile).join('')}</ul>` : '<div class="panel"><p>No saved decks yet. Build one, then tap “Save deck”.</p><div class="row"><button class="primary" data-tab-go="build">Build a deck</button></div></div>'}`;
}
$('#decks').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.tabGo) { show(b.dataset.tabGo); return; }
  if (b.dataset.del) {
    const d = state.decks.find(x => x.id === b.dataset.del);
    if (!confirm(`Delete the saved deck “${Stock.names(state.decks).get(d.id)}”? Its cards stay in your collection and are free for other decks. This can't be undone.`)) return;
    const done = await saveDecks(state.decks.filter(x => x !== d)); afterDecks(); if (done) notice('Deck deleted. Its cards are free again.');
  } else if (b.dataset.open) openSaved(state.decks.find(x => x.id === b.dataset.open));
});
function savedDeck(r) {
  const get = id => Engine.db.byId.get(id), cmds = r.commanders.map(get).filter(Boolean);
  const d = { commanders: cmds, cards: r.cards.filter(x => get(x[0])).map(([id, qty, group, why]) => ({ card: get(id), qty, group, why })), stats: r.stats, notes: r.notes || [], missing: [], bench: [], unfit: [] };
  d.check = Engine.validate(d, state.owned, { freeBasics: r.freeBasics });
  if (d.check.total < 100) d.missing.push(Stock.short(r, state.decks) || `${plural(100 - d.check.total, 'more card')} needed.`);
  d.changers = cmds.concat(d.cards.map(x => x.card)).filter(c => c.g).map(c => c.n); d.target = r.bracket || 0;
  return d;
}
function openSaved(r) {
  const d = savedDeck(r), cmds = d.commanders;
  Object.assign(state, { cmd: cmds[0], partner: cmds[1] || null, deck: d, saved: r, from: null, view: 'report', type: '' });
  $('#cmd').value = $('#cmd').dataset.picked = cmds[0].n;
  show('build');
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
  showCard(c);
  openDialog(d);
  d.scrollTop = 0;
});
// Owned cards that work with this one: combos first, then shared plans.
function drawGoesWith(c) {
  if (!state.owned.size || c.l !== 1 || c.basic) return '';
  const mine = [...state.owned.keys()].map(id => Engine.db.byId.get(id)).filter(Boolean);
  const combo = Engine.combos(x => x === c || state.owned.has(x.i)).full.filter(x => x.pieces.includes(c)).slice(0, 3), list = Engine.goesWith(c, mine);
  if (!combo.length && !list.length) return '<h3>Your cards that go with it</h3><p class="soft small">None found in your collection.</p>';
  const held = heldCards('');
  return `<h3>Your cards that go with it</h3>${combo.map(x => `<p class="small"><strong>Combo:</strong> ${x.pieces.filter(y => y !== c).map(cardLink).join(' + ')}. ${esc(x.how)}</p>`).join('')}${list.map(x => cardRow('', x.card, x.why + (held.has(x.card.i) ? ' ' + held.get(x.card.i) : ''), '')).join('')}`;
}
// Keep, swap or add a card right from its picture, while a deck is being worked on.
function deckButtons(c) {
  const d = state.deck; if (!d || state.saved || c.basic || d.commanders.includes(c) || outdated()) return '';
  const e = d.cards.find(x => x.card === c), name = d.commanders.map(shortName).join(' and ');
  const say = (head, text) => `<div class="in-deck"><p class="small"><strong>${esc(head)}</strong> ${esc(text)}</p>`, no = e ? '' : state.owned.has(c.i) ? d.whyNot(c) : '';
  if (!e && !no) return '';
  return (e ? say(`In your ${name} deck.`, e.why) : say(`Not in your ${name} deck.`, no)) + deckActs(c, d) + '</div>';
}
function deckActs(c, d) {
  if (d.cards.some(e => e.card === c)) return `<div class="row"><button data-in-deck="${state.include.has(c.i) ? 'unkeep' : 'keep'}">${state.include.has(c.i) ? 'Stop keeping' : 'Keep in deck'}</button><button data-in-deck="drop">Swap out</button></div>`;
  const ci = Engine.identity(d.commanders), other = taker(c);
  return !Engine.cantUse(c, ci, freeCards()) ? '<div class="row"><button data-in-deck="add">Add to this deck</button></div>' : other && !Engine.cantUse(c, ci, state.owned) ? `<div class="row"><button data-in-deck="steal">Take it from ${esc(Stock.names(state.decks).get(other.id))} and add it here</button></div>` : '';
}
// A saved deck, other than the open one, that could give this card up.
const taker = c => { const x = (Stock.uses(state.decks, state.from).get(c.i) || []).find(y => !y.lead); return x && x.deck; };
// The saved deck that is open for changes. Its cards are changed on the Build tab, so the two can't disagree.
const openDeck = () => { const r = state.from && deckById(state.from); return r && (!$('#build').hidden || unsaved(r)) ? r.id : ''; };
// Which saved decks a card is in, with buttons to take it out or move it.
let moving = null; // { card, from } while the list of decks to move to is open
function drawWhere(c) {
  const list = Stock.uses(state.decks).get(c.i) || [], n = state.owned.get(c.i) || 0, left = Math.max(0, n - Stock.used(list)), label = Stock.names(state.decks), busy = openDeck();
  const to = c.basic ? [] : state.decks.filter(r => r.id !== busy && !Stock.cant(r, c));
  if (!list.length && !(left && to.length)) return '';
  const open = moving && moving.card === c.i ? moving.from : null, names = `<div class="stack">${to.map(r => `<button data-move-to="${esc(r.id)}">${esc(label.get(r.id))}</button>`).join('')}<button data-move-stop class="link">Cancel</button></div>`;
  const row = x => `<div class="in-row"><span>${esc(label.get(x.deck.id))}${x.n > 1 ? `, ${x.n} copies` : ''}${x.lead ? '<span class="soft small">It is the commander</span>' : x.deck.id === busy ? '<span class="soft small">Open on the Build tab, so change it there</span>' : ''}</span>${x.lead || c.basic || x.deck.id === busy ? '' : `<button data-take="${esc(x.deck.id)}">Take out</button>${to.length ? `<button data-move="${esc(x.deck.id)}">Move</button>` : ''}`}</div>${open === x.deck.id ? `<p class="small">Move it to which deck?</p>${names}` : ''}`;
  return `<div class="in-deck"><h3 class="tight">${list.length ? 'In your decks' : 'Not in a deck'}</h3>${list.length ? `<p class="soft small">${n ? `You own ${n}. ${left ? `${left} ${left === 1 ? 'is' : 'are'} free for another deck.` : 'None are left for another deck.'}` : 'You don’t own a copy now.'}</p>${list.map(row).join('')}` : ''}${left && to.length ? open === '' ? `<p class="small">Put it in which deck?</p>${names}` : '<div class="row"><button data-move="">Put in a saved deck</button></div>' : ''}</div>`;
}
// Takes a card out of one saved deck, puts it in another, or both. Saved in one go, so it can't end up half done.
async function moveCard(c, from, to) {
  const pool = [...state.owned.keys()].map(id => Engine.db.byId.get(id)).filter(Boolean), label = Stock.names(state.decks), a = from && deckById(from), b = to && deckById(to), next = new Map();
  if ((from && !a) || (to && !b)) return false;
  const out = b ? Stock.makeRoom(b, c, pool) : null, left = a ? 101 - Stock.size(a) : 0;
  const A = `your ${label.get(from)} deck`, B = `your ${label.get(to)} deck`;
  const ask = [b ? `${a ? 'Move' : 'Put'} ${c.n} ${a ? `from ${A} to` : 'in'} ${B}?` : `Take ${c.n} out of ${A}?`, out ? `${out.n} comes out of ${B} to make room.` : '', a && left > 0 ? `That leaves ${A} ${plural(left, 'card')} short.` : ''].filter(Boolean).join('\n\n');
  if (!confirm(ask)) return false;
  if (state.from && (from === state.from || to === state.from)) { state.saved = deckById(state.from); state.from = null; saveDraft(); } // show it as saved, with this change
  if (a) next.set(from, Stock.take(a, c.i, pool, to)); if (b) next.set(to, Stock.put(b, c, pool, out));
  const ok = await saveDecks(state.decks.map(d => next.get(d.id) || d)); afterDecks();
  if (ok) notice(b ? `${shortName(c)} is in ${B} now.${out ? ` ${shortName(out)} came out of it.` : ''}${a && left > 0 ? ` Your ${label.get(from)} deck is ${plural(left, 'card')} short.` : ''}` : `${shortName(c)} is out of ${A}.${left > 0 ? ` That deck is ${plural(left, 'card')} short.` : ''}`);
  return ok;
}
function showCard(c) {
  const d = $('#card-dialog'), n = state.owned.get(c.i) || 0;
  d.dataset.id = c.i;
  d.innerHTML = `<form method="dialog" class="row between"><h2>${esc(c.n)}</h2><button aria-label="Close this card">Close</button></form>
    <img src="${image(c)}" alt="">${deckButtons(c)}<p class="soft small">${esc(c.t)} ${mana(c.m)}</p><p class="rules small">${esc(c.o)}</p>
    <p class="small"><strong>${c.l === 1 ? 'Legal in Commander' : c.l === 2 ? 'Banned in Commander' : 'Not legal in Commander'}</strong></p>
    <div class="row"><span>You own</span><div class="stepper"><button data-own="-1" aria-label="One fewer">−</button><output>${n}</output><button data-own="1" aria-label="One more">+</button></div>${Engine.canCommand(c) ? '<button data-lead>Build a deck with this</button>' : ''}</div><div id="where">${drawWhere(c)}</div>
    ${drawGoesWith(c)}<h3>Official rulings</h3><div id="rulings" class="small"><p class="soft">Loading rulings…</p></div>`;
  rulings(c);
}
const ruled = new Map(); // rulings already loaded, by card
async function rulings(c) {
  let html;
  try {
    if (!ruled.has(c.i)) {
      const r = await fetch(`https://api.scryfall.com/cards/${c.im}/rulings`);
      if (!r.ok) throw new Error('rulings');
      ruled.set(c.i, (await r.json()).data || []);
    }
    const list = ruled.get(c.i);
    html = list.length ? `<ul class="plain">${list.map(x => `<li>${esc(x.comment)} <span class="soft">${esc(new Date(x.published_at + 'T12:00').toLocaleDateString(undefined, { month: 'short', year: 'numeric' }))}</span></li>`).join('')}</ul><p class="soft">Rulings from Scryfall.</p>` : '<p class="soft">This card has no extra rulings. It works the way its text says.</p>';
  } catch (e) { html = '<p>Rulings could not be loaded. They need an internet connection.</p><button data-retry>Try again</button>'; }
  if ($('#card-dialog').dataset.id === c.i && $('#rulings')) $('#rulings').innerHTML = html;
}
$('#card-dialog').addEventListener('click', e => {
  const b = e.target.closest('button'), c = Engine.db.byId.get(e.currentTarget.dataset.id); if (!b || !c) return;
  if (b.dataset.own) {
    const n = (state.owned.get(c.i) || 0) + +b.dataset.own;
    if (n > 0) state.owned.set(c.i, n); else state.owned.delete(c.i);
    b.parentElement.querySelector('output').textContent = Math.max(0, n);
    $('#where').innerHTML = drawWhere(c);
    saveCollection(); afterDecks();
  }
  const D = b.dataset, again = () => { $('#where').innerHTML = drawWhere(c); };
  if (D.move !== undefined) { moving = { card: c.i, from: D.move }; again(); const at = $('#where [data-move-to]'); if (at) at.focus(); }
  if (D.moveStop !== undefined) { moving = null; again(); }
  if (D.take || D.moveTo) { const from = D.take || moving.from, to = D.moveTo || ''; moving = null; moveCard(c, from, to).then(() => { if (e.target.isConnected || $('#card-dialog').open) again(); }); }
  if (b.dataset.lead !== undefined) { e.currentTarget.close(); history.replaceState(null, '', '#build'); show('build'); $('#cmd').value = $('#cmd').dataset.picked = c.n; pickCommander(c); window.scrollTo(0, 0); }
  if (b.dataset.inDeck) {
    const how = b.dataset.inDeck; closeDialog(e.currentTarget);
    if (how === 'steal') moveCard(c, taker(c).id, '').then(ok => { if (ok) addCard(c.i); }); else if (how === 'add') addCard(c.i); else if (how === 'drop') swapOut(c.i); else keep(c.i, how === 'keep');
  }
  if (b.dataset.retry !== undefined) rulings(c);
});

// ------------------------------------------------------------ finding any card

const LOOK = () => ({ colors: new Set(), only: false, own: false, legal: false, cost: '', type: '', job: '', sort: '', set: null });
let look = LOOK(), lookShown = 40, lookIndex = null;
// `skipType` leaves the card type out, so the type buttons can show what each one would give.
function findCards(raw, f, skipType) {
  if (!lookIndex || lookIndex.db !== Engine.db) lookIndex = { db: Engine.db, names: Engine.db.cards.map(c => Engine.norm(c.n)), words: Engine.db.cards.map(c => (c.t + '\n' + c.o).toLowerCase()) };
  const q = Engine.norm(raw), words = raw.trim().toLowerCase().replace(/’/g, "'"), out = [];
  Engine.db.cards.forEach((c, k) => {
    if (!skipType && f.type && !c.front.includes(f.type)) return;
    if (f.set && !f.set.ids.has(c.i)) return;
    if (f.own && !state.owned.has(c.i)) return;
    if (f.legal && c.l !== 1) return;
    if (f.cost !== '' && (c.land || (f.cost === '7' ? c.c < 7 : Math.floor(c.c) !== +f.cost))) return;
    if (f.colors.size && !(!c.ci ? f.colors.has('C') : f.only ? [...c.ci].every(x => f.colors.has(x)) : [...c.ci].some(x => f.colors.has(x)))) return;
    let at = 0;
    if (words.length >= 2) {
      const n = lookIndex.names[k];
      at = !q ? -1 : n === q ? 0 : n.startsWith(q) ? 1 : n.includes(' ' + q) ? 2 : n.includes(q) ? 3 : -1;
      if (at < 0 && words.length >= 3) { const i = lookIndex.words[k].indexOf(words); at = i < 0 ? -1 : i < c.t.length ? 4 : 5; }
      if (at < 0) return;
    }
    if (f.job && !((Engine.roles(c)[f.job] || 0) >= .5)) return;
    out.push({ c, at });
  });
  const played = (a, b) => (a.c.r || 1e6) - (b.c.r || 1e6), lands = (a, b) => a.c.land - b.c.land;
  const by = { '': (a, b) => a.at - b.at || played(a, b), popular: played, name: () => 0, low: (a, b) => lands(a, b) || a.c.c - b.c.c || played(a, b), high: (a, b) => lands(a, b) || b.c.c - a.c.c || played(a, b) }[f.sort];
  return out.sort((a, b) => by(a, b) || a.c.n.localeCompare(b.c.n));
}
const lookOn = () => look.colors.size + [look.only, look.own, look.legal, look.cost, look.job, look.set].filter(Boolean).length;
function drawLookup() {
  if (!Engine.db) return;
  const uses = Stock.uses(state.decks), label = Stock.names(state.decks);
  const raw = $('#look-q').value, typed = raw.trim().length >= 2, all = findCards(raw, look, true), out = look.type ? all.filter(x => x.c.front.includes(look.type)) : all, idle = !typed && !lookOn() && !look.type;
  $('#look-types').innerHTML = typeChips(all.map(x => ({ c: x.c, n: 1 })), look.type);
  $('#look-more > summary').firstElementChild.textContent = lookOn() ? `Filters (${lookOn()} on)` : 'Filters';
  for (const b of document.querySelectorAll('[data-look-color]')) b.setAttribute('aria-pressed', look.colors.has(b.dataset.lookColor));
  $('#l-clear').hidden = !(lookOn() || look.type || look.sort || raw);
  $('#look-count').textContent = idle || !out.length ? '' : `${fmt(out.length)} ${out.length === 1 ? 'card' : 'cards'}${look.set ? ` in ${look.set.name}` : ''}`;
  const near = Engine.norm(raw).length >= 4 && !out.length ? Engine.suggest(raw) : null, filtered = lookOn() || look.type;
  $('#look-list').innerHTML = idle ? '' : out.length ? out.slice(0, lookShown).map(({ c }) => `<div class="table-row"><div><button class="name" data-card="${c.i}">${esc(c.n)}</button><div class="soft small">${esc(c.front)}${c.l === 2 ? ', banned in Commander' : c.l === 0 ? ', not legal in Commander' : ''}${state.owned.has(c.i) ? `, <strong>you own ${fmt(state.owned.get(c.i))}</strong>` : ''}</div>${state.owned.has(c.i) ? whereLine(uses.get(c.i), state.owned.get(c.i), label) : ''}</div><span class="mana">${mana(c.m)}</span></div>`).join('') + (out.length > lookShown ? `<div class="row"><button id="look-next">Show more (${fmt(out.length - lookShown)} left)</button></div>` : '')
    : `<p class="soft">No cards match${filtered ? '. Try removing a filter' : ' that search'}.</p>${near ? `<p>Did you mean ${cardLink(near)}?</p>` : ''}`;
}
const relook = () => { lookShown = 40; drawLookup(); };
let lookTimer; $('#look-q').addEventListener('input', () => { clearTimeout(lookTimer); lookTimer = setTimeout(relook, 120); });

// Sets come from Scryfall when asked for, because the app's own card data has one printing of each card.
// Each list is kept on this device, so it loads at once next time and works offline.
const Sets = {
  list: null, ids: new Map(),
  KINDS: new Set(['expansion', 'core', 'commander', 'masters', 'draft_innovation', 'eternal', 'starter', 'box', 'funny', 'masterpiece', 'duel_deck', 'from_the_vault', 'premium_deck', 'spellbook', 'arsenal', 'planechase', 'archenemy']),
  async kept(key, days, load) {
    const store = typeof caches === 'undefined' ? null : await caches.open('sets-v1').catch(() => null), at = location.origin + '/sets/' + key;
    let old = null; try { const r = store && await store.match(at); old = r ? await r.json() : null; } catch (e) { /* unreadable: load again */ }
    if (old && Date.now() - old.time < days * 864e5) return old.data;
    try { const data = await load(); if (store) await store.put(at, new Response(JSON.stringify({ time: Date.now(), data }))).catch(() => {}); return data; }
    catch (e) { if (old) return old.data; throw e; }
  },
  async get(url) { const r = await fetch(url); if (!r.ok) throw new Error('Scryfall ' + r.status); return r.json(); },
  async all() {
    return Sets.list = Sets.list || await Sets.kept('all', 1, async () => (await Sets.get('https://api.scryfall.com/sets')).data.filter(s => Sets.KINDS.has(s.set_type) && !s.digital && s.card_count).map(s => ({ code: s.code, name: s.name, date: s.released_at || '' })));
  },
  async cards(set) {
    if (Sets.ids.has(set.code)) return Sets.ids.get(set.code);
    const settled = Date.now() - new Date(set.date) > 90 * 864e5; // new sets still gain cards
    const ids = await Sets.kept(set.code, settled ? 365 : 1, async () => {
      const got = new Set(); let url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent('e:' + set.code)}&unique=cards`;
      while (url) {
        const p = await Sets.get(url);
        for (const c of p.data) got.add(c.oracle_id || (c.card_faces && c.card_faces[0].oracle_id));
        url = p.has_more ? p.next_page : ''; if (url) await new Promise(r => setTimeout(r, 120)); // Scryfall asks apps to go gently
      }
      return [...got].filter(Boolean);
    });
    const out = new Set(ids); Sets.ids.set(set.code, out); return out;
  },
  match(list, q) {
    const n = Engine.norm(q), today = new Date().toISOString().slice(0, 10);
    if (!n) return list.filter(s => s.date <= today && /./.test(s.date)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
    const rank = s => { const m = Engine.norm(s.name); return s.code === n || m === n ? 0 : m.startsWith(n) ? 1 : m.includes(' ' + n) ? 2 : m.includes(n) ? 3 : 9; };
    return list.map(s => ({ s, r: rank(s) })).filter(x => x.r < 9).sort((a, b) => a.r - b.r || b.s.date.localeCompare(a.s.date)).slice(0, 8).map(x => x.s);
  },
};
const setMsg = (text, retry) => { $('#l-set-msg').innerHTML = esc(text) + (retry ? ' <button type="button" class="link" id="l-set-retry">Try again</button>' : ''); };
let setAsk = 0; // only the newest request may change the screen
async function drawSets() {
  if (look.set) { $('#l-sets').innerHTML = `<button type="button" data-unset aria-pressed="true" aria-label="Remove the set ${esc(look.set.name)}">${esc(look.set.name)} <b>×</b></button>`; return; }
  const ask = ++setAsk; if (!Sets.list) setMsg('Loading sets…');
  let list; try { list = await Sets.all(); } catch (e) { if (ask === setAsk) { $('#l-sets').innerHTML = ''; setMsg('Sets could not be loaded. They need an internet connection the first time.', 'list'); } return; }
  if (ask !== setAsk || look.set) return;
  const q = $('#l-set').value, hits = Sets.match(list, q);
  setMsg(hits.length ? (q.trim() ? '' : 'Newest sets. Type a name to find others.') : 'No set by that name.');
  $('#l-sets').innerHTML = hits.map(s => `<button type="button" data-set="${esc(s.code)}">${esc(s.name)} <b>${esc(s.date.slice(0, 4))}</b></button>`).join('');
}
let wantSet = null;
async function pickSet(code) {
  const s = Sets.list.find(x => x.code === code); if (!s) return;
  const ask = ++setAsk; wantSet = code; setMsg(`Loading ${s.name}…`);
  try {
    const ids = await Sets.cards(s); if (ask !== setAsk) return;
    look.set = { code, name: s.name, ids }; wantSet = null; $('#l-set').value = ''; setMsg(''); drawSets(); relook();
  } catch (e) { if (ask === setAsk) setMsg(`${s.name} could not be loaded. It needs an internet connection the first time.`, 'set'); }
}
$('#look-more').addEventListener('toggle', e => { if (e.target.open && !Sets.list) drawSets(); });
$('#l-set').addEventListener('input', () => { if (look.set) { look.set = null; relook(); } wantSet = null; drawSets(); });
$('#l-job').innerHTML = $('#f-job').innerHTML;
$('#look-filters').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const D = b.dataset;
  if (D.type !== undefined) { look.type = D.type; relook(); $(`#look-types [data-type="${D.type}"]`).focus({ preventScroll: true }); }
  else if (D.lookColor) { look.colors.has(D.lookColor) ? look.colors.delete(D.lookColor) : look.colors.add(D.lookColor); relook(); }
  else if (D.set) pickSet(D.set);
  else if (D.unset !== undefined) { look.set = null; drawSets(); relook(); }
  else if (b.id === 'l-set-retry') wantSet ? pickSet(wantSet) : drawSets();
  else if (b.id === 'l-clear') { look = LOOK(); setAsk++; wantSet = null; $('#look-q').value = $('#l-set').value = ''; for (const s of ['cost', 'job', 'sort']) $('#l-' + s).value = ''; for (const s of ['only', 'own', 'legal']) $('#l-' + s).checked = false; if ($('#look-more').open) drawSets(); relook(); $('#look-q').focus({ preventScroll: true }); }
});
$('#look-filters').addEventListener('change', e => {
  const k = e.target.id.slice(2); if (!e.target.id.startsWith('l-') || k === 'set') return;
  look[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; relook();
});
$('#look-list').addEventListener('click', e => { if (e.target.id === 'look-next') { lookShown += 100; drawLookup(); } });

// ------------------------------------------------------------ start

async function loadCards() { Engine.load(await Backend.cards()); }
(async () => {
  // The scanner and life counter load after this file, so wait for them: on a slow first visit the card data can arrive sooner.
  if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
  $('#free-basics').checked = localStorage.getItem('freeBasics') !== ''; // on until someone turns it off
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
    notice(''); openDraft(); goTab();
    if (Backend.onChange) Backend.onChange(() => loadAll());
    if (Backend.safety) { state.safety = await Backend.safety(); drawSafe(); if (!state.safety.works) notice('This browser is not saving anything, so your cards will be gone when you close it. Open the app in a normal Safari or Chrome window.', true); }
  } catch (e) { console.error(e); notice(Backend.loadFailed, true); }
})();
