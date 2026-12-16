// =========================================================
// Canvas controls: theme mode (light / dark / both) + zoom.
// Screens are plain HTML in index.html — this file only
// arranges them, it never changes their content.
// =========================================================

const canvas = document.getElementById('canvas');
const modeButtons = document.querySelectorAll('.segmented button[data-mode]');
const zoomInput = document.getElementById('zoom');
const zoomValue = document.getElementById('zoomValue');

// Wrap each screen once: label on top, phones row underneath.
// The original phone is kept as the "source"; in "both" mode a
// dark clone is added next to it.
document.querySelectorAll('.screen').forEach((screen) => {
  const phone = screen.querySelector('.phone');
  const label = document.createElement('div');
  label.className = 'screen__label';
  label.textContent = screen.dataset.name || 'Untitled';

  // Screens marked data-animated get a Replay button
  if (screen.hasAttribute('data-animated')) {
    const replay = document.createElement('button');
    replay.className = 'replay-btn';
    replay.textContent = '↻ Replay';
    replay.addEventListener('click', () => {
      // Swapping in a fresh copy restarts every CSS animation inside
      screen.querySelectorAll('.phone .app').forEach((app) => app.replaceWith(app.cloneNode(true)));
    });
    label.appendChild(replay);
  }

  const row = document.createElement('div');
  row.className = 'screen__phones';
  row.appendChild(phone);

  screen.append(label, row);
});

function setMode(mode, fromSystem) {
  if (!fromSystem) localStorage.removeItem('theme-pref');   // a direct Light/Dark/Both choice ends "System"
  document.querySelectorAll('.phone[data-clone]').forEach((el) => el.remove());

  document.querySelectorAll('.screen__phones').forEach((row) => {
    const phone = row.querySelector('.phone');
    if (mode === 'both') {
      phone.dataset.theme = 'light';
      const clone = phone.cloneNode(true);
      clone.dataset.theme = 'dark';
      clone.dataset.clone = '';
      row.appendChild(clone);
    } else {
      phone.dataset.theme = mode;
    }
  });
  document.querySelectorAll('.phone').forEach(themePaint);

  modeButtons.forEach((b) => b.classList.toggle('is-active', b.dataset.mode === mode));
  localStorage.setItem('design-mode', mode);
}

function setZoom(value) {
  document.documentElement.style.setProperty('--zoom', value / 100);
  zoomValue.textContent = `${value}%`;
  zoomInput.value = value;
  localStorage.setItem('design-zoom', value);
}

modeButtons.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
zoomInput.addEventListener('input', (e) => setZoom(e.target.value));

// Keyboard shortcuts: L = light, D = dark, B = both
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea')) return;
  const map = { l: 'light', d: 'dark', b: 'both' };
  if (map[e.key.toLowerCase()]) setMode(map[e.key.toLowerCase()]);
});

const sysDark = window.matchMedia('(prefers-color-scheme: dark)');
if (localStorage.getItem('theme-pref') === 'system') setMode(sysDark.matches ? 'dark' : 'light', true);
else setMode(localStorage.getItem('design-mode') || 'light');
setZoom(localStorage.getItem('design-zoom') || 80);

// ---------------------------------------------------------
// Draggable bottom sheets. Uses event delegation so the dark
// clones made in "Both" mode work too. Drag the handle to
// stretch; release snaps to peek / half / full. Tap toggles.
// ---------------------------------------------------------
const SHEET_EXPANDED_AT = 400; // px: above this the cards stack vertically

document.addEventListener('pointerdown', (e) => {
  const grab = e.target.closest('.sheet__grab');
  if (!grab) return;
  e.preventDefault();

  const sheet = grab.closest('.sheet');
  const phone = sheet.closest('.phone');
  const peek = +sheet.dataset.peek || +(sheet.dataset.peek = sheet.offsetHeight);
  const full = phone.offsetHeight - 54;            // stop under the status bar
  const detents = [peek, Math.round((peek + full) / 2), full];

  // The canvas is CSS-zoomed: convert screen px to phone px
  let scale = phone.getBoundingClientRect().height / phone.offsetHeight;
  if (Math.abs(scale - 1) < 0.01) scale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--zoom')) || 1;

  const startY = e.clientY;
  const startH = sheet.offsetHeight;
  let moved = false;

  sheet.classList.add('is-dragging');
  grab.setPointerCapture(e.pointerId);

  const setHeight = (h) => {
    sheet.style.height = `${h}px`;
    sheet.classList.toggle('is-expanded', h > SHEET_EXPANDED_AT);
    if (h <= SHEET_EXPANDED_AT) sheet.querySelector('.sheet__body').scrollTop = 0;
  };

  const onMove = (ev) => {
    const dy = (startY - ev.clientY) / scale;
    if (Math.abs(dy) > 4) moved = true;
    // rubber-band a little past the ends
    let h = startH + dy;
    if (h > full) h = full + (h - full) * 0.2;
    if (h < peek) h = peek - (peek - h) * 0.2;
    setHeight(h);
  };

  const onUp = () => {
    grab.removeEventListener('pointermove', onMove);
    grab.removeEventListener('pointerup', onUp);
    grab.removeEventListener('pointercancel', onUp);
    sheet.classList.remove('is-dragging');

    const h = sheet.offsetHeight;
    let target;
    if (!moved) {
      target = h > peek + 10 ? peek : full;          // tap: open fully / close
    } else {
      const dir = Math.sign(h - startH);              // bias towards drag direction
      target = detents.reduce((best, d) =>
        Math.abs(d - h - dir * 40) < Math.abs(best - h - dir * 40) ? d : best);
    }
    setHeight(target);
  };

  grab.addEventListener('pointermove', onMove);
  grab.addEventListener('pointerup', onUp);
  grab.addEventListener('pointercancel', onUp);
});

// ---------------------------------------------------------
// Option pickers: a radio on every design in an "options"
// row. Picking one copies that design into the Home sheet
// (light + dark), and the choice is remembered.
// ---------------------------------------------------------
const PICK_TARGETS = { wallet: '.sheet__wallet', charger: '.sheet__list' };
// whole-page designs: the picked option replaces these screens (their state classes stay)
const PAGE_PICKS = { refer: ['Refer & Earn', 'Refer & Earn · Copied', 'Refer & Earn · Share'], connecting: ['Connecting'], live: ['Charging', 'Charging · By time', 'Charging · By units', 'Charging · With SOC', 'Charging · Low battery', 'Charging · Details'] };
const KEEP_STATE = ['is-nosoc', 'is-details', 'is-copied', 'is-toast', 'is-share-open'];
const DOCK_CLEARANCE = 122; // handle + gap + dock + bottom margin

const DOCK_SPACE = 98;      // dock (64) + its bottom offset (22) + 12px gap above it

function fitSheet(sheet) {
  const first = sheet.querySelector('.sheet__list > *');
  const tripCard = sheet.querySelector('.trip-card');   // Trip Planner: first upcoming trip fully visible
  if (!first && !tripCard) return;
  const peek = first
    ? first.offsetHeight + DOCK_CLEARANCE
    : tripCard.offsetTop + tripCard.offsetHeight + DOCK_SPACE;   // offsetTop is measured from the sheet
  sheet.dataset.peek = peek;
  if (!sheet.classList.contains('is-expanded')) sheet.style.height = `${peek}px`;
}

// Copy the design of one option screen into every target under root
function copyPick(group, screen, root = document) {
  if (PAGE_PICKS[group]) {
    if (root !== document) return;                        // navigated phones are cloned from the updated pages
    const src = screen.querySelector('.phone');
    PAGE_PICKS[group].forEach((name) => document.querySelectorAll(`.screen[data-name="${name}"] .phone`).forEach((phone) => {
      const keep = KEEP_STATE.filter((c) => phone.classList.contains(c));
      phone.className = src.className;
      phone.classList.remove(...KEEP_STATE);              // each screen keeps its own state, not the tile's
      phone.classList.add(...keep);
      phone.replaceChildren(...[...src.childNodes].map((n) => n.cloneNode(true)));
      queueMicrotask(() => {                              // runs once the rest of the script has loaded
        if (group !== 'refer') chgPrep(phone);
        if (!phone.dataset.clone && typeof pages !== 'undefined' && name in pages) pages[name] = phone.cloneNode(true);
      });
    }));
    return;
  }
  const cards = [...screen.querySelector('.phone').querySelectorAll('.snippet > :not(svg)')];
  root.querySelectorAll(PICK_TARGETS[group]).forEach((target) => {
    target.replaceChildren(...cards.map((c) => c.cloneNode(true)));
    if (group === 'charger') fitSheet(target.closest('.sheet'));
  });
}

function applyPick(group, screen) {
  copyPick(group, screen);
  screen.closest('.flow').querySelectorAll('.screen').forEach((s) => s.classList.toggle('is-picked', s === screen));
  screen.querySelector('.pick').checked = true;
  localStorage.setItem(`pick-${group}`, screen.dataset.name);
}

document.querySelectorAll('.flow[data-option-group]').forEach((flow) => {
  const group = flow.dataset.optionGroup;
  const screens = [...flow.querySelectorAll('.screen')];
  screens.forEach((screen) => {
    const label = screen.querySelector('.screen__label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.className = 'pick';
    radio.name = `pick-${group}`;
    radio.setAttribute('aria-label', `Use ${screen.dataset.name}`);
    label.prepend(radio);
    label.addEventListener('click', () => applyPick(group, screen));
  });
  const fallback = screens.find((s) => s.hasAttribute('data-default')) || screens[0];
  // A new default in the HTML wins over an older saved pick
  if (localStorage.getItem(`pick-${group}-default`) !== fallback.dataset.name) {
    localStorage.removeItem(`pick-${group}`);
    localStorage.setItem(`pick-${group}-default`, fallback.dataset.name);
  }
  const saved = screens.find((s) => s.dataset.name === localStorage.getItem(`pick-${group}`));
  applyPick(group, saved || fallback);
});

// Promo carousel: keep the page dots in step with the scroll position
document.addEventListener('scroll', (e) => {
  const rail = e.target;
  if (!(rail instanceof Element) || !rail.matches('.promo-rail')) return;
  const i = Math.round(rail.scrollLeft / (rail.firstElementChild.offsetWidth + 8));
  rail.nextElementSibling.querySelectorAll('i').forEach((d, n) => d.classList.toggle('is-active', n === i));
}, true);

// ---------------------------------------------------------
// In-phone navigation: tapping the tab bar, "See all" or the
// My Trips tabs swaps the phone to that page in place (no new
// rows). Pages are snapshots of their screens on the canvas.
// ---------------------------------------------------------
document.querySelectorAll('.sheet--trips').forEach(fitSheet);

// More menu: add it (and the close button for the More tab) to every phone with a tab bar
const moreTpl = document.getElementById('more-menu');
document.querySelectorAll('.phone').forEach((phone) => {
  const dock = phone.querySelector('.dock');
  if (!dock || phone.querySelector('.more-menu')) return;
  dock.before(moreTpl.content.cloneNode(true));
  dock.lastElementChild.insertAdjacentHTML('beforeend',
    '<span class="dock__x"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></span>');
  if (phone.closest('[data-menu-open]')) phone.classList.add('is-menu-open');
});

// ---------------------------------------------------------
// Search (mock data) — renders recents when empty, live results while typing
// ---------------------------------------------------------
const SEARCH_CHARGERS = [
  { name: 'MP Krishna Mansion', type: 'DC · 60 kW', addr: '1st Cross, KHB Colony, Koramangala', dist: '1.4 km', busy: false },
  { name: 'Koramangala 5th Block', type: 'AC · 7.4 kW', addr: '80 Feet Rd, Koramangala', dist: '2.1 km', busy: true },
  { name: 'Forum Mall', type: 'DC · 30 kW', addr: 'Hosur Rd, Koramangala', dist: '2.8 km', busy: false },
  { name: 'HSR Sector 2', type: 'AC · 7.4 kW', addr: '27th Main, HSR Layout', dist: '3.2 km', busy: false },
  { name: 'Sarjapur Rd', type: 'DC · 60 kW', addr: 'Sarjapur Main Rd, Bellandur', dist: '4.0 km', busy: false },
  { name: 'Indiranagar 100ft Rd', type: 'DC · 30 kW', addr: '100 Feet Rd, Indiranagar', dist: '6.5 km', busy: true },
  { name: 'ITPL Whitefield', type: 'AC · 7.4 kW', addr: 'ITPL Main Rd, Whitefield', dist: '11.2 km', busy: false },
  { name: 'Electronic City Phase 1', type: 'DC · 60 kW', addr: 'Hosur Rd, Electronic City', dist: '14.8 km', busy: false },
];
const SEARCH_AREAS = ['Koramangala', 'HSR Layout', 'Indiranagar', 'Bellandur', 'Whitefield', 'Electronic City'];
const SEARCH_RECENTS = ['HSR Layout', 'Sarjapur Rd', 'Indiranagar'];
const SVG = {
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.5 2"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>',
  fill: '<svg class="srch-row__arrow" viewBox="0 0 20 20"><path d="M14.5 14.5 6 6M6 12V6h6"/></svg>',
  none: '<svg viewBox="0 0 20 20"><circle cx="9" cy="9" r="5.5"/><path d="m13 13 3.5 3.5"/></svg>',
};
const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mark = (text, q) => {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  return i < 0 ? esc(text) : esc(text.slice(0, i)) + '<b>' + esc(text.slice(i, i + q.length)) + '</b>' + esc(text.slice(i + q.length));
};
const charger = (c, q) => `
  <button class="srch-row" data-go>
    <span class="srch-row__icon txn__icon txn__icon--charge"></span>
    <span class="srch-row__text"><p class="srch-row__name">${mark(c.name, q)}</p><p class="srch-row__meta">${c.type} · ${mark(c.addr, q)}</p></span>
    <span class="srch-row__side"><span class="srch-row__dist">${c.dist}</span><span class="srch-row__status${c.busy ? ' is-busy' : ''}">${c.busy ? 'Busy' : 'Available'}</span></span>
  </button>`;

function renderSearch(phone) {
  const input = phone.querySelector('.srch-input');
  const body = phone.querySelector('.srch-body');
  if (!input || !body) return;
  const q = input.value.trim();
  phone.classList.toggle('has-query', q.length > 0);
  const city = phone.dataset.city || 'Bengaluru';
  input.placeholder = `Search in ${city === 'Near me' ? 'your area' : city}`;
  if (!q) {
    body.innerHTML = `
      <p class="srch-section__title">Recent searches</p>
      ${SEARCH_RECENTS.map((r) => `<button class="srch-row" data-fill="${esc(r)}"><span class="srch-row__icon srch-row__icon--round">${SVG.clock}</span><span class="srch-row__text"><p class="srch-row__name">${esc(r)}</p></span>${SVG.fill}</button>`).join('')}
      <p class="srch-section__title">Popular areas</p>
      <div class="srch-chips">${SEARCH_AREAS.map((a) => `<button class="srch-chip" data-fill="${esc(a)}">${esc(a)}</button>`).join('')}</div>`;
    return;
  }
  const ql = q.toLowerCase();
  const areas = SEARCH_AREAS.filter((a) => a.toLowerCase().includes(ql)).slice(0, 2);
  const chargers = SEARCH_CHARGERS.filter((c) => (c.name + ' ' + c.addr).toLowerCase().includes(ql));
  if (!areas.length && !chargers.length) {
    body.innerHTML = `<div class="srch-empty"><div class="srch-empty__icon">${SVG.none}</div><p class="srch-empty__title">No chargers found</p><p class="srch-empty__sub">Nothing matches “${esc(q)}”. Try an area or charger name.</p></div>`;
    return;
  }
  body.innerHTML =
    (areas.length ? `<p class="srch-section__title">Areas</p>` + areas.map((a) => `<button class="srch-row" data-go><span class="srch-row__icon srch-row__icon--round">${SVG.pin}</span><span class="srch-row__text"><p class="srch-row__name">${mark(a, q)}</p><p class="srch-row__meta">Area · Bengaluru</p></span></button>`).join('') : '') +
    (chargers.length ? `<p class="srch-section__title">${chargers.length} charger${chargers.length > 1 ? 's' : ''}</p>` + chargers.map((c) => charger(c, q)).join('') : '');
}
document.querySelectorAll('.phone--search').forEach(renderSearch);
document.addEventListener('input', (e) => {
  if (e.target.matches('.srch-input')) renderSearch(e.target.closest('.phone'));
});

// Location: the picked city shows in the search pill, the menu and the search placeholder
function applyCity(phone) {
  const city = phone.dataset.city;
  if (!city) return;
  const name = phone.querySelector('.search-loc__name');
  if (name) name.textContent = city;
  phone.querySelectorAll('.loc-item').forEach((i) => i.classList.toggle('is-selected', i.dataset.city === city));
}
document.querySelectorAll('.phone').forEach((p) => { if (p.closest('[data-loc-open]')) p.classList.add('is-loc-open'); });

// Filter chips: toggle; "All Chargers" when none is on; "Clear all" resets (sheet too); "More" opens the Filters sheet
document.addEventListener('click', (e) => {
  const chip = e.target.closest('.map-chip');
  if (!chip) return;
  const phone = chip.closest('.phone');
  if (chip.classList.contains('map-chip--more')) { syncSheet(phone); return phone.classList.add('is-filter-open'); }
  const chips = [...chip.parentElement.children];
  const all = chips[0], clear = chips[chips.length - 1];
  const toggles = chips.filter((c) => c !== all && c !== clear && !c.classList.contains('map-chip--more'));
  if (chip === clear || chip === all) {
    toggles.forEach((c) => c.classList.remove('is-active'));
    resetSheet(phone);
  } else chip.classList.toggle('is-active');
  syncSheet(phone);
  updateMore(phone);
});

// ---------------------------------------------------------
// Filters sheet (opens from the "More" chip). Mock counts.
// Available / CCS-2 / Type 7 mirror the quick chips on the map.
// ---------------------------------------------------------
const filterTpl = document.getElementById('filter-sheet');
document.querySelectorAll('.phone').forEach((phone) => {
  if (!phone.querySelector('.map-chips') || phone.querySelector('.flt-sheet')) return;
  phone.querySelector('.dock').after(filterTpl.content.cloneNode(true));
  if (phone.closest('[data-filter-open]')) phone.classList.add('is-filter-open');
});
const MIRROR = { 'Available': '.flt-available', 'CCS-2': '[data-pick="CCS-2"]', 'Type - 7': '[data-pick="Type 7"]' };
const quickChips = (phone) => [...phone.querySelectorAll('.map-chip')].filter((c) => MIRROR[c.textContent.trim()]);
const sheetActive = (phone) => [
  ...phone.querySelectorAll('.flt-sheet .pf2-toggle.is-on, .flt-sheet .flt-chip.is-on:not([data-one="Any"])'),
];
function updateCount(phone) {
  const n = sheetActive(phone).length;
  const el = phone.querySelector('.flt-n');
  if (el) el.textContent = [48, 31, 22, 16, 12, 9, 7, 5, 4, 3][Math.min(n, 9)];
}
function syncSheet(phone) {            // quick chips → sheet
  if (!phone.querySelector('.flt-sheet')) return;
  quickChips(phone).forEach((c) => {
    const t = phone.querySelector('.flt-sheet ' + MIRROR[c.textContent.trim()]);
    t.classList.toggle('is-on', c.classList.contains('is-active'));
  });
  updateCount(phone);
}
function updateMore(phone) {           // sheet → quick chips + "More · n"
  const sheet = phone.querySelector('.flt-sheet');
  if (!sheet) return;
  quickChips(phone).forEach((c) => c.classList.toggle('is-active', sheet.querySelector(MIRROR[c.textContent.trim()]).classList.contains('is-on')));
  const mirrored = Object.values(MIRROR).map((sel) => sheet.querySelector(sel));
  const extra = sheetActive(phone).filter((el) => !mirrored.includes(el)).length;
  const more = phone.querySelector('.map-chip--more');
  more.classList.toggle('is-active', extra > 0);
  more.querySelector('.map-chip__count').textContent = extra || '';
  const chips = [...phone.querySelectorAll('.map-chip')];
  chips[0].classList.toggle('is-active', !chips.slice(1, -1).some((c) => c.classList.contains('is-active')));
}
function resetSheet(phone) {
  phone.querySelectorAll('.flt-sheet .pf2-toggle').forEach((t) => t.classList.remove('is-on'));
  phone.querySelectorAll('.flt-sheet .flt-chip').forEach((c) => c.classList.toggle('is-on', c.dataset.one === 'Any'));
  updateCount(phone);
}
// Canvas state "Home · Filters": show a few picks so the selected style is visible
document.querySelectorAll('[data-filter-open] .phone').forEach((phone) => {
  ['.flt-available', '[data-pick="DC"]', '[data-pick="CCS-2"]', '[data-one="5 km"]'].forEach((sel) => {
    const el = phone.querySelector('.flt-sheet ' + sel);
    if (el.dataset.one) el.parentElement.querySelectorAll('.flt-chip').forEach((c) => c.classList.remove('is-on'));
    el.classList.add('is-on');
  });
  updateCount(phone);
  updateMore(phone);
});
document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone');
  if (!phone || !e.target.closest('.flt-sheet, .flt-scrim')) return;
  if (e.target.closest('.flt-clear')) return resetSheet(phone);
  if (e.target.closest('.flt-scrim, .flt-close, .flt-apply')) { updateMore(phone); return phone.classList.remove('is-filter-open'); }
  const chip = e.target.closest('.flt-chip');
  if (chip) {
    if (chip.dataset.one) chip.parentElement.querySelectorAll('.flt-chip').forEach((c) => c.classList.toggle('is-on', c === chip));
    else chip.classList.toggle('is-on');
    return updateCount(phone);
  }
  const row = e.target.closest('.flt-row');
  if (row && !e.target.closest('.pf2-toggle')) row.querySelector('.pf2-toggle').classList.toggle('is-on');
  setTimeout(() => updateCount(phone));      // after the toggle switch's own handler
});

// ---------------------------------------------------------
// Booking: date / start time / duration picks (mock), carried to review + success
// ---------------------------------------------------------
const toMin = (t) => { const [, h, m, ap] = t.match(/(\d+):(\d+) (AM|PM)/); return (+h % 12 + (ap === 'PM' ? 12 : 0)) * 60 + +m; };
const fmt = (min) => { const h = Math.floor(min / 60), m = min % 60; return `${(h % 12) || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const optTime = (opt) => opt.firstChild.textContent.trim();
const bkField = (phone, kind) => phone.querySelector(`.bk-field[data-kind="${kind}"]`);
function setSelect(field, opt) {
  field.querySelectorAll('.bk-opt').forEach((o) => o.classList.toggle('is-on', o === opt));
  const sel = field.querySelector('.bk-select');
  sel.querySelector('.bk-select__value').textContent = opt ? optTime(opt) : 'Select';
  sel.classList.toggle('is-set', !!opt);
}
function buildEnds(phone, start, keepMins) {     // end options: 15 – 60 min after the start
  const field = bkField(phone, 'end');
  field.querySelector('.bk-menu').innerHTML = [15, 30, 45, 60]
    .map((m) => `<button class="bk-opt" data-mins="${m}">${fmt(toMin(start) + m)}<em>${m === 60 ? '1 hr' : m + ' min'}</em></button>`).join('');
  field.classList.remove('is-disabled');
  setSelect(field, field.querySelector(`.bk-opt[data-mins="${keepMins}"]`));
}
function bookSummary(phone) {
  const day = phone.querySelector('.bk-day.is-on');
  const s = bkField(phone, 'start')?.querySelector('.bk-opt.is-on');
  const e = bkField(phone, 'end')?.querySelector('.bk-opt.is-on');
  const sum = phone.querySelector('.bk-summary');
  phone.classList.toggle('has-slot', !!(s && e));
  if (!sum) return;
  if (!s) { sum.textContent = 'Pick a start time'; return; }
  if (!e) { sum.textContent = 'Pick an end time'; return; }
  const start = optTime(s), end = optTime(e);
  const mins = toMin(end) - toMin(start);
  const range = start.slice(-2) === end.slice(-2) ? `${start.slice(0, -3)} – ${end}` : `${start} – ${end}`;
  phone.dataset.bk = JSON.stringify({ date: `${day.dataset.label} 2026`, time: range, dur: mins === 60 ? '1 hr' : `${mins} min`,
    start: `${day.dataset.label} at ${start}`, arrive: fmt(toMin(start) + 15),
    idx: [[...day.parentElement.children].indexOf(day), [...s.parentElement.children].indexOf(s), mins] });
  sum.textContent = `${day.dataset.label} · ${range}`;
}
function fillBooking(phone) {          // after navigating: restore picks / show them on review + success
  if (!phone.dataset.bk) return;
  if (pageOf(phone) === 'Booking Details' && phone.dataset.bkDetBack !== 'Home') return;   // opened from the list: keep its own data
  const b = JSON.parse(phone.dataset.bk);
  phone.querySelectorAll('.bk-v-start').forEach((el) => { el.textContent = b.start; });
  phone.querySelectorAll('.bk-v-arrive').forEach((el) => { el.textContent = b.arrive; });
  phone.querySelectorAll('.bk-v-date').forEach((el) => { el.textContent = b.date; });
  phone.querySelectorAll('.bk-v-time').forEach((el) => { el.textContent = b.time; });
  phone.querySelectorAll('.bk-v-dur').forEach((el) => { el.textContent = b.dur; });
  if (phone.querySelector('.bk-days')) {
    [...phone.querySelector('.bk-days').children].forEach((c, k) => c.classList.toggle('is-on', k === b.idx[0]));
    const startOpt = bkField(phone, 'start').querySelectorAll('.bk-opt')[b.idx[1]];
    setSelect(bkField(phone, 'start'), startOpt);
    buildEnds(phone, optTime(startOpt), b.idx[2]);
    bookSummary(phone);
  }
}
// close an open time dropdown when tapping anywhere else
document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone');
  if (!phone) return;
  phone.querySelectorAll('.bk-field.is-open').forEach((f) => { if (!f.contains(e.target)) f.classList.remove('is-open'); });
}, true);


// ================= Charging flow (mock maths) =================
const CHG = { wallet: 420, kw: 18, cap: 50, soc0: 42, rate: 18, fixed: 2, gst: 0.18 };
const PAY_NAMES = { wallet: 'Kazam Wallet', gpay: 'Google Pay', phonepe: 'PhonePe', bhim: 'BHIM UPI', paytm: 'Paytm', whatsapp: 'WhatsApp Pay', cred: 'CRED' };
const PAY_MONO = { gpay: 'G', phonepe: 'Pe', bhim: 'B', paytm: 'P', whatsapp: 'W', cred: 'C' };
const rupee = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
const hrs = (h) => (h < 1 ? `${h * 60} min` : `${Math.floor(h)} hr${h % 1 ? ' 30 min' : ''}`);
const mins = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`);
function chgCalc(d) {
  const mode = d.chgMode || 'amount';
  const room = CHG.cap * (100 - CHG.soc0) / 100;            // kWh until the battery is full
  let units, total;
  if (mode === 'amount') { total = +(d.chgAmount || 250); units = Math.max(0, total / (1 + CHG.gst) - CHG.fixed) / CHG.rate; }
  else {
    units = mode === 'duration' ? Math.min((+(d.chgHours || 1)) * CHG.kw, room) : +(d.chgUnits || 10);
    total = (units * CHG.rate + CHG.fixed) * (1 + CHG.gst);
  }
  total = Math.round(total);
  const cost = Math.round(units * CHG.rate);
  const coupon = d.chgCoupon ? 20 : 0;
  return { mode, units, total, cost, gst: total - cost - CHG.fixed, coupon, pay: total - coupon,
    soc: Math.min(100, Math.round(CHG.soc0 + units / CHG.cap * 100)), mins: Math.round(units / CHG.kw * 60) };
}
function payIcon(el, key) {
  el.innerHTML = key === 'wallet' ? '<span class="brand-mark"></span>' : PAY_MONO[key];
}
function chgRender(phone) {
  if (!phone.querySelector('.chg-tabs')) return;
  const d = phone.dataset, c = chgCalc(d);
  d.chgMode = c.mode;
  if (d.chgBill) phone.classList.toggle('is-bill-open', d.chgBill === '1');
  const q = (sel) => phone.querySelectorAll(sel);
  q('.chg-tabs button').forEach((b) => b.classList.toggle('is-active', b.dataset.mode === c.mode));
  const amt = phone.querySelector('.chg-amount-input');
  if (document.activeElement !== amt) amt.value = d.chgAmount || 250;
  q('.chg-chip[data-amount]').forEach((b) => b.classList.toggle('is-on', b.dataset.amount === String(d.chgAmount || 250)));
  const h = +(d.chgHours || 1);
  phone.querySelector('.chg-dur-value').textContent = hrs(h);
  q('.chg-chip[data-hours]').forEach((b) => b.classList.toggle('is-on', +b.dataset.hours === h));
  q('.chg-step').forEach((b) => { b.disabled = (+b.dataset.step < 0 && h <= 0.5) || (+b.dataset.step > 0 && h >= 6); });
  const u = d.chgUnits || 10;
  phone.querySelector('.chg-range').value = u;
  phone.querySelector('.chg-units-value').textContent = u;
  const set = (sel, v) => q(sel).forEach((el) => { el.textContent = v; });
  set('.chg-v-soc', `${c.soc}%`);
  q('.chg-v-socbar').forEach((el) => { el.style.width = `${c.soc}%`; });
  set('.chg-v-units', `${c.units.toFixed(1)} kWh`);
  set('.chg-v-time', `≈ ${mins(c.mins)} at ${CHG.kw} kW`);
  set('.chg-v-total', rupee(c.total));
  set('.chg-v-cost', rupee(c.cost));
  set('.chg-v-gst', rupee(c.gst));
  set('.chg-v-pay', rupee(c.pay));
  if (d.chgCoupon) d.chgCoupon = '1'; else delete d.chgCoupon;
  phone.querySelector('.chg-coupon__text').textContent = d.chgCoupon ? 'EV20 applied · you save ₹20' : 'Have a discount code?';
  phone.querySelector('.chg-coupon__cta').textContent = d.chgCoupon ? 'Remove' : 'Apply coupon';
  const pay = d.chgPay || 'wallet';
  phone.querySelector('.chg-pay__name').textContent = PAY_NAMES[pay];
  payIcon(phone.querySelector('.chg-pay__icon'), pay);
  phone.classList.toggle('is-low-balance', pay === 'wallet' && c.pay > CHG.wallet);
  d.chgTotal = c.pay;
}
function pmRender(phone) {
  if (!phone.querySelector('.pm-confirm')) return;
  const low = +(phone.dataset.chgTotal || 0) > CHG.wallet;
  phone.classList.toggle('is-low-balance', low);
  let pick = phone.dataset.chgPick ?? phone.dataset.chgPay ?? 'wallet';
  if (low && pick === 'wallet') pick = '';
  phone.querySelectorAll('.pm-row').forEach((r) => r.classList.toggle('is-on', r.dataset.pay === pick));
  phone.classList.toggle('has-pay', !!pick);
}
// ----- live session -----
const clock = (t) => [t / 3600, (t % 3600) / 60, t % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
function chgGoal(d, t, kwh, cost) {          // progress toward the limit picked on Charger Options
  const c = chgCalc(d);
  if (c.mode === 'duration') {
    const h = +(d.chgHours || 1), total = h * 3600;
    return { p: t / total, left: Math.max(0, total - t), goal: `Stops after ${hrs(h)}` };
  }
  if (c.mode === 'units') return { p: kwh / c.units, goal: `Stops at ${c.units} kWh · ${Math.max(0, c.units - kwh).toFixed(1)} kWh to go` };
  return { p: cost / c.total, goal: `Stops at ${rupee(c.total)} · ${rupee(Math.max(0, c.total - cost))} to go` };
}
function chgLive(phone) {
  const d = phone.dataset, t = +(d.chgT || 0);
  const kwh = t / 3600 * CHG.kw;
  const soc = Math.min(100, (+(d.chgSoc0 || CHG.soc0)) + kwh / CHG.cap * 100);
  const cost = (kwh * CHG.rate + CHG.fixed) * (1 + CHG.gst);
  const nosoc = phone.classList.contains('is-nosoc');
  const g = chgGoal(d, t, kwh, cost);
  const prog = Math.min(1, nosoc ? g.p : soc / 100);
  const set = (sel, v) => phone.querySelectorAll(sel).forEach((el) => { el.textContent = v; });
  set('.chg-elapsed', clock(t));
  set('.chg-main', clock(g.left ?? t));                 // by time: count down; otherwise: elapsed
  set('.chg-main-k', g.left !== undefined ? 'Time left' : 'Elapsed');
  set('.chg-goal', g.goal);
  set('.chg-soc', Math.floor(soc));
  const bar = phone.querySelector('.chg-ring__bar');
  if (bar) bar.style.strokeDashoffset = 603 * (1 - prog);
  phone.style.setProperty('--soc', `${(prog * 100).toFixed(1)}%`);
  phone.style.setProperty('--p', prog.toFixed(4));
  const ticks = phone.querySelectorAll('.lv-tick');
  ticks.forEach((tk, k) => tk.classList.toggle('is-on', k < Math.round(prog * ticks.length)));
  const left = Math.max(0, Math.round((80 - soc) / 100 * CHG.cap / CHG.kw * 60));
  set('.chg-eta-text', soc < 20 ? `Low battery · ≈ ${mins(left)} to 80%` : left ? `≈ ${mins(left)} to 80%` : 'Above 80% · charging slows down');
  phone.classList.toggle('is-low', !nosoc && soc < 20);
  set('.chg-cost', rupee(cost));
  set('.chg-usage-v', `${kwh.toFixed(2)} kWh`);
  if (d.chgPay) set('.chg-v-payname', PAY_NAMES[d.chgPay]);
  return prog;
}
setInterval(() => document.querySelectorAll('.phone--live').forEach((p) => {
  if (p.closest('.screen')?.offsetParent === null) return;
  p.dataset.chgT = +(p.dataset.chgT || 0) + 1;
  const prog = chgLive(p);
  if (prog >= 1 && p.classList.contains('is-nosoc') && p.dataset.page === 'Charging') chgStop(p);   // limit reached: session ends
}), 1000);
function chgStop(phone) {
  const d = phone.dataset, t = +(d.chgT || 0);
  const kwh = t / 3600 * CHG.kw;
  const soc0 = +(d.chgSoc0 || CHG.soc0);
  const total = Math.round((kwh * CHG.rate + CHG.fixed) * (1 + CHG.gst));
  const cost = Math.round(kwh * CHG.rate);
  const paid = +(d.chgPaid || 250);
  d.chgDone = JSON.stringify({ units: `${kwh.toFixed(2)} kWh`, dur: mins(Math.max(1, Math.round(t / 60))),
    soc: `${soc0} → ${Math.min(100, Math.floor(soc0 + kwh / CHG.cap * 100))}%`, cost: rupee(cost), gst: rupee(total - cost - CHG.fixed), total: rupee(total),
    refund: rupee(Math.max(0, paid - total)), to: d.chgPay && d.chgPay !== 'wallet' ? `your ${PAY_NAMES[d.chgPay]} account` : 'your Kazam Wallet' });
  navigate(phone, 'Charging Complete');
}
function ccFill(phone) {
  if (!phone.dataset.chgDone || !phone.querySelector('.cc-stats')) return;
  const b = JSON.parse(phone.dataset.chgDone);
  ['units', 'dur', 'soc', 'cost', 'gst', 'total', 'refund'].forEach((k) => phone.querySelectorAll(`.cc-v-${k}`).forEach((el) => { el.textContent = b[k]; }));
  const r = phone.querySelector('.cc-refund span');
  r.lastChild.textContent = ` unused balance refunded to ${b.to}`;
}
function chgOnNavigate(phone, name) {
  chgRender(phone); pmRender(phone); ccFill(phone);
  if (name === 'Connecting') {                         // walk the 3 steps, then start the session
    const run = String(Date.now());
    phone.dataset.chgRun = run;
    const steps = phone.querySelectorAll('.cn-step');
    const mark = (s, st) => { s.classList.remove('is-done', 'is-active', 'is-todo'); s.classList.add(`is-${st}`); };
    const now = (k) => {
      const c = phone.querySelector('.cn-count'); if (c) c.textContent = `Step ${k + 1} of 3`;
      const n = phone.querySelector('.cn-now'); if (n) n.textContent = steps[k].dataset.label;
    };
    steps.forEach((s, k) => mark(s, k ? 'todo' : 'active'));
    now(0);
    [1, 2, 3].forEach((k) => setTimeout(() => {
      if (phone.dataset.chgRun !== run || pageOf(phone) !== 'Connecting') return;
      if (k < 3) { mark(steps[k - 1], 'done'); mark(steps[k], 'active'); now(k); }
      else { mark(steps[2], 'done'); setTimeout(() => pageOf(phone) === 'Connecting' && phone.dataset.chgRun === run && navigate(phone, 'Charging'), 450); }
    }, k * 900));
  }
  if (name === 'Charging' && phone.dataset.chgRun) { delete phone.dataset.chgRun; phone.dataset.chgT = 0; phone.dataset.chgSoc0 = CHG.soc0; }
  if (phone.classList.contains('phone--live')) chgLive(phone);
}
function chgPrep(p) {
  chgRender(p); pmRender(p);
  if (!p.classList.contains('phone--live')) return;
  chgLive(p);
  if (p.classList.contains('is-details')) {               // details state: sheet open / page scrolled to the session info
    p.querySelector('.chg-sheet')?.classList.add('is-expanded');
    const sc = p.querySelector('.lv-scroll');
    if (sc) requestAnimationFrame(() => { sc.scrollTop = sc.scrollHeight; });
  }
}
document.querySelectorAll('.phone--chg').forEach(chgPrep);

// slide to stop
let slideDrag = null;
document.addEventListener('pointerdown', (e) => {
  const knob = e.target.closest('.chg-slide__knob');
  if (!knob) return;
  const slide = knob.parentElement;
  slideDrag = { knob, slide, x0: e.clientX, dx: 0, max: slide.offsetWidth - knob.offsetWidth - 10, scale: slide.getBoundingClientRect().width / slide.offsetWidth };
  slide.classList.add('is-dragging');
  knob.setPointerCapture?.(e.pointerId);
  e.preventDefault();
});
document.addEventListener('pointermove', (e) => {
  if (!slideDrag) return;
  const s = slideDrag;
  s.dx = Math.max(0, Math.min(s.max, (e.clientX - s.x0) / s.scale));
  s.knob.style.transform = `translateX(${s.dx}px)`;
  s.slide.querySelector('.chg-slide__label').style.opacity = 1 - s.dx / s.max;
});
document.addEventListener('pointerup', () => {
  if (!slideDrag) return;
  const { knob, slide, dx, max } = slideDrag;
  slideDrag = null;
  slide.classList.remove('is-dragging');
  const label = slide.querySelector('.chg-slide__label');
  if (dx >= max * 0.85) {
    knob.style.transform = `translateX(${max}px)`; label.style.opacity = 0;
    return setTimeout(() => chgStop(knob.closest('.phone')), 220);
  }
  knob.style.transform = ''; label.style.opacity = '';
  if (dx < 4) { slide.classList.remove('is-hint'); void slide.offsetWidth; slide.classList.add('is-hint'); }
});

// options: typed amount + units slider
document.addEventListener('input', (e) => {
  const phone = e.target.closest('.phone');
  if (e.target.matches('.chg-amount-input')) { phone.dataset.chgAmount = Math.max(0, +e.target.value || 0); return chgRender(phone); }
  if (e.target.matches('.chg-range')) { phone.dataset.chgUnits = e.target.value; return chgRender(phone); }
});
document.addEventListener('change', (e) => {
  if (!e.target.matches('.chg-amount-input')) return;
  const phone = e.target.closest('.phone');
  phone.dataset.chgAmount = Math.max(50, Math.round((+e.target.value || 50) / 10) * 10);
  e.target.value = phone.dataset.chgAmount;
  chgRender(phone);
});

const NAV_PAGES = ['Home', 'Trip Planner', 'My Trips · Upcoming', 'My Trips · Completed', 'Scan QR', 'Enter Charger ID', 'Wallet', 'Transactions', 'Profile', 'Search', 'Notifications', 'Charger Details',
  'Book Charger', 'Booking Guidelines', 'Review Booking', 'Booking Confirmed', 'Booking Failed',
  'Bookings', 'Bookings · History', 'Booking Details', 'Booking Receipt',
  'Charger Options', 'Payment Method', 'Connecting', 'Charging', 'Charging Complete', 'Refer & Earn', 'Charging History', 'Session Details', 'Vehicles', 'Favourites', 'Help & Support', 'LED Guide', 'My Chargers', 'My AMC', 'AMC', 'Choose Plan', 'Payment Summary', 'AMC Activated', 'Earnings', 'Earnings · No bank', 'Earnings · No earnings', 'Payout Details', 'Bank Account', 'Change Bank Account', 'Host Charger', 'Add Charger', 'Scan Charger', 'Confirm Charger', 'Charger Added', 'Manual · Step 1'];
const pages = {};
NAV_PAGES.forEach((name) => {
  const phone = document.querySelector(`.screen[data-name="${name}"] .phone`);
  if (phone) pages[name] = phone.cloneNode(true);
});

const pageOf = (phone) => phone.dataset.page || phone.closest('.screen')?.dataset.name;

function navigate(phone, name) {
  const src = pages[name];
  if (!src) return;
  phone.dataset.page = name;
  phone.className = src.className;                      // data-theme / data-clone stay as they are
  phone.replaceChildren(...[...src.childNodes].map((n) => n.cloneNode(true)));
  applyCity(phone);
  renderSearch(phone);
  fillBooking(phone);
  chgOnNavigate(phone, name);
  applyLang(phone);
  walApply(phone);
  hostPrep(phone);
  favApply(phone);
  vehPrep(phone);
  amcPrep(phone);
  ernPrep(phone);
  chhPrep(phone);
  if (typeof themePaint === 'function') themePaint(phone);
  if ('ntfRead' in phone.dataset) {                     // everything read: no bell dot, no unread rows
    phone.querySelectorAll('.ntf.is-unread').forEach((n) => n.classList.remove('is-unread'));
    if (phone.querySelector('.ntf')) phone.classList.add('is-all-read');
  }
  // re-apply the wallet / charger designs currently picked
  document.querySelectorAll('.flow[data-option-group]').forEach((flow) => {
    const picked = flow.querySelector('.screen.is-picked');
    if (picked) copyPick(flow.dataset.optionGroup, picked, phone);
  });
  phone.classList.add('is-navigating');
  setTimeout(() => phone.classList.remove('is-navigating'), 250);
}

const TAB_PAGES = { Home: 'Home', Trips: 'Trip Planner', Wallet: 'Wallet' };
document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone');
  if (!phone) return;
  if (e.target.closest('.dock__fab')) {                       // QR button: remember where we came from
    phone.dataset.back = pageOf(phone);
    return navigate(phone, 'Scan QR');
  }
  if (e.target.closest('.scan-close')) {
    const back = phone.dataset.back;
    return navigate(phone, back && back !== 'Scan QR' && pages[back] ? back : 'Home');
  }
  if (e.target.closest('.scan-manual')) return navigate(phone, 'Enter Charger ID');
  if (e.target.closest('.cid-back, .cid-scan')) return navigate(phone, 'Scan QR');
  if (e.target.closest('.trips-back')) return navigate(phone, 'Trip Planner');
  if (e.target.closest('.wal-list__head a')) return navigate(phone, 'Transactions');
  if (e.target.closest('.txns-back')) return navigate(phone, 'Wallet');
  if (e.target.closest('.search-loc')) return phone.classList.toggle('is-loc-open');
  if (e.target.closest('.loc-scrim')) return phone.classList.remove('is-loc-open');
  const loc = e.target.closest('.loc-item');
  if (loc) { phone.dataset.city = loc.dataset.city; applyCity(phone); return phone.classList.remove('is-loc-open'); }
  if (e.target.closest('.search-pill')) {
    phone.dataset.back = pageOf(phone);
    navigate(phone, 'Search');
    return phone.querySelector('.srch-input').focus({ preventScroll: true });
  }
  if (e.target.closest('.srch-back')) {
    const back = phone.dataset.back;
    return navigate(phone, back && pages[back] && back !== 'Search' ? back : 'Home');
  }
  const fill = e.target.closest('[data-fill]');
  if (fill && phone.querySelector('.srch-input')) {
    const input = phone.querySelector('.srch-input');
    input.value = fill.dataset.fill;
    renderSearch(phone);
    return input.focus({ preventScroll: true });
  }
  if (e.target.closest('.srch-clear')) {
    e.preventDefault();
    const input = phone.querySelector('.srch-input');
    input.value = '';
    renderSearch(phone);
    return input.focus({ preventScroll: true });
  }
  if (e.target.closest('.srch-row[data-go]')) return navigate(phone, 'Home');      // mock: result picked → back to the map
  if (e.target.closest('.home-bell')) { phone.dataset.back = pageOf(phone); return navigate(phone, 'Notifications'); }
  if (e.target.closest('.ntf-back')) {
    const back = phone.dataset.back;
    return navigate(phone, back && pages[back] && back !== 'Notifications' ? back : 'Home');
  }
  if (e.target.closest('.ntf-readall')) {
    phone.querySelectorAll('.ntf.is-unread').forEach((n) => n.classList.remove('is-unread'));
    phone.dataset.ntfRead = '';
    return phone.classList.add('is-all-read');
  }
  const note = e.target.closest('.ntf');
  if (note) {
    note.classList.remove('is-unread');
    const allRead = !phone.querySelector('.ntf.is-unread');
    phone.classList.toggle('is-all-read', allRead);
    if (allRead) phone.dataset.ntfRead = '';
    return;
  }
  const card = !e.target.closest('.nav-btn') && e.target.closest('.phone--home .sheet__list > *');
  if (card) {                                                  // charger card → its details (mock: name / address / distance copied over)
    const name = card.querySelector('[class*="name"]')?.textContent.trim();
    const addr = card.querySelector('[class*="addr"]')?.textContent.trim();
    const dist = card.textContent.match(/\d+(\.\d+)?\s?km/)?.[0];
    phone.dataset.back = pageOf(phone);
    navigate(phone, 'Charger Details');
    if (name) phone.querySelectorAll('.cd-name').forEach((el) => { el.textContent = name; });
    if (addr) phone.querySelector('.cd-addr').textContent = addr;
    if (dist) phone.querySelector('.cd-dist').textContent = dist;
    return;
  }
  if (e.target.closest('.cd-back')) {
    const back = phone.dataset.back;
    return navigate(phone, back && pages[back] && !back.startsWith('Charger Details') ? back : 'Home');
  }
  const cdTab = e.target.closest('.cd-tabs button');
  if (cdTab) {
    phone.classList.toggle('is-reviews', cdTab.dataset.tab === 'reviews');
    phone.querySelectorAll('.cd-tabs button').forEach((b) => b.classList.toggle('is-active', b === cdTab));
    return;
  }
  const conn = e.target.closest('.cd-conn:not(.is-busy)');
  if (conn) {
    const on = !conn.classList.contains('is-selected');
    phone.querySelectorAll('.cd-conn').forEach((c) => c.classList.toggle('is-selected', on && c === conn));
    return phone.classList.toggle('has-connector', on);
  }
  if (e.target.closest('.cd-lim__pill')) return e.target.closest('.cd-lim').classList.toggle('is-open');
  if (e.target.closest('.cd-fav')) return e.target.closest('.cd-fav').classList.toggle('is-on');
  // ----- Booking flow -----
  if (e.target.closest('.cd-book')) { phone.dataset.bkFrom = pageOf(phone); delete phone.dataset.bk; return navigate(phone, 'Book Charger'); }
  if (e.target.closest('.bk-back')) return navigate(phone, phone.dataset.bkFrom && pages[phone.dataset.bkFrom] ? phone.dataset.bkFrom : 'Charger Details');
  if (e.target.closest('.bk-help, .bk-guide-link')) return navigate(phone, 'Booking Guidelines');
  if (e.target.closest('.bk-guide-back, .bk-gotit, .bk-review-back, .bk-edit')) return navigate(phone, 'Book Charger');
  const day = e.target.closest('.bk-day');
  if (day) {
    day.parentElement.querySelectorAll(':scope > *').forEach((c) => c.classList.toggle('is-on', c === day));
    return bookSummary(phone);
  }
  const select = e.target.closest('.bk-select');
  if (select) {
    const field = select.closest('.bk-field');
    phone.querySelectorAll('.bk-field').forEach((f) => { if (f !== field) f.classList.remove('is-open'); });
    return field.classList.toggle('is-open');
  }
  const opt = e.target.closest('.bk-opt:not(:disabled)');
  if (opt) {
    const field = opt.closest('.bk-field');
    setSelect(field, opt);
    field.classList.remove('is-open');
    if (field.dataset.kind === 'start') {
      const prev = bkField(phone, 'end').querySelector('.bk-opt.is-on')?.dataset.mins;
      buildEnds(phone, optTime(opt), prev);
    }
    return bookSummary(phone);
  }
  if (e.target.closest('.bk-proceed')) return navigate(phone, 'Review Booking');
  if (e.target.closest('.bk-confirm')) return navigate(phone, 'Booking Confirmed');
  if (e.target.closest('.bk-retry')) return navigate(phone, 'Review Booking');
  if (e.target.closest('.bk-home, .bk-find')) return navigate(phone, 'Home');
  if (e.target.closest('.bk-view')) { phone.dataset.bkDetBack = 'Home'; return navigate(phone, 'Booking Details'); }
  if (e.target.closest('.bk-cancel')) return phone.classList.add('is-dialog-open');
  if (e.target.closest('.bk-scrim, .bk-dialog__no')) return phone.classList.remove('is-dialog-open');
  if (e.target.closest('.bk-dialog__yes')) {
    return navigate(phone, pageOf(phone) === 'Booking Details' ? 'Bookings' : (phone.dataset.bkFrom && pages[phone.dataset.bkFrom] ? phone.dataset.bkFrom : 'Charger Details'));
  }
  // ----- Charging -----
  const chgEntry = e.target.closest('.cd-start, .scan-frame, .cid-continue');
  if (chgEntry) {
    ['chgMode', 'chgAmount', 'chgHours', 'chgUnits', 'chgCoupon', 'chgBill', 'chgPick', 'chgDone'].forEach((k) => delete phone.dataset[k]);
    phone.dataset.chgBack = pageOf(phone);
    return navigate(phone, 'Charger Options');
  }
  if (e.target.closest('.chg-back')) return navigate(phone, pages[phone.dataset.chgBack] ? phone.dataset.chgBack : 'Charger Details');
  const chgTab = e.target.closest('.chg-tabs button');
  if (chgTab) { phone.dataset.chgMode = chgTab.dataset.mode; return chgRender(phone); }
  const chip = e.target.closest('.chg-chip');
  if (chip) { Object.assign(phone.dataset, chip.dataset.amount ? { chgAmount: chip.dataset.amount } : { chgHours: chip.dataset.hours }); return chgRender(phone); }
  const step = e.target.closest('.chg-step');
  if (step) { phone.dataset.chgHours = Math.min(6, Math.max(0.5, (+(phone.dataset.chgHours || 1)) + +step.dataset.step)); return chgRender(phone); }
  if (e.target.closest('.chg-bill__head')) { phone.dataset.chgBill = phone.classList.toggle('is-bill-open') ? '1' : '0'; return; }
  if (e.target.closest('.chg-coupon')) { if (phone.dataset.chgCoupon) delete phone.dataset.chgCoupon; else phone.dataset.chgCoupon = '1'; return chgRender(phone); }
  if (e.target.closest('.chg-pay')) { delete phone.dataset.chgPick; return navigate(phone, 'Payment Method'); }
  if (e.target.closest('.chg-start')) {
    if (phone.classList.contains('is-low-balance')) { delete phone.dataset.chgPick; return navigate(phone, 'Payment Method'); }
    phone.dataset.chgPaid = phone.dataset.chgTotal;
    return navigate(phone, 'Connecting');
  }
  if (e.target.closest('.pm-back')) { delete phone.dataset.chgPick; return navigate(phone, 'Charger Options'); }
  const pmRow = e.target.closest('.pm-row');
  if (pmRow) {
    if (pmRow.dataset.pay === 'wallet' && phone.classList.contains('is-low-balance')) return;
    phone.dataset.chgPick = pmRow.dataset.pay;
    return pmRender(phone);
  }
  if (e.target.closest('.pm-confirm')) {
    const pick = phone.querySelector('.pm-row.is-on');
    if (!pick) return;
    phone.dataset.chgPay = pick.dataset.pay; delete phone.dataset.chgPick;
    return navigate(phone, 'Charger Options');
  }
  if (e.target.closest('.cn-cancel')) { delete phone.dataset.chgRun; return navigate(phone, 'Charger Options'); }
  if (e.target.closest('.chg-sheet__grab')) return phone.querySelector('.chg-sheet').classList.toggle('is-expanded');
  if (e.target.closest('.chg-min')) return navigate(phone, 'Home');
  const star = e.target.closest('.cc-star');
  if (star) return star.parentElement.querySelectorAll('.cc-star').forEach((s) => s.classList.toggle('is-on', +s.dataset.n <= +star.dataset.n));
  if (e.target.closest('.cc-done')) return navigate(phone, 'Home');
  // ----- Bookings (from Profile › Bookings) -----
  const pfRow = e.target.closest('.pf2-row, .pf-row');
  if (pfRow && pfRow.textContent.trim() === 'Bookings') { phone.dataset.bkListBack = pageOf(phone); return navigate(phone, 'Bookings'); }
  if (e.target.closest('.bk-list-back')) return navigate(phone, phone.dataset.bkListBack && pages[phone.dataset.bkListBack] ? phone.dataset.bkListBack : 'Home');
  const bkTab = e.target.closest('.bk-tabs button');
  if (bkTab) return bkTab.classList.contains('is-active') ? undefined : navigate(phone, bkTab.textContent.trim() === 'History' ? 'Bookings · History' : 'Bookings');
  const bkCard = e.target.closest('.bk-card[data-open]');
  if (bkCard) { phone.dataset.bkDetBack = 'Bookings'; return navigate(phone, bkCard.dataset.open === 'receipt' ? 'Booking Receipt' : 'Booking Details'); }
  if (e.target.closest('.bk-det-back')) return navigate(phone, phone.dataset.bkDetBack === 'Home' ? 'Home' : 'Bookings');
  if (e.target.closest('.bk-rc-back')) return navigate(phone, 'Bookings · History');
  if (e.target.closest('.bk-start')) { phone.dataset.back = 'Booking Details'; return navigate(phone, 'Scan QR'); }
  if (e.target.closest('.home-profile')) { phone.dataset.back = pageOf(phone); return navigate(phone, 'Profile'); }
  if (e.target.closest('.pf-back')) {
    const back = phone.dataset.back;
    return navigate(phone, back && pages[back] && back !== 'Profile' ? back : 'Home');
  }
  if (e.target.closest('.dock > a:last-child')) return phone.classList.toggle('is-menu-open');   // More
  if (e.target.closest('.more-scrim')) return phone.classList.remove('is-menu-open');
  const tab = e.target.closest('.dock__item');
  if (tab) return navigate(phone, TAB_PAGES[tab.textContent.trim()]);
  if (e.target.closest('.sheet--trips .sheet__section-head a')) return navigate(phone, 'My Trips · Upcoming');
  const tripTab = e.target.closest('.trip-tabs:not(.hcd-tabs):not(.amc-tabs) button');
  if (tripTab && !tripTab.classList.contains('is-active')) {
    return navigate(phone, tripTab.textContent.trim() === 'Completed' ? 'My Trips · Completed' : 'My Trips · Upcoming');
  }
});

// Enter Charger ID: a real input — Continue turns on once 6+ characters are entered
document.addEventListener('input', (e) => {
  if (!e.target.matches('.cid-input')) return;
  e.target.closest('.cid').classList.toggle('has-id', e.target.value.trim().length >= 6);
});
document.addEventListener('focusin', (e) => {
  if (e.target.matches('.cid-input')) e.target.closest('.field').classList.add('is-focused');
});
document.addEventListener('focusout', (e) => {
  if (e.target.matches('.cid-input')) e.target.closest('.field').classList.remove('is-focused');
});

// Recent ID pills fill the input
document.addEventListener('click', (e) => {
  const pill = e.target.closest('.cid-pill');
  if (!pill) return;
  const input = pill.closest('.cid').querySelector('.cid-input');
  input.value = pill.textContent.trim();
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
});


// Toggle switches
document.addEventListener('click', (e) => {
  const t = e.target.closest('.pf2-toggle');
  if (!t) return;
  e.stopPropagation();
  t.classList.toggle('is-on');
  t.setAttribute('aria-checked', t.classList.contains('is-on'));
});

// Toolbar: which Profile combination C shows (Combo 1 / 2 / 3)
const comboButtons = document.querySelectorAll('.segmented button[data-combo]');
function setCombo(n) {
  document.documentElement.dataset.combo = n;
  comboButtons.forEach((b) => b.classList.toggle('is-active', b.dataset.combo === n));
  localStorage.setItem('profile-combo-v2', n);
}
comboButtons.forEach((b) => b.addEventListener('click', () => setCombo(b.dataset.combo)));
setCombo(localStorage.getItem('profile-combo-v2') || '2');   // Combo 2 is the default Profile layout

// Charger Details: swap the photo buttons for a compact title bar once the photo scrolls away
document.addEventListener('scroll', (e) => {
  const sc = e.target;
  if (!(sc instanceof Element) || !sc.matches('.cd-scroll')) return;
  sc.closest('.phone').classList.toggle('is-scrolled', sc.scrollTop > 200);
}, true);

// =========================================================
// Sign-up flow (tap-through) + Demo view
// =========================================================
const AUTH_FLOW = {
  'Splash': { tap: ['.app', 'Login'] },
  'Login': { next: 'Verify OTP', tap: ['.phone-field', 'Login · Typing'] },
  'Login · Typing': { next: 'Verify OTP' },
  'Verify OTP': { next: 'Registration', back: 'Login', tap: ['.otp', 'Verify OTP · Filled'] },
  'Verify OTP · Filled': { next: 'Registration', back: 'Login' },
  'Registration': { next: 'Referral Code', back: 'Verify OTP', tap: ['.form', 'Registration · Filled'] },
  'Registration · Filled': { next: 'Referral Code', back: 'Verify OTP' },
  'Referral Code': { next: 'Add Vehicle', back: 'Registration · Filled', tap: ['.form', 'Referral · Applied'] },
  'Referral · Applied': { next: 'Add Vehicle', back: 'Referral Code' },
  'Add Vehicle': { next: 'Vehicle Details', back: 'Referral Code' },
  'Vehicle Details': { next: 'Home', back: 'Add Vehicle' },
};
Object.keys(AUTH_FLOW).forEach((name) => {
  const p = document.querySelector(`.screen[data-name="${name}"] .phone`);
  if (p) pages[name] = p.cloneNode(true);
});
document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone');
  if (!phone) return;
  if (e.target.closest('.pf-logout')) return navigate(phone, 'Login');
  const step = AUTH_FLOW[pageOf(phone)];
  if (!step) return;
  const inApp = phone.dataset.vehFlow;                         // started from Vehicles: its own handler routes the buttons
  if (!inApp && step.next && e.target.closest('.btn-ink')) return navigate(phone, step.next);
  if (!inApp && step.back && e.target.closest('.btn-text')) return navigate(phone, step.back);
  const vehicle = e.target.closest('.vehicle');
  if (vehicle) return vehicle.parentElement.querySelectorAll('.vehicle').forEach((v) => v.classList.toggle('is-selected', v === vehicle));
  const chip = e.target.closest('.chips .chip');
  if (chip) return chip.parentElement.querySelectorAll('.chip').forEach((c) => c.classList.toggle('is-active', c === chip));
  if (step.tap && e.target.closest(step.tap[0])) return navigate(phone, step.tap[1]);
});

// ----- Help sheet on Login / OTP: contact support + language -----
const LANG_NAMES = { en: 'English', hi: 'हिन्दी', mr: 'मराठी', kn: 'ಕನ್ನಡ', ta: 'தமிழ்', te: 'తెలుగు' };
function applyLang(phone) {                      // mock: only the sheet reflects the choice
  const lang = phone.dataset.lang || 'en';
  phone.querySelectorAll('.hlp-lang').forEach((b) => b.classList.toggle('is-on', b.dataset.lang === lang));
  phone.querySelectorAll('.hlp-cur').forEach((el) => { el.textContent = LANG_NAMES[lang]; });
}
document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone');
  if (!phone) return;
  if (e.target.closest('.help-pill')) {
    if (!phone.querySelector('.hlp-sheet')) phone.querySelector('.home-indicator').before(document.getElementById('help-sheet').content.cloneNode(true));
    phone.classList.remove('hlp-at-lang', 'hlp-at-support');
    applyLang(phone);
    return phone.classList.add('is-help-open');
  }
  if (e.target.closest('.hlp-scrim, .hlp-close')) return phone.classList.remove('is-help-open');
  if (e.target.closest('.hlp-back')) return phone.classList.remove('hlp-at-lang', 'hlp-at-support');
  const row = e.target.closest('.hlp-row');
  if (row && row.dataset.hlp === 'lang') return phone.classList.add('hlp-at-lang');
  if (row && row.dataset.hlp === 'support') return phone.classList.add('hlp-at-support');
  const lang = e.target.closest('.hlp-lang');
  if (lang) {                                            // switch right away, then return to the main help view
    phone.dataset.lang = lang.dataset.lang;
    applyLang(phone);
    setTimeout(() => phone.classList.remove('hlp-at-lang'), 280);
  }
});

// ----- Wallet · Add money -----
const WAL_MIN = 100, WAL_MAX = 10000;
const inr = (n) => '₹' + Number(n).toLocaleString('en-IN');
const walBal = (phone) => +(phone.dataset.walBal || 1250);
function walApply(phone) {                         // balance + new top-ups on the Wallet screen
  const amt = phone.querySelector('.wal-balance__amount');
  if (!amt) return;
  amt.innerHTML = `${inr(walBal(phone))}.<span>00</span>`;
  const list = phone.querySelector('.wal-list .txns');
  if (!list) return;
  list.querySelectorAll('.txn--new').forEach((li) => li.remove());
  JSON.parse(phone.dataset.walTx || '[]').forEach((v) => {
    list.insertAdjacentHTML('afterbegin', `<li class="txn txn--new"><span class="txn__icon"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></span><div class="txn__info"><p class="txn__name ellipsis">Wallet recharge</p><p class="txn__meta">Just now · UPI</p></div><p class="txn__amount is-credit">+${inr(v)}</p></li>`);
  });
}
function addRender(phone) {
  if (!phone.querySelector('.add-sheet')) return;
  const v = +(phone.dataset.addAmt || 0);
  const input = phone.querySelector('.add-input');
  if (document.activeElement !== input) input.value = v ? v.toLocaleString('en-IN') : '';
  phone.querySelectorAll('.add-chip').forEach((c) => c.classList.toggle('is-on', +c.dataset.amt === v));
  const ok = v >= WAL_MIN && v <= WAL_MAX;
  const err = v > 0 && !ok;
  phone.classList.toggle('add-has-error', err);
  phone.querySelector('.add-hint').textContent = !err ? 'Min ₹100 · Max ₹10,000' : v < WAL_MIN ? 'Add at least ₹100' : 'You can add up to ₹10,000 at a time';
  const go = phone.querySelector('.add-go');
  go.disabled = !ok;
  go.textContent = ok ? `Add ${inr(v)}` : 'Add money';
  phone.querySelectorAll('.add-bal').forEach((el) => { el.textContent = inr(walBal(phone) - (phone.classList.contains('add-at-success') ? v : 0)); });
  phone.querySelectorAll('.add-v-amt').forEach((el) => { el.textContent = inr(v); });
  phone.querySelectorAll('.add-v-bal').forEach((el) => { el.textContent = inr(walBal(phone)); });
}
document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone');
  if (!phone) return;
  if (e.target.closest('.wal-add')) {
    if (!phone.querySelector('.add-sheet')) phone.querySelector('.home-indicator').before(document.getElementById('add-money-sheet').content.cloneNode(true));
    phone.classList.remove('add-at-processing', 'add-at-success');
    delete phone.dataset.addAmt;
    addRender(phone);
    phone.classList.add('is-add-open');
    if (phone.closest('#demoDevice')) setTimeout(() => phone.querySelector('.add-input').focus({ preventScroll: true }), 350);
    return;
  }
  if (e.target.closest('.add-scrim, .add-close')) {
    if (phone.classList.contains('add-at-processing')) return;   // payment in flight
    return phone.classList.remove('is-add-open', 'add-at-success');
  }
  const chip = e.target.closest('.add-chip');
  if (chip) { phone.dataset.addAmt = chip.dataset.amt; addRender(phone); phone.querySelector('.add-input').value = (+chip.dataset.amt).toLocaleString('en-IN'); return; }
  if (e.target.closest('.add-go')) {
    const v = +(phone.dataset.addAmt || 0);
    phone.classList.add('add-at-processing');
    setTimeout(() => {
      phone.dataset.walBal = walBal(phone) + v;
      phone.dataset.walTx = JSON.stringify([...JSON.parse(phone.dataset.walTx || '[]'), v]);
      phone.classList.replace('add-at-processing', 'add-at-success');
      walApply(phone); addRender(phone);
    }, 1400);
    return;
  }
  if (e.target.closest('.add-done')) {
    phone.classList.remove('is-add-open');
    setTimeout(() => phone.classList.remove('add-at-success'), 350);
  }
});
document.addEventListener('input', (e) => {
  if (!e.target.matches('.add-input')) return;
  const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
  const phone = e.target.closest('.phone');
  phone.dataset.addAmt = digits;
  e.target.value = digits ? (+digits).toLocaleString('en-IN') : '';
  addRender(phone);
});
document.querySelectorAll('.add-sheet').forEach((s) => { const p = s.closest('.phone'); addRender(p); walApply(p); });

// ----- Refer & Earn -----
function refToast(phone, text) {
  phone.querySelector('.ref-toast span').textContent = text;
  phone.classList.add('is-toast');
  clearTimeout(phone._refToast);
  phone._refToast = setTimeout(() => phone.classList.remove('is-toast', 'is-copied'), 1800);
}
document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone');
  if (!phone) return;
  const moreItem = e.target.closest('.more-item');
  if (e.target.closest('.promo--refer, .pf-promo') || (moreItem && moreItem.querySelector('.more-item__title')?.textContent.startsWith('Refer'))) {
    phone.dataset.refBack = pageOf(phone);
    return navigate(phone, 'Refer & Earn');
  }
  if (!phone.classList.contains('phone--refer')) return;
  if (e.target.closest('.ref-back')) {
    const back = phone.dataset.refBack;
    return navigate(phone, back && pages[back] && back !== 'Refer & Earn' ? back : 'Home');
  }
  if (e.target.closest('.ref-copy')) {
    navigator.clipboard?.writeText('KZM7X2K').catch(() => {});
    phone.classList.add('is-copied');
    return refToast(phone, 'Code copied');
  }
  if (e.target.closest('.ref-invite')) return phone.classList.add('is-share-open');
  if (e.target.closest('.ref-scrim, .ref-close')) return phone.classList.remove('is-share-open');
  const target = e.target.closest('.ref-target, .ref-wa');
  if (target) {
    phone.classList.remove('is-share-open');
    const k = target.dataset.target || 'wa';
    return refToast(phone, k === 'link' ? 'Invite link copied' : `Opening ${target.textContent.trim() || 'WhatsApp'}…`);
  }
});

// ----- Host: My Chargers, charger details, add charger -----
const HCD_WEEKS = [
  { label: '24 – 30 Nov', usage: [12.4, 8.1, 16.2, 21.5, 9.9, 4.2, 18.3], sessions: [3, 2, 4, 5, 2, 1, 4] },
  { label: '1 – 7 Dec', usage: [14.2, 18.6, 11.4, 26.1, 13.8, 7.5, 10.2], sessions: [3, 4, 3, 6, 3, 2, 2] },
  { label: '8 – 14 Dec', usage: [9.8, 13.1, 34.6, 15.4, 11.2, 0.6, 13.2], sessions: [2, 3, 7, 3, 2, 1, 3] },
];
const HCD_MONTHS = { December: ['123.4', '₹2,468', '41 h'], November: ['108.9', '₹2,178', '36 h'], October: ['96.2', '₹1,924', '31 h'] };
const HCD_RATE = 20;
const HCF_SUBS = { Fleet: ['Depot', 'Hub', 'Parking yard'], Enroute: ['Showroom', 'Hotel', 'Cafe', 'Petrol pump', 'Bank'], RWA: ['Apartment', 'Gated community', 'Villa'], Workplace: ['Office', 'Tech park', 'Factory'] };
const HCF_STEPS = ['Charger details', 'Plugs', 'Type & hours'];
const TP = { h: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'], m: ['00', '15', '30', '45'], ap: ['AM', 'PM'] };

function hcdRender(phone, keepSel) {
  const bars = phone.querySelector('.hcd-bars');
  if (!bars) return;
  const w = +(phone.dataset.hcdWeek ?? HCD_WEEKS.length - 1), metric = phone.dataset.hcdMetric || 'usage';
  const wk = HCD_WEEKS[w];
  const vals = metric === 'sessions' ? wk.sessions : wk.usage.map((u) => (metric === 'amount' ? Math.round(u * HCD_RATE) : u));
  const fmt = (v) => (metric === 'usage' ? `${v} kWh` : metric === 'amount' ? `₹${v.toLocaleString('en-IN')}` : `${v}`);
  const max = Math.max(...vals);
  const sel = keepSel != null ? keepSel : vals.indexOf(max);
  bars.innerHTML = 'MTWTFSS'.split('').map((d, i) => `<button class="hcd-bar${i === sel ? ' is-on' : ''}" data-i="${i}" style="--h:${Math.round((vals[i] / max) * 120)}px"><em>${fmt(vals[i])}</em><i></i><span>${d}</span></button>`).join('');
  const total = vals.reduce((a, b) => a + b, 0);
  phone.querySelector('.hcd-total__v').textContent = metric === 'usage' ? `${total.toFixed(1)} kWh` : metric === 'amount' ? `₹${total.toLocaleString('en-IN')}` : `${total} sessions`;
  phone.querySelector('.hcd-week__label').textContent = wk.label;
  phone.querySelectorAll('.hcd-wk').forEach((b) => { b.disabled = (b.dataset.d === '-1' && w === 0) || (b.dataset.d === '1' && w === HCD_WEEKS.length - 1); });
  phone.querySelectorAll('.hcd-metric button').forEach((b) => b.classList.toggle('is-active', b.dataset.metric === metric));
}
function hostPrep(phone) {
  hcdRender(phone);
  const track = phone.querySelector('.hca-track');
  if (track) hcaGo(phone, +(phone.dataset.hcaSlide || 0));
}
function hcaGo(phone, i) {
  phone.dataset.hcaSlide = i;
  phone.querySelector('.hca-track').style.setProperty('--s', i);
  phone.querySelectorAll('.hca-dots button').forEach((d, j) => d.classList.toggle('is-on', j === i));
}
document.addEventListener('scroll', (e) => {
  const sc = e.target;
  if (!(sc instanceof Element) || !sc.matches('.hcd-scroll')) return;
  sc.closest('.phone').classList.toggle('hcd-solid', sc.scrollTop > 250);
}, true);
const hcdScrolled = () => document.querySelectorAll('.phone--hcd.is-scrolled .hcd-scroll').forEach((el) => { el.scrollTop = 560; });
document.querySelectorAll('.phone--hcd').forEach((p) => hcdRender(p));
hcdScrolled(); addEventListener('load', hcdScrolled);
document.addEventListener('click', (e) => { if (e.target.closest('[data-mode]')) setTimeout(hcdScrolled); });

function hcfStep(phone, n) {
  phone.classList.remove('hcf-at-2', 'hcf-at-3');
  if (n > 1) phone.classList.add(`hcf-at-${n}`);
  phone.dataset.hcfStep = n;
  phone.querySelector('.hcf-step-n').textContent = `Step ${n} of 3`;
  phone.querySelector('.hcf-step-t').textContent = HCF_STEPS[n - 1];
  phone.querySelector('.hcf-next').textContent = n === 3 ? 'Add charger' : 'Next';
  phone.querySelector('.hcf-scroll').scrollTop = 0;
}
function hcSetField(field, v) {
  field.dataset.value = v;
  field.classList.add('is-filled');
  field.classList.remove('is-open');
  const val = field.querySelector('.hc-sel__val');
  val.textContent = v; val.classList.remove('hc-ph');
  field.querySelectorAll('.hc-opt').forEach((o) => o.classList.toggle('is-on', o.dataset.v === v));
}
function hcResetField(field, opts) {
  delete field.dataset.value;
  field.classList.remove('is-filled', 'is-open');
  const val = field.querySelector('.hc-sel__val');
  val.textContent = field.dataset.ph || val.textContent; val.classList.add('hc-ph');
  if (opts) field.querySelector('.hc-menu').innerHTML = opts.map((o) => `<button class="hc-opt" data-v="${o}">${o}</button>`).join('');
  else field.querySelectorAll('.hc-opt').forEach((o) => o.classList.remove('is-on'));
}
function hcfConnectors(phone, n) {
  const wrap = phone.querySelector('.hcf-conns');
  const list = [...wrap.children];
  list.slice(n).forEach((c) => c.remove());
  for (let i = list.length; i < n; i++) {
    const c = list[0].cloneNode(true);
    c.querySelector('.hcf-conn__t').textContent = `Connector ${i + 1}`;
    c.querySelectorAll('.hc-field').forEach((f) => { f.dataset.ph = f.dataset.role === 'plug' ? 'Plug type' : 'Capacity'; hcResetField(f); });
    wrap.appendChild(c);
  }
  phone.querySelectorAll('.hcf-count button').forEach((b) => b.classList.toggle('is-on', +b.dataset.n === n));
}
function tpSet(col, i) {
  const n = col.querySelectorAll('.tp-list button').length;
  i = Math.max(0, Math.min(n - 1, i));
  col.style.setProperty('--i', i);
  col.querySelectorAll('.tp-list button').forEach((b, j) => b.classList.toggle('is-on', j === i));
}
const tpIdx = (col) => +getComputedStyle(col).getPropertyValue('--i') || +col.style.getPropertyValue('--i') || 0;
function hostOpen(phone, name, extra = {}) {
  Object.assign(phone.dataset, extra);
  navigate(phone, name);
}

document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone');
  if (!phone) return;
  // entry points
  const entry = e.target.closest('.more-item, .pf-tile, .pf2-row');
  if (entry && /^My Chargers/.test(entry.textContent.trim())) return hostOpen(phone, 'My Chargers', { mcBack: pageOf(phone) });
  // dropdowns (charger details month + add-charger form)
  const sel = e.target.closest('.hc-sel');
  const openField = phone.querySelector('.hc-field.is-open');
  if (openField && !e.target.closest('.hc-field.is-open')) openField.classList.remove('is-open');
  if (sel) {
    const f = sel.closest('.hc-field');
    if (!f.classList.contains('is-disabled') && f !== openField) f.classList.add('is-open');
    return;
  }
  const opt = e.target.closest('.hc-opt');
  if (opt) {
    const f = opt.closest('.hc-field');
    hcSetField(f, opt.dataset.v);
    if (f.dataset.role === 'month') {
      const [en, earn, dur] = HCD_MONTHS[opt.dataset.v];
      phone.querySelector('.hcd-m-energy').textContent = en;
      phone.querySelector('.hcd-m-earn').textContent = earn;
      phone.querySelector('.hcd-m-dur').textContent = dur;
    }
    if (f.dataset.role === 'segment') {
      const sub = phone.querySelector('.hc-field[data-role="sub"]');
      sub.dataset.ph = 'Select type of place';
      hcResetField(sub, HCF_SUBS[opt.dataset.v]);
      sub.classList.remove('is-disabled'); sub.querySelector('.hc-sel').disabled = false;
    }
    return;
  }
  // My Chargers
  if (e.target.closest('.mc-back')) { const b = phone.dataset.mcBack; return navigate(phone, b && pages[b] && b !== 'My Chargers' ? b : 'Home'); }
  const card = !phone.classList.contains('phone--amcl') && e.target.closest('.hc-card');
  if (card) {
    hostOpen(phone, 'Host Charger', { hcdBack: 'My Chargers' });
    phone.querySelectorAll('.hcd-name, .hcd-top__name').forEach((el) => { el.textContent = card.querySelector('.hc-card__name').textContent; });
    phone.querySelector('.hcd-meta').textContent = card.querySelector('.hc-card__meta').textContent;
    phone.querySelector('.hcd-info .hc-card__chips').innerHTML = card.querySelector('.hc-card__chips').innerHTML;
    return;
  }
  if (e.target.closest('.mc-add')) return hostOpen(phone, 'Add Charger', { hcaBack: pageOf(phone), hcaSlide: 0 });
  // charger details
  if (e.target.closest('.hcd-back')) return navigate(phone, pages[phone.dataset.hcdBack] ? phone.dataset.hcdBack : 'My Chargers');
  const tab = e.target.closest('.hcd-tabs button');
  if (tab) {
    phone.classList.remove('hcd-at-history', 'hcd-at-reviews');
    if (tab.dataset.tab !== 'analytics') phone.classList.add(`hcd-at-${tab.dataset.tab}`);
    phone.querySelectorAll('.hcd-tabs button').forEach((b) => b.classList.toggle('is-active', b === tab));
    return;
  }
  const metric = e.target.closest('.hcd-metric button');
  if (metric) { phone.dataset.hcdMetric = metric.dataset.metric; return hcdRender(phone); }
  const wk = e.target.closest('.hcd-wk');
  if (wk && !wk.disabled) { phone.dataset.hcdWeek = +(phone.dataset.hcdWeek ?? HCD_WEEKS.length - 1) + +wk.dataset.d; return hcdRender(phone); }
  const bar = e.target.closest('.hcd-bar');
  if (bar) { phone.querySelectorAll('.hcd-bar').forEach((b) => b.classList.toggle('is-on', b === bar)); return; }
  // add charger: intro
  if (e.target.closest('.hca-back')) { const b = phone.dataset.hcaBack; return navigate(phone, b && pages[b] && b !== 'Add Charger' ? b : 'My Chargers'); }
  const dot = e.target.closest('.hca-dots button');
  if (dot) return hcaGo(phone, +dot.dataset.s);
  if (e.target.closest('.hca-start')) return navigate(phone, 'Scan Charger');
  // scan
  if (e.target.closest('.hcs-back')) return hostOpen(phone, 'Add Charger', { hcaSlide: 0 });
  if (e.target.closest('.hcs-frame') && !phone.classList.contains('is-found')) {
    phone.classList.add('is-found');
    phone.querySelector('.hcs-status').innerHTML = 'Charger found: <b>SVG4CP</b>';
    return setTimeout(() => { if (pageOf(phone) === 'Scan Charger') navigate(phone, 'Confirm Charger'); }, 900);
  }
  if (e.target.closest('.hcs-manual-btn')) return hostOpen(phone, 'Manual · Step 1', { hcfStep: 1 });
  // confirm + done
  if (e.target.closest('.hcc-back')) return navigate(phone, 'Scan Charger');
  if (e.target.closest('.hcc-add')) {
    const nm = phone.querySelector('.hcc-name').value.trim() || 'Kazam Mini';
    hostOpen(phone, 'Charger Added', { hcNew: nm, hcNewId: 'SVG4CP', hcNewSpec: 'AC · 3.3 kW' });
    phone.querySelector('.hcd-done__name').textContent = nm;
    return;
  }
  if (e.target.closest('.hcd-done__list')) return navigate(phone, 'My Chargers');
  if (e.target.closest('.hcd-done__view')) {
    const { hcNew, hcNewId, hcNewSpec } = phone.dataset;
    hostOpen(phone, 'Host Charger', { hcdBack: 'My Chargers' });
    phone.querySelectorAll('.hcd-name, .hcd-top__name').forEach((el) => { el.textContent = hcNew || 'Kazam Mini'; });
    phone.querySelector('.hcd-meta').textContent = `ID ${hcNewId || 'SVG4CP'} · ${hcNewSpec || 'AC · 3.3 kW'}`;
    phone.querySelector('.hcd-info .hc-card__chips').innerHTML = '<span class="hc-status is-free"><i></i>Available</span>';
    return;
  }
  // manual form
  const step = +(phone.dataset.hcfStep || (phone.classList.contains('hcf-at-3') ? 3 : phone.classList.contains('hcf-at-2') ? 2 : 1));
  if (e.target.closest('.hcf-back')) return step > 1 ? hcfStep(phone, step - 1) : navigate(phone, 'Scan Charger');
  if (e.target.closest('.hcf-next')) {
    if (step < 3) return hcfStep(phone, step + 1);
    const nm = phone.querySelector('.hcf-name').value.trim() || 'My charger';
    const plug = phone.querySelector('.hc-field[data-role="plug"]')?.dataset.value;
    const cap = phone.querySelector('.hc-field[data-role="cap"]')?.dataset.value;
    const type = phone.querySelector('.hcf-seg .is-on')?.dataset.v || 'AC';
    hostOpen(phone, 'Charger Added', { hcNew: nm, hcNewId: 'KZ8M2Q', hcNewSpec: `${type} · ${cap || plug || 'Pending setup'}` });
    phone.querySelector('.hcd-done__name').textContent = nm;
    return;
  }
  const cnt = e.target.closest('.hcf-count button');
  if (cnt) return hcfConnectors(phone, +cnt.dataset.n);
  const seg = e.target.closest('.hcf-seg button');
  if (seg) { phone.querySelectorAll('.hcf-seg button').forEach((b) => b.classList.toggle('is-on', b === seg)); return; }
  const day = e.target.closest('.hcf-day');
  if (day) return day.classList.toggle('is-on');
  const sw = e.target.closest('.phone--hcf .mc-switch');
  if (sw) {
    const on = sw.classList.toggle('is-on');
    sw.setAttribute('aria-checked', on);
    if (sw.dataset.key === 'allday') phone.classList.toggle('hcf-allday', on);
    return;
  }
  const time = e.target.closest('.hcf-time');
  if (time) {
    phone.dataset.tpKind = time.dataset.kind;
    phone.querySelectorAll('.hcf-time').forEach((t) => t.classList.toggle('is-active', t === time));
    phone.querySelector('.hcf-tp__title').textContent = time.dataset.kind === 'open' ? 'Opens at' : 'Closes at';
    const [hm, ap] = time.querySelector('span').textContent.split(' ');
    const [h, m] = hm.split(':');
    phone.querySelectorAll('.tp-col').forEach((c) => tpSet(c, TP[c.dataset.key].indexOf(c.dataset.key === 'h' ? h : c.dataset.key === 'm' ? m : ap)));
    return phone.classList.add('is-tp-open');
  }
  const tpb = e.target.closest('.tp-list button');
  if (tpb) return tpSet(tpb.closest('.tp-col'), +tpb.dataset.i);
  if (e.target.closest('.hcf-tp-done, .hcf-tp-scrim')) {
    if (e.target.closest('.hcf-tp-done')) {
      const pick = (k) => TP[k][tpIdx(phone.querySelector(`.tp-col[data-key="${k}"]`))];
      const field = phone.querySelector(`.hcf-time[data-kind="${phone.dataset.tpKind || 'open'}"] span`);
      if (field) field.textContent = `${pick('h')}:${pick('m')} ${pick('ap')}`;
    }
    phone.classList.remove('is-tp-open');
    phone.querySelectorAll('.hcf-time').forEach((t) => t.classList.remove('is-active'));
  }
});
document.addEventListener('wheel', (e) => {
  const col = e.target.closest('.tp-col');
  if (!col) return;
  e.preventDefault();
  tpSet(col, tpIdx(col) + Math.sign(e.deltaY));
}, { passive: false });
document.addEventListener('input', (e) => {
  if (!e.target.matches('.hcf-name, .hcf-rate, .hcc-name')) return;
  if (e.target.matches('.hcf-rate')) e.target.value = e.target.value.replace(/[^\d.]/g, '').slice(0, 5);
  e.target.closest('.hc-input').classList.toggle('is-filled', !!e.target.value);
});
// intro carousel: swipe
let hcaDrag = null;
document.addEventListener('pointerdown', (e) => { const v = e.target.closest('.hca-viewport'); if (v) hcaDrag = { x: e.clientX, phone: v.closest('.phone') }; });
document.addEventListener('pointerup', (e) => {
  if (!hcaDrag) return;
  const dx = e.clientX - hcaDrag.x, p = hcaDrag.phone; hcaDrag = null;
  if (Math.abs(dx) > 40) hcaGo(p, Math.max(0, Math.min(2, +(p.dataset.hcaSlide || 0) + (dx < 0 ? 1 : -1))));
});
document.querySelectorAll('.phone--hca').forEach((p) => { const s = +p.querySelector('.hca-track').style.getPropertyValue('--s'); p.dataset.hcaSlide = s; });

// ----- Host charger settings sheet -----
document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone--hcd');
  if (!phone) return;
  if (e.target.closest('.hcd-gear')) {
    phone.querySelector('.hcd-set__sub').textContent = `${phone.querySelector('.hcd-name').textContent} · ${phone.querySelector('.hcd-meta').textContent.split(' · ')[0].replace('ID ', '')}`;
    return phone.classList.add('is-set-open');
  }
  if (e.target.closest('.hcd-set-scrim, .hcd-set-close')) return phone.classList.remove('is-set-open');
  const sw = e.target.closest('.hcd-state');
  if (sw) {
    const on = sw.classList.toggle('is-on');
    sw.setAttribute('aria-checked', on);
    phone.classList.toggle('is-device-off', !on);
    phone.querySelector('.hcd-state-sub').textContent = on ? 'Enabled · drivers can start charging' : 'Disabled · no one can start charging';
    const chips = phone.querySelector('.hcd-info .hc-card__chips');
    chips.querySelector('.hc-status.is-disabled')?.remove();
    if (!on) chips.insertAdjacentHTML('afterbegin', '<span class="hc-status is-disabled"><i></i>Disabled</span>');
    return refToast(phone, on ? 'Charger enabled' : 'Charger disabled');
  }
});

// ----- Favourites -----
function favApply(phone) {
  if (!phone.classList.contains('phone--fav')) return;
  const f = phone.dataset.favFilter || 'all';
  const cards = [...phone.querySelectorAll('.fav-card:not(.is-gone)')];
  phone.querySelectorAll('.fav-chips .mc-chip').forEach((c) => c.classList.toggle('is-active', c.dataset.ff === f));
  let shown = 0;
  cards.forEach((c) => {
    const ok = f === 'all' || (f === 'ok' && c.dataset.st === 'ok') || (f === 'dc' && c.dataset.dc === '1');
    c.classList.toggle('is-hidden', !ok); shown += ok;
  });
  phone.querySelector('.fav-count').textContent = cards.length;
  phone.classList.toggle('is-empty', cards.length === 0);
  phone.classList.toggle('is-filter-empty', cards.length > 0 && shown === 0);
}
document.querySelectorAll('.phone--fav').forEach(favApply);
document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone');
  if (!phone) return;
  const entry = e.target.closest('.more-item, .pf-tile, .pf2-row, .pf-row');
  if (entry && /^Favou?rites/.test(entry.textContent.trim())) { phone.dataset.favBack = pageOf(phone); return navigate(phone, 'Favourites'); }
  if (!phone.classList.contains('phone--fav')) return;
  if (e.target.closest('.fav-back')) { const b = phone.dataset.favBack; return navigate(phone, b && pages[b] && b !== 'Favourites' ? b : 'Home'); }
  if (e.target.closest('.fav-find')) return navigate(phone, 'Home');
  const chip = e.target.closest('.fav-chips .mc-chip');
  if (chip) { phone.dataset.favFilter = chip.dataset.ff; return favApply(phone); }
  const heart = e.target.closest('.fav-heart');
  if (heart) {
    const card = heart.closest('.fav-card');
    phone.querySelectorAll('.fav-card.is-gone').forEach((c) => c.remove());   // only the latest removal can be undone
    card.classList.add('is-leaving');
    phone.querySelector('.fav-undo__txt b').textContent = card.querySelector('.fav-card__name').textContent;
    setTimeout(() => { card.classList.add('is-gone', 'is-hidden'); card.classList.remove('is-leaving'); favApply(phone); }, 250);
    phone.classList.add('is-undo');
    clearTimeout(phone._favUndo);
    phone._favUndo = setTimeout(() => { phone.classList.remove('is-undo'); phone.querySelectorAll('.fav-card.is-gone').forEach((c) => c.remove()); }, 4000);
    return;
  }
  if (e.target.closest('.fav-undo__btn')) {
    clearTimeout(phone._favUndo);
    phone.querySelectorAll('.fav-card.is-gone').forEach((c) => c.classList.remove('is-gone', 'is-hidden'));
    phone.classList.remove('is-undo');
    return favApply(phone);
  }
  const card = e.target.closest('.fav-card');
  if (card) {
    phone.dataset.back = 'Favourites';
    navigate(phone, 'Charger Details');
    phone.querySelectorAll('.cd-name').forEach((el) => { el.textContent = card.querySelector('.fav-card__name').textContent.trim(); });
    phone.querySelector('.cd-addr').textContent = card.dataset.addr;
    const dist = phone.querySelector('.cd-dist'); if (dist) dist.textContent = card.dataset.dist;
    phone.querySelectorAll('.cd-fav').forEach((h) => h.classList.add('is-on'));
  }
});

// ----- Help & Support + LED guide -----
document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone');
  if (!phone) return;
  const entry = e.target.closest('.more-item, .pf2-row, .pf-row, button.float-btn[aria-label="Help"]');
  if (entry && (entry.matches('[aria-label="Help"]') || /^Help & Support/.test(entry.textContent.trim()))) {
    phone.dataset.hsBack = pageOf(phone);
    return navigate(phone, 'Help & Support');
  }
  if (e.target.closest('.hs-back')) { const b = phone.dataset.hsBack; return navigate(phone, b && pages[b] && !b.startsWith('Help & Support') && !b.startsWith('LED') ? b : 'Home'); }
  if (e.target.closest('.hs-open')) return phone.classList.add('is-hs-open');
  if (e.target.closest('.hs-scrim, .hs-close')) return phone.classList.remove('is-hs-open');
  const c = e.target.closest('.hs-contact');
  if (c) {
    phone.classList.remove('is-hs-open');
    return refToast(phone, { wa: 'Opening WhatsApp…', call: 'Calling Kazam support…', mail: 'Opening your email app…' }[c.dataset.c]);
  }
  if (e.target.closest('.hs-led-link')) { delete phone.dataset.ledMode; return navigate(phone, 'LED Guide'); }
  if (e.target.closest('.led-back')) return navigate(phone, 'Help & Support');
  const row = e.target.closest('.led-row');
  if (row) {
    const color = row.dataset.color;
    phone.querySelectorAll('.led-row').forEach((r) => r.classList.toggle('is-on', r === row));
    phone.querySelector('.led-stage').style.setProperty('--led', color === 'none' || color === 'rainbow' ? 'transparent' : color);
    if (row.dataset.mode) phone.dataset.ledMode = row.dataset.mode; else delete phone.dataset.ledMode;
    phone.querySelector('.led-cur').textContent = row.querySelector('b').textContent;
    phone.querySelector('.led-cur-sub').textContent = row.querySelector('small').textContent;
  }
});

// ----- Vehicles (list + add / edit via the sign-up vehicle screens) -----
const VEH_SPECS = {
  'Audi Q8 e-tron': ['Quattro', '114 kWh', '582 km', 'CCS-2'], 'BMW i7': ['xDrive60', '101.7 kWh', '625 km', 'CCS-2'],
  'BYD E-max': ['7', '71.8 kWh', '530 km', 'CCS-2'],
};
function vehCar(c) {
  return `<svg class="car veh-car" viewBox="0 0 124 50" style="--car:${c}"><ellipse cx="62" cy="46" rx="54" ry="3" class="car__shadow"/><path class="car__body" d="M6 37c0-6 4-9 12-10l18-3c7-7 15-11 27-11h16c9 0 15 4 21 10l10 3c7 1 9 5 9 11v2c0 2-2 3-4 3H10c-2 0-4-1-4-3z"/><path class="car__glass" d="M40 24c5-6 11-8 21-8h7v8zM71 16h8c7 0 11 3 16 8H71z"/><path class="car__line" d="M14 32h100"/><circle cx="30" cy="40" r="7.5" class="car__tyre"/><circle cx="30" cy="40" r="3.5" class="car__rim"/><circle cx="96" cy="40" r="7.5" class="car__tyre"/><circle cx="96" cy="40" r="3.5" class="car__rim"/><rect x="109" y="28" width="7" height="2.5" rx="1.2" class="car__light"/></svg>`;
}
function vehRead(phone) {                                       // the list lives in the phone's dataset so it survives navigation
  if (phone.dataset.vehList) return JSON.parse(phone.dataset.vehList);
  const pg = pages.Vehicles;
  return [...(pg || phone).querySelectorAll('.veh-item')].map((el) => ({ ...el.dataset }));
}
function vehSave(phone, list) { phone.dataset.vehList = JSON.stringify(list); }
function vehRender(phone, list) {
  const tpl = pages.Vehicles.querySelector('.veh-item');
  phone.querySelector('.veh-list').innerHTML = list.map((v, i) => {
    const el = tpl.cloneNode(true);
    Object.assign(el.dataset, v);
    el.classList.toggle('is-default', i === 0);
    el.style.setProperty('--c', v.c);
    el.querySelector('.veh-item__stage').innerHTML = vehCar(v.c);
    el.querySelector('.veh-item__brand').firstChild.textContent = v.brand;
    el.querySelector('.veh-item__model').innerHTML = `${v.model} <span>${v.var || ''}</span>`;
    el.querySelector('.veh-plate').textContent = v.plate;
    el.querySelectorAll('.veh-specs dd').forEach((dd, k) => { dd.textContent = [v.bat, v.rng, v.conn][k]; });
    return el.outerHTML;
  }).join('');
  phone.querySelector('.veh-count').textContent = list.length;
  phone.classList.toggle('is-empty', list.length === 0);
}
function vehPrep(phone) {
  const pg = pageOf(phone);
  if (pg === 'Vehicles') { delete phone.dataset.vehFlow; if (phone.dataset.vehList) vehRender(phone, vehRead(phone)); return; }
  if (!phone.dataset.vehFlow) return;
  if (pg !== 'Add Vehicle' && pg !== 'Vehicle Details') { delete phone.dataset.vehFlow; return; }
  if (pg === 'Add Vehicle' && phone.dataset.vehNew) {          // coming back from Vehicle Details keeps the pick
    const n = JSON.parse(phone.dataset.vehNew);
    const hit = [...phone.querySelectorAll('.vehicle')].find((el) => el.querySelector('.vehicle__model').textContent.trim() === n.model);
    if (hit) phone.querySelectorAll('.vehicle').forEach((el) => el.classList.toggle('is-selected', el === hit));
  }
  if (pg === 'Vehicle Details') {                               // a real input instead of the static mock field
    const edit = phone.dataset.vehFlow === 'edit';
    const v = edit ? vehRead(phone).find((x) => x.veh === phone.dataset.vehSel) : null;
    phone.querySelector('.auth__title').textContent = edit ? 'Edit vehicle number' : 'Vehicle Details';
    if (edit) phone.querySelector('.auth__subtitle').textContent = `${v.brand} ${v.model}`;
    const f = phone.querySelector('.form .field');
    f.innerHTML = `<input class="veh-plate-input" type="text" maxlength="13" placeholder="KA 01 AB 1234" autocomplete="off" value="${edit ? v.plate : ''}">`;
    phone.querySelector('.auth__footer .btn-ink').textContent = edit ? 'Save' : 'Add vehicle';
  }
}
function vehOpenFlow(phone, mode) { phone.dataset.vehFlow = mode; if (mode === 'add') delete phone.dataset.vehNew; navigate(phone, mode === 'edit' ? 'Vehicle Details' : 'Add Vehicle'); }
document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone');
  if (!phone) return;
  const entry = e.target.closest('.pf2-row, .pf-row, .pf-tile, .more-item');
  if (entry && /^(My )?Vehicles/.test(entry.textContent.trim())) { phone.dataset.vehBack = pageOf(phone); return navigate(phone, 'Vehicles'); }
  const pg = pageOf(phone);
  if (phone.dataset.vehFlow && (pg === 'Add Vehicle' || pg === 'Vehicle Details')) {
    if (e.target.closest('.btn-text')) return pg === 'Vehicle Details' && phone.dataset.vehFlow === 'add' ? navigate(phone, 'Add Vehicle') : navigate(phone, 'Vehicles');
    if (!e.target.closest('.btn-ink')) return;
    if (pg === 'Add Vehicle') {
      const sel = phone.querySelector('.vehicle.is-selected') || phone.querySelector('.vehicle');
      const brand = sel.querySelector('.vehicle__brand').textContent.trim(), model = sel.querySelector('.vehicle__model').textContent.trim();
      phone.dataset.vehNew = JSON.stringify({ brand, model, c: sel.querySelector('.car').style.getPropertyValue('--car').trim() });
      return navigate(phone, 'Vehicle Details');
    }
    const raw = phone.querySelector('.veh-plate-input').value.trim().toUpperCase().replace(/\s+/g, ' ');
    const plate = raw || 'KA 01 AB 1234';
    const list = vehRead(phone);
    let msg;
    if (phone.dataset.vehFlow === 'edit') {
      const v = list.find((x) => x.veh === phone.dataset.vehSel); v.plate = plate; msg = 'Vehicle number updated';
    } else {
      const n = JSON.parse(phone.dataset.vehNew || '{}'), sp = VEH_SPECS[`${n.brand} ${n.model}`] || ['', '—', '—', 'CCS-2'];
      list.push({ veh: 'v' + Date.now(), brand: n.brand, model: n.model, var: sp[0], plate, c: n.c || '#3A3F47', bat: sp[1], rng: sp[2], conn: sp[3] });
      msg = `${n.brand} ${n.model} added`;
    }
    vehSave(phone, list);
    navigate(phone, 'Vehicles');
    return refToast(phone, msg);
  }
  if (!phone.classList.contains('phone--veh')) return;
  if (e.target.closest('.veh-back')) { const b = phone.dataset.vehBack; return navigate(phone, b && pages[b] && b !== 'Vehicles' ? b : 'Home'); }
  if (e.target.closest('.veh-add')) return vehOpenFlow(phone, 'add');
  const more = e.target.closest('.veh-more');
  if (more) {
    const it = more.closest('.veh-item');
    phone.dataset.vehSel = it.dataset.veh;
    phone.querySelector('.veh-sheet__title').textContent = `${it.dataset.brand} ${it.dataset.model}`;
    phone.querySelector('.veh-sheet__sub').textContent = it.dataset.plate;
    phone.querySelector('.veh-sheet').classList.toggle('is-for-default', it.classList.contains('is-default'));
    return phone.classList.add('is-hs-open');
  }
  if (e.target.closest('.veh-scrim, .veh-close')) return phone.classList.remove('is-hs-open');
  const act = e.target.closest('.veh-act');
  if (act) {
    phone.classList.remove('is-hs-open');
    if (!phone.dataset.vehList) vehSave(phone, [...phone.querySelectorAll('.veh-item')].map((el) => ({ ...el.dataset })));
    const list = vehRead(phone), i = list.findIndex((x) => x.veh === phone.dataset.vehSel), v = list[i];
    if (!v) return;
    if (act.dataset.act === 'edit') return vehOpenFlow(phone, 'edit');
    if (act.dataset.act === 'default') {
      list.splice(i, 1); list.unshift(v); vehSave(phone, list); vehRender(phone, list);
      phone.querySelector('.veh-scroll').scrollTop = 0;
      return refToast(phone, `${v.model} is now your default`);
    }
    phone.querySelector(`.veh-item[data-veh="${v.veh}"]`)?.classList.add('is-leaving');
    list.splice(i, 1); vehSave(phone, list);
    setTimeout(() => vehRender(phone, list), 250);
    return refToast(phone, `${v.brand} ${v.model} removed`);
  }
});

// ----- My AMC: per-charger protection, plans, payment -----
const AMC_CH = [
  { state: 'warranty', from: '5 Mar 2026', till: '5 Mar 2027', left: '79 days left', p: 78, rFrom: '6 Mar 2027', rTill: '5 Mar 2028', rNext: '6 Mar 2028' },
  { state: 'ending', from: '28 Dec 2025', till: '28 Dec 2026', left: '12 days left', p: 97, rFrom: '29 Dec 2026', rTill: '28 Dec 2027', rNext: '29 Dec 2027' },
  { state: 'expired', from: '10 Oct 2025', till: '10 Oct 2026', left: 'Expired 67 days ago', p: 100 },
];
const AMC_NOW = { from: '16 Dec 2026', till: '15 Dec 2027', next: '16 Dec 2027' };
const AMC_OK_ICON = '<path d="M12 3.5 5 6v5.5c0 4.2 3 7.6 7 9 4-1.4 7-4.8 7-9V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>';
const amcPaid = (phone) => JSON.parse(phone.dataset.amcPaid || '{}');
const amcCh = (phone) => { const i = +(phone.dataset.amcCh || 0); return { i, d: AMC_CH[i], name: phone.dataset.amcName || 'Kazam BLE Test', id: phone.dataset.amcId || 'FT7PWF' }; };
function amcPaint(phone, st, d) {                               // AMC dashboard for one charger in one state
  phone.dataset.amcState = st;
  const sched = st === 'scheduled';
  const base = sched ? d.state : st;
  const T = {
    warranty: ['Warranty', `Valid till ${d.till}`, 'ok', 'Active', d.p, `Since ${d.from}`, d.left],
    ending: ['Warranty', `Valid till ${d.till}`, 'warn', 'Ending soon', d.p, `Since ${d.from}`, d.left],
    expired: ['Warranty', `Expired on ${d.till}`, 'off', 'Expired', 100, `Since ${d.from}`, 'Not protected'],
    amc: ['Kazam AMC', `Valid till ${AMC_NOW.till}`, 'ok', 'Active', 1, `Since ${AMC_NOW.from}`, '364 days left'],
  }[base];
  const $ = (s) => phone.querySelector(s);
  $('.amc-k').textContent = T[0]; $('.amc-v').textContent = T[1];
  $('.amc-pill').className = `amc-pill is-${T[2]}`; $('.amc-pill__t').textContent = T[3];
  $('.amc-bar--time i').style.setProperty('--p', `${T[4]}%`);
  $('.amc-from').textContent = T[5]; $('.amc-left').textContent = T[6];
  if (sched) $('.amc-prot__note span').textContent = `AMC renewal scheduled · starts ${d.rFrom}`;
  const up = {
    warranty: ['Covered today, secure tomorrow', 'AMC continues your coverage after the warranty ends.', 'Extend protection'],
    ending: ['Your warranty ends in 12 days', 'Extend now so your charger stays covered without a gap.', 'Extend protection'],
    expired: ['Your charger isn’t protected', 'Get maintenance visits, socket replacement and relocation covered for a year.', 'Activate AMC'],
  }[st];
  if (up) { $('.amc-up__title').textContent = up[0]; $('.amc-up__sub').textContent = up[1]; $('.amc-extend span').textContent = up[2]; }
  if (st === 'amc') phone.querySelectorAll('.amc-ben').forEach((b) => {
    const n = b.querySelector('.amc-ben__n'); n.textContent = n.textContent.replace(/^\d+/, '0');
    b.querySelector('.amc-bar i').style.setProperty('--p', '0%'); b.querySelector('.amc-ben__add').disabled = false;
  });
}
document.querySelectorAll('.phone--amc').forEach((p) => {    // canvas copies
  const st = p.dataset.amcState;
  amcPaint(p, st, st === 'expired' ? AMC_CH[2] : AMC_CH[0]);
});
const amcScrolled = () => document.querySelectorAll('.phone--amcp.is-scrolled .amcp-scroll').forEach((el) => { el.scrollTop = 460; });
amcScrolled(); addEventListener('load', amcScrolled);
document.addEventListener('click', (e) => { if (e.target.closest('[data-mode]')) setTimeout(amcScrolled); });
function amcpSet(phone, plan) {
  const { d } = amcCh(phone);
  phone.dataset.amcPlan = plan;
  phone.classList.toggle('amcp-at-renew', plan === 'renew');
  phone.querySelectorAll('.amcp-tabs button').forEach((b) => b.classList.toggle('is-active', b.dataset.plan === plan));
  const name = plan === 'now' ? 'Activate now' : 'Schedule renewal';
  phone.querySelector('.amcp-plan-name').textContent = name;
  phone.querySelector('.amcp-go__t').textContent = name;
  phone.querySelector('.amcp-when').textContent = plan === 'now' ? `Starts today · valid till ${AMC_NOW.till}` : `Starts ${d.rFrom}, when your warranty ends · renews yearly`;
}
function amcPrep(phone) {
  const pg = pageOf(phone);
  const { i, d, name, id } = amcCh(phone);
  const plan = phone.dataset.amcPlan || 'now';
  const cover = plan === 'now' ? `${AMC_NOW.from} – ${AMC_NOW.till}` : `${d.rFrom} – ${d.rTill}`;
  if (pg === 'My AMC') {
    const paid = amcPaid(phone);
    phone.querySelectorAll('.hc-card').forEach((card) => {
      const p = paid[card.dataset.charger]; if (!p) return;
      const w = card.querySelector('.amc-cw');
      w.className = 'hc-warranty is-ok amc-cw';
      w.querySelector('svg').innerHTML = AMC_OK_ICON;
      w.lastChild.textContent = p === 'now' ? `AMC active · till ${AMC_NOW.till}` : `AMC renewal scheduled · from ${AMC_CH[card.dataset.charger].rFrom}`;
    });
  }
  if (pg === 'AMC') {
    const p = amcPaid(phone)[i];
    amcPaint(phone, p === 'now' ? 'amc' : p === 'renew' ? 'scheduled' : d.state, d);
    phone.querySelector('.amc-headsub').textContent = `${name} · ${id}`;
    phone.classList.toggle('amc-up-hidden', (phone.dataset.amcUpHide || '').split(',').includes(String(i)));
    const tab = phone.dataset.amcTab || 'dash';
    phone.classList.toggle('amc-at-act', tab === 'act');
    phone.querySelectorAll('.amc-tabs button').forEach((b) => b.classList.toggle('is-active', b.dataset.amcTab === tab));
  }
  if (pg === 'Choose Plan') {
    const exp = d.state === 'expired';
    phone.classList.toggle('amcp-no-renew', exp);
    phone.querySelector('.amcp-price__m').textContent = `Just ₹83 a month · for ${name}`;
    amcpSet(phone, exp ? 'now' : plan);
  }
  if (pg === 'Payment Summary') {
    phone.querySelector('.amcs-charger').textContent = `${name} · ${id}`;
    phone.querySelector('.amcs-type').textContent = plan === 'now' ? 'Activate now' : 'Schedule renewal';
    phone.querySelector('.amcs-cover').textContent = cover;
    phone.querySelector('.amcs-next').textContent = plan === 'now' ? AMC_NOW.next : d.rNext;
  }
  if (pg === 'AMC Activated') {
    phone.querySelector('.amcd__title').textContent = plan === 'now' ? 'You’re protected' : 'Renewal scheduled';
    phone.querySelector('.amcd__sub').innerHTML = plan === 'now'
      ? `Kazam AMC is now active on <b>${name}</b>.`
      : `Kazam AMC starts on <b>${d.rFrom}</b>, right when the warranty on <b>${name}</b> ends.`;
    phone.querySelector('.amcd-type').textContent = plan === 'now' ? 'Activate now' : 'Schedule renewal';
    phone.querySelector('.amcd-cover').textContent = cover;
  }
}
document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone');
  if (!phone) return;
  const entry = e.target.closest('.pf-tile, .pf2-row, .more-item');
  if (entry && /^My AMC/.test(entry.textContent.trim())) { phone.dataset.amclBack = pageOf(phone); return navigate(phone, 'My AMC'); }
  if (e.target.closest('.amcl-back')) { const b = phone.dataset.amclBack; return navigate(phone, b && pages[b] && b !== 'My AMC' ? b : 'Home'); }
  const card = phone.classList.contains('phone--amcl') && e.target.closest('.hc-card');
  if (card) {
    Object.assign(phone.dataset, { amcCh: card.dataset.charger, amcName: card.querySelector('.hc-card__name').textContent.trim(), amcId: (card.querySelector('.hc-card__meta').textContent.match(/ID (\w+)/) || [])[1] || '', amcTab: 'dash', amcPlan: 'now' });
    return navigate(phone, 'AMC');
  }
  if (e.target.closest('.amc-back')) return navigate(phone, 'My AMC');
  const tab = e.target.closest('.amc-tabs [data-amc-tab]');
  if (tab) { phone.dataset.amcTab = tab.dataset.amcTab; return amcPrep(phone); }
  if (e.target.closest('.amc-up__x')) { phone.dataset.amcUpHide = [phone.dataset.amcUpHide, amcCh(phone).i].filter((x) => x !== undefined && x !== '').join(','); return phone.classList.add('amc-up-hidden'); }
  if (e.target.closest('.amc-extend')) { phone.dataset.amcPlan = 'now'; return navigate(phone, 'Choose Plan'); }
  const add = e.target.closest('.amc-ben__add');
  if (add && !add.disabled) return refToast(phone, 'Service requests are coming soon');
  if (e.target.closest('.amcp-back')) return navigate(phone, 'AMC');
  const pl = e.target.closest('.amcp-tabs [data-plan]');
  if (pl) return amcpSet(phone, pl.dataset.plan);
  const cost = e.target.closest('.amc-cost:not(.amc-cost--static) .amc-cost__head');
  if (cost) return cost.parentElement.classList.toggle('is-open');
  if (e.target.closest('.amcp-go')) return navigate(phone, 'Payment Summary');
  if (e.target.closest('.amcs-back')) return navigate(phone, 'Choose Plan');
  if (e.target.closest('.amcs-go')) {
    phone.classList.add('is-busy');
    phone.querySelector('.amcs-go__t').textContent = 'Processing…';
    clearTimeout(phone._amcPay);
    phone._amcPay = setTimeout(() => {
      if (pageOf(phone) !== 'Payment Summary') return;
      const paid = amcPaid(phone); paid[amcCh(phone).i] = phone.dataset.amcPlan || 'now';
      phone.dataset.amcPaid = JSON.stringify(paid);
      navigate(phone, 'AMC Activated');
    }, 1300);
    return;
  }
  if (e.target.closest('.amcd-view')) { phone.dataset.amcTab = 'dash'; return navigate(phone, 'AMC'); }
  if (e.target.closest('.amcd-list')) return navigate(phone, 'My AMC');
});

// ----- Earnings + payout details -----
const PAY_STEPS = {
  ok: [['done', 'OTP verification completed'], ['done', 'Payout initiated'], ['done', 'Sent to bank account'], ['done', 'Payout completed']],
  prog: [['done', 'OTP verification completed'], ['done', 'Payout initiated'], ['now', 'Payout processing', 'Banks can take up to T+2 days to confirm.'], ['todo', 'Waiting for payout confirmation']],
  otp: [['fail', 'OTP verification pending'], ['todo', 'Payout pending'], ['todo', 'Payout in progress'], ['todo', 'Waiting for payout confirmation']],
};
function ernFilter(phone) {
  const f = phone.dataset.ernFilter || 'all';
  phone.querySelectorAll('.ern-chips .mc-chip').forEach((c) => c.classList.toggle('is-active', c.dataset.ef === f));
  phone.querySelectorAll('.ern-day').forEach((day) => {
    let n = 0;
    day.querySelectorAll('.ern-row').forEach((r) => { const on = f === 'all' || r.dataset.st === f; r.classList.toggle('is-hidden', !on); n += on; });
    day.classList.toggle('is-hidden', !n);
  });
}
document.querySelectorAll('.phone--ern').forEach(ernFilter);
function ernPrep(phone) {
  const pg = pageOf(phone);
  if (pg && pg.startsWith('Earnings')) { phone.dataset.ernPage = pg; if (phone.classList.contains('ern-nobank') && !phone.dataset.bank) phone.dataset.bankNone = '1'; ernFilter(phone); ernCal(phone); ernPaint(phone); return; }
  if (pg === 'Bank Account' || pg === 'Change Bank Account') return bankPrep(phone, pg);
  if (pg !== 'Payout Details' || !phone.dataset.payRow) return;
  const r = JSON.parse(phone.dataset.payRow), $ = (s) => phone.querySelector(s);
  const icon = { done: '<path d="m6.5 12.5 3.5 3.5 7.5-8"/>', fail: '<path d="M8 8l8 8M16 8l-8 8"/>', now: '<circle cx="12" cy="12" r="7.5"/><path d="M12 8v4.2l2.6 1.6"/>', todo: '' };
  phone.dataset.paySt = r.st;
  $('.pay-when').textContent = r.when; $('.pay-name').textContent = r.driver; $('.pay-ph').textContent = r.ph;
  $('.pay-amt__v').textContent = r.amt; $('.pay-settle').textContent = r.settle; $('.pay-ch').textContent = r.ch;
  $('.pay-txn').textContent = r.txn; $('.pay-dur').textContent = r.dur; $('.pay-kwh').textContent = r.kwh;
  $('.pay-pill').className = `pay-pill is-${r.st}`;
  $('.pay-pill').textContent = { ok: 'Completed', prog: 'Processing', otp: 'OTP not attempted' }[r.st];
  $('.ern-steps').innerHTML = PAY_STEPS[r.st].map(([k, t, n]) => `<li class="ern-step is-${k}"><span class="ern-step__dot"><svg viewBox="0 0 24 24">${icon[k]}</svg></span><span class="ern-step__t"><b>${t}</b>${n ? `<small>${n}</small>` : ''}</span></li>`).join('');
  $('.pay-note').textContent = r.st === 'otp' ? 'The driver hasn’t completed OTP verification. The payout is released once they verify.' : '';
  $('.pay-foot').innerHTML = r.st === 'ok'
    ? '<button class="btn-ink ern-receipt"><svg viewBox="0 0 24 24"><path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/></svg>Download receipt</button>'
    : '<button class="ern-support"><svg viewBox="0 0 24 24"><path d="M5 18.5V7a2.5 2.5 0 0 1 2.5-2.5h9A2.5 2.5 0 0 1 19 7v6.5a2.5 2.5 0 0 1-2.5 2.5H8z"/></svg>Had a problem? Contact support</button>';
}
document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone');
  if (!phone) return;
  const entry = e.target.closest('.pf-tile, .pf2-row, .more-item');
  if (entry && /^Earnings/.test(entry.textContent.trim())) { phone.dataset.ernBack = pageOf(phone); delete phone.dataset.ernFilter; return navigate(phone, 'Earnings'); }
  if (e.target.closest('.ern-back')) { const b = phone.dataset.ernBack; return navigate(phone, b && pages[b] && b !== 'Earnings' ? b : 'Home'); }
  if (e.target.closest('.ern-gear')) { phone.classList.remove('ern-at-stmt', 'ern-at-custom'); return phone.classList.add('is-hs-open'); }
  if (e.target.closest('.ern-scrim, .ern-close')) return phone.classList.remove('is-hs-open');
  const chip = e.target.closest('.ern-chips .mc-chip');
  if (chip) { phone.dataset.ernFilter = chip.dataset.ef; return ernFilter(phone); }
  const row = e.target.closest('.ern-row');
  if (row) { phone.dataset.payRow = JSON.stringify({ ...row.dataset }); return navigate(phone, 'Payout Details'); }
  if (e.target.closest('.pay-back')) return navigate(phone, 'Earnings');
  const copy = e.target.closest('.pay-copy');
  if (copy) return refToast(phone, `${copy.dataset.copy} copied`);
  if (e.target.closest('.ern-receipt')) return refToast(phone, 'Receipt downloaded');
  if (e.target.closest('.ern-support')) { phone.dataset.hsBack = 'Payout Details'; return navigate(phone, 'Help & Support'); }
});

// ----- Statement date range + bank account -----
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MON_L = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const TODAY = '2026-12-16';
const RNG = { month: ['2026-12-01', TODAY], last: ['2026-11-01', '2026-11-30'], q: ['2026-09-01', '2026-11-30'] };
const ymd = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
function fmtRange(a, b) {
  if (!a) return 'Pick a start date';
  const [y1, m1, d1] = a.split('-').map(Number);
  if (!b) return `From ${d1} ${MON[m1 - 1]} ${y1} · pick an end date`;
  const [y2, m2, d2] = b.split('-').map(Number);
  if (a === b) return `${d1} ${MON[m1 - 1]} ${y1}`;
  if (y1 === y2 && m1 === m2) return `${d1} – ${d2} ${MON[m2 - 1]} ${y2}`;
  return y1 === y2 ? `${d1} ${MON[m1 - 1]} – ${d2} ${MON[m2 - 1]} ${y2}` : `${d1} ${MON[m1 - 1]} ${y1} – ${d2} ${MON[m2 - 1]} ${y2}`;
}
function ernCal(phone) {                                       // statement sheet: range summary + calendar
  const grid = phone.querySelector('.ern-cal__grid');
  if (!grid) return;
  const rng = phone.dataset.stmtRng || (phone.classList.contains('ern-at-custom') ? 'custom' : 'month');
  phone.querySelectorAll('.ern-rng').forEach((b) => b.classList.toggle('is-on', b.dataset.rng === rng));
  phone.classList.toggle('ern-at-custom', rng === 'custom');
  const from = rng === 'custom' ? phone.dataset.stmtFrom || '' : RNG[rng][0];
  const to = rng === 'custom' ? phone.dataset.stmtTo || '' : RNG[rng][1];
  phone.querySelector('.ern-stmt-sub').textContent = fmtRange(from, to);
  phone.querySelector('.ern-dl').disabled = !(from && to);
  const [cy, cm] = (phone.dataset.stmtMonth || '2026-12').split('-').map(Number);
  const m0 = cm - 1, first = (new Date(cy, m0, 1).getDay() + 6) % 7, days = new Date(cy, cm, 0).getDate();
  phone.querySelector('.ern-cal__month').textContent = `${MON_L[m0]} ${cy}`;
  phone.querySelector('.ern-cal__nav[data-dir="1"]').disabled = ymd(cy, m0, 1) >= '2026-12-01';
  let h = '<span></span>'.repeat(first);
  for (let d = 1; d <= days; d++) {
    const k = ymd(cy, m0, d), cls = [];
    if (k > TODAY) cls.push('is-off');
    if (k === TODAY) cls.push('is-today');
    if (from && k === from) cls.push('is-from');
    if (to && k === to) cls.push('is-to');
    if (from && to && k > from && k < to) cls.push('is-in');
    h += `<button data-d="${k}" class="${cls.join(' ')}"${k > TODAY ? ' disabled' : ''}>${d}</button>`;
  }
  grid.innerHTML = h;
}
document.querySelectorAll('.phone--ern').forEach(ernCal);
const IFSC_BANKS = { HDFC: 'HDFC Bank', ICIC: 'ICICI Bank', SBIN: 'State Bank of India', UTIB: 'Axis Bank', KKBK: 'Kotak Mahindra Bank', PUNB: 'Punjab National Bank', BARB: 'Bank of Baroda', CNRB: 'Canara Bank', YESB: 'Yes Bank', IDFB: 'IDFC First Bank' };
const BANK0 = { bank: 'HDFC Bank', acc: '50100219934219', holder: 'Aarav Kapoor', ifsc: 'HDFC0001234', branch: 'Koramangala, Bengaluru', since: '4 Mar 2026' };
const bankGet = (phone) => (phone.dataset.bank ? JSON.parse(phone.dataset.bank) : BANK0);
const ifscBank = (v) => (/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v) ? IFSC_BANKS[v.slice(0, 4)] || 'Bank verified' : '');
function bankPrep(phone, pg) {
  const none = !!phone.dataset.bankNone;
  if (pg === 'Bank Account') {
    phone.classList.toggle('bank-is-empty', none);
    phone.querySelector('.bank-change').textContent = none ? 'Add bank account' : 'Change bank account';
    if (none) return;
    const b = bankGet(phone);
    phone.querySelector('.bank-logo').textContent = b.bank[0];
    phone.querySelector('.bank-card__name').textContent = b.bank;
    phone.querySelectorAll('.bank-last4').forEach((el) => { el.textContent = b.acc.slice(-4); });
    phone.querySelectorAll('.bank-holder').forEach((el) => { el.textContent = b.holder; });
    phone.querySelectorAll('.bank-ifsc').forEach((el) => { el.textContent = b.ifsc; });
    phone.querySelector('.bank-branch').textContent = b.branch;
    phone.querySelector('.bank-since').textContent = b.since;
  } else {
    phone.querySelector('.trips-head__title').textContent = none ? 'Add bank account' : 'Change bank account';
    phone.querySelector('.bankf-intro').textContent = none ? 'Payouts go to this account once we verify it.' : 'Payouts move to this account once we verify it.';
    bankValidate(phone);
  }
}
function bankValidate(phone) {
  const v = {}; phone.querySelectorAll('.bankf-in').forEach((i) => { v[i.dataset.f] = i.value.trim(); });
  const bank = ifscBank(v.ifsc);
  const mismatch = v.acc2.length >= v.acc.length && v.acc2 && v.acc2 !== v.acc;
  phone.querySelector('.bankf-err').classList.toggle('is-show', !!mismatch);
  const hit = phone.querySelector('.bankf-hit');
  hit.classList.toggle('is-hit', !!bank);
  hit.querySelector('.bankf-hit__t').textContent = bank ? `${bank} · Indiranagar, Bengaluru` : '';
  const ok = v.holder.length >= 3 && /^\d{9,18}$/.test(v.acc) && v.acc === v.acc2 && !!bank;
  phone.querySelector('.bankf-go').disabled = !ok;
  return ok && { bank, acc: v.acc, holder: v.holder, ifsc: v.ifsc, branch: 'Indiranagar, Bengaluru', since: '16 Dec 2026' };
}
document.addEventListener('input', (e) => {
  const inp = e.target.closest('.bankf-in');
  if (!inp) return;
  const f = inp.dataset.f;
  if (f === 'acc' || f === 'acc2') inp.value = inp.value.replace(/\D/g, '');
  if (f === 'ifsc') inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (f === 'holder') inp.value = inp.value.replace(/[^A-Za-z .]/g, '');
  bankValidate(inp.closest('.phone'));
});
document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone');
  if (!phone) return;
  if (phone.classList.contains('phone--ern')) {
    if (e.target.closest('.ern-statement')) { phone.classList.add('ern-at-stmt'); return ernCal(phone); }
    if (e.target.closest('.ern-stmt-back')) return phone.classList.remove('ern-at-stmt');
    const r = e.target.closest('.ern-rng');
    if (r) {
      phone.dataset.stmtRng = r.dataset.rng;
      if (r.dataset.rng === 'custom' && !phone.dataset.stmtFrom) phone.dataset.stmtMonth = '2026-12';
      return ernCal(phone);
    }
    const nav = e.target.closest('.ern-cal__nav');
    if (nav && !nav.disabled) {
      let [y, m] = (phone.dataset.stmtMonth || '2026-12').split('-').map(Number);
      m += +nav.dataset.dir; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; }
      phone.dataset.stmtMonth = `${y}-${String(m).padStart(2, '0')}`;
      return ernCal(phone);
    }
    const day = e.target.closest('.ern-cal__grid button');
    if (day && !day.disabled) {
      const d = day.dataset.d, { stmtFrom: a, stmtTo: b } = phone.dataset;
      if (!a || b) { phone.dataset.stmtFrom = d; delete phone.dataset.stmtTo; }      // start a new range
      else if (d < a) { phone.dataset.stmtFrom = d; }
      else phone.dataset.stmtTo = d;
      return ernCal(phone);
    }
    if (e.target.closest('.ern-dl')) {
      const txt = phone.querySelector('.ern-stmt-sub').textContent;
      phone.classList.remove('is-hs-open', 'ern-at-stmt');
      return refToast(phone, `Statement downloaded · ${txt}`);
    }
    if (e.target.closest('.ern-bank-row')) { phone.classList.remove('is-hs-open'); return navigate(phone, 'Bank Account'); }
  }
  if (e.target.closest('.bank-back')) return navigate(phone, pages[phone.dataset.ernPage] ? phone.dataset.ernPage : 'Earnings');
  if (e.target.closest('.bank-change')) { phone.dataset.bankfBack = 'Bank Account'; return navigate(phone, 'Change Bank Account'); }
  if (e.target.closest('.bankf-back')) return navigate(phone, pages[phone.dataset.bankfBack] ? phone.dataset.bankfBack : 'Bank Account');
  if (e.target.closest('.ern-add-bank')) { phone.dataset.bankfBack = pageOf(phone); return navigate(phone, 'Change Bank Account'); }
  if (e.target.closest('.ern-to-chargers')) return hostOpen(phone, 'My Chargers', { mcBack: pageOf(phone) });
  if (e.target.closest('.bankf-go')) {
    const b = bankValidate(phone);
    if (!b || phone.classList.contains('is-busy')) return;
    phone.classList.add('is-busy');
    phone.querySelector('.bankf-go__t').textContent = 'Verifying…';
    setTimeout(() => {
      if (pageOf(phone) !== 'Change Bank Account') return;
      const wasNone = !!phone.dataset.bankNone;
      phone.dataset.bank = JSON.stringify(b);
      delete phone.dataset.bankNone;
      if (wasNone) phone.dataset.ernPage = 'Earnings';            // held payouts are released
      navigate(phone, 'Bank Account');
      refToast(phone, wasNone ? 'Bank account added · ₹3,240 on its way' : 'Bank account verified and saved');
    }, 1400);
  }
});

// ----- Earnings modes: normal / no bank account / no earnings yet -----
const ERN_MODE = {
  normal: ['₹12,480', 'up', '18% vs November', '64', '412 kWh', '98%'],
  nobank: ['₹3,240', 'hold', 'On hold · add a bank account', '18', '186 kWh', '99%'],
  new: ['₹0', 'none', 'No sessions yet this month', '0', '0 kWh', '—'],
};
const ERN_D_ICON = { up: '<path d="m6 14 6-6 6 6"/>', hold: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>', none: '' };
function ernPaint(phone) {
  const mode = phone.classList.contains('ern-nobank') ? 'nobank' : phone.classList.contains('ern-new') ? 'new' : 'normal';
  const [v, k, d, se, en, up] = ERN_MODE[mode];
  phone.querySelector('.ern-stat__v').textContent = v;
  const del = phone.querySelector('.ern-stat__d');
  del.className = `ern-stat__d${k === 'up' ? '' : ` is-${k}`}`;
  del.innerHTML = (k === 'none' ? '' : `<svg viewBox="0 0 24 24">${ERN_D_ICON[k]}</svg>`) + d;
  phone.querySelectorAll('.ern-stat__row b').forEach((b, i) => { b.textContent = [se, en, up][i]; });
  const none = !!phone.dataset.bankNone || (mode === 'nobank' && !phone.dataset.bank);
  const b = bankGet(phone);
  phone.querySelectorAll('.ern-bank-name').forEach((el) => { el.textContent = none ? 'Add bank account' : `${b.bank} ••••${b.acc.slice(-4)}`; });
  phone.querySelectorAll('.ern-bank-row small').forEach((el) => { el.textContent = none ? 'Needed to receive payouts' : 'Verified · payouts go here'; });
  phone.querySelectorAll('.ern-empty__bank').forEach((el) => { el.textContent = `${b.bank} ••••${b.acc.slice(-4)}`; });
}
document.querySelectorAll('.phone--ern').forEach(ernPaint);

// ----- Charging history + transaction receipt -----
// pay: paid | refunding | refunded | due. Bill = energy × rate + session fee + 18% GST, minus any coupon.
const CHH = [
  { id: 's1', wd: 'Wed', month: 'December 2026', name: 'Kazam DC Charger - MP Krishna Mansion', addr: '1st Cross, KHB Colony, Koramangala', day: '16 Dec', date: '16 Dec 2026', from: '2:10 PM', to: '2:58 PM', dur: '48 min', kwh: 24.6, rate: 18, conn: 'CCS-2 · Gun 1 · 60 kW', opt: 'Full charge', stop: 'Stopped by you', soc: null, pay: 'refunding', method: 'UPI · aarav@okhdfc', held: 600, txn: 'KZP8813201', when: 'Reaches your bank by 19 Dec' },
  { id: 's2', wd: 'Mon', month: 'December 2026', name: 'Kazam AC Charger - HSR Sector 2', addr: '27th Main Rd, Sector 2, HSR Layout', day: '14 Dec', date: '14 Dec 2026', from: '7:05 PM', to: '9:20 PM', dur: '2 h 15 min', kwh: 15.8, rate: 12, conn: 'Type 2 · 7.4 kW', opt: 'By time · 2 h 15 min', coupon: ['EV20', 20], stop: 'Time limit reached', soc: null, pay: 'paid', method: 'Kazam Wallet', held: 0, txn: 'KZP8812977' },
  { id: 's3', wd: 'Fri', month: 'December 2026', name: 'Forum Mall', addr: 'Hosur Rd, Koramangala', day: '11 Dec', date: '11 Dec 2026', from: '11:30 AM', to: '12:12 PM', dur: '42 min', kwh: 18.2, rate: 20, conn: 'CCS-2 · Gun 2 · 30 kW', opt: 'By units · 18 kWh', stop: 'Unit limit reached', soc: null, pay: 'due', method: 'UPI · aarav@okhdfc', held: 0, txn: 'KZP8812540' },
  { id: 's4', wd: 'Sun', month: 'December 2026', name: 'ITPL Whitefield', addr: 'ITPL Main Rd, Whitefield', day: '6 Dec', date: '6 Dec 2026', from: '9:00 AM', to: '11:40 AM', dur: '2 h 40 min', kwh: 17.9, rate: 14, conn: 'Type 2 · 7.4 kW', opt: 'By amount · ₹400', stop: 'Vehicle fully charged', soc: null, pay: 'refunded', method: 'Kazam Wallet', held: 400, txn: 'KZP8811902', when: 'Credited to Kazam Wallet · 6 Dec' },
  { id: 's5', wd: 'Sat', month: 'November 2026', name: 'Kazam DC Charger - MP Krishna Mansion', addr: '1st Cross, KHB Colony, Koramangala', day: '28 Nov', date: '28 Nov 2026', from: '6:20 PM', to: '7:12 PM', dur: '52 min', kwh: 26.1, rate: 18, conn: 'CCS-2 · Gun 1 · 60 kW', opt: 'Full charge', stop: 'Vehicle fully charged', soc: [22, 80], pay: 'paid', method: 'UPI · aarav@okhdfc', held: 0, txn: 'KZP8809315' },
  { id: 's6', wd: 'Thu', month: 'November 2026', name: 'Kazam AC Charger - HSR Sector 2', addr: '27th Main Rd, Sector 2, HSR Layout', day: '19 Nov', date: '19 Nov 2026', from: '8:10 AM', to: '9:15 AM', dur: '1 h 05 min', kwh: 7.6, rate: 12, conn: 'Type 2 · 7.4 kW', opt: 'By time · 1 h', coupon: ['WEEKEND10', 10], stop: 'Time limit reached', soc: null, pay: 'paid', method: 'Kazam Wallet', held: 0, txn: 'KZP8808126' },
];
const CHH_PAY = { paid: ['Completed', 'done'], refunding: ['Refund processing', 'prog'], refunded: ['Refunded', 'done'], due: ['Payment due', 'due'] };
const inr2 = (n) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
function chhBill(x) {
  const energy = +(x.kwh * x.rate).toFixed(2), fee = 2, gst = +((energy + fee) * 0.18).toFixed(2);
  const grand = +(energy + fee + gst).toFixed(2), off = x.coupon ? x.coupon[1] : 0;
  return { grand, off, total: +(grand - off).toFixed(2) };
}
const CHH_MON = { Nov: 'November', Dec: 'December' };
const CHH_ICO = {
  paid: '<svg viewBox="0 0 24 24"><path d="m6.5 12.5 3.5 3.5 7.5-8"/></svg>',
  refunded: '<svg viewBox="0 0 24 24"><path d="M9 7.5 5.5 11 9 14.5"/><path d="M5.5 11H14a4.5 4.5 0 0 1 0 9h-2"/></svg>',
  refunding: '<svg viewBox="0 0 24 24"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9"/><path d="M4.5 4.5V9H9"/><path d="M12 8.5V12l2.5 1.5"/></svg>',
  due: '<svg viewBox="0 0 24 24"><path d="M12 7v6"/><circle cx="12" cy="16.8" r=".6"/></svg>',
};
const chhState = (phone, x) => (JSON.parse(phone.dataset.chhPaid || '[]').includes(x.id) ? 'paid' : x.pay);
function chhRender(phone) {
  const f = phone.dataset.chhFilter || 'all';
  const match = (st) => f === 'all' || (f === 'refund' && (st === 'refunding' || st === 'refunded')) || (f === 'due' && st === 'due');
  const counts = { all: 0, refund: 0, due: 0 };
  CHH.forEach((x) => { const st = chhState(phone, x); counts.all++; if (st === 'refunding' || st === 'refunded') counts.refund++; if (st === 'due') counts.due++; });
  phone.querySelectorAll('.chh-chips .mc-chip').forEach((c) => { c.classList.toggle('is-active', c.dataset.hf === f); c.querySelector('em').textContent = counts[c.dataset.hf]; });
  let html = '', month = '';
  CHH.forEach((x) => {
    const st = chhState(phone, x);
    if (!match(st)) return;
    if (x.month !== month) { html += `${month ? '</div>' : ''}<p class="chh-month__h">${x.month}</p><div class="chh-month">`; month = x.month; }
    const full = `${x.date.replace(/ (\w{3}) /, (m, mo) => ' ' + CHH_MON[mo] + ' ')} at ${x.from}`;
    html += `<button class="chh-tile" data-id="${x.id}"><span class="chh-st is-${st}" aria-label="${CHH_PAY[st][0]}">${CHH_ICO[st]}</span>
      <span class="chh-tile__main"><b class="chh-tile__name">${x.name}</b><small class="chh-tile__sub">${full}</small></span>
      <b class="chh-tile__amt">${inr2(chhBill(x).total)}</b></button>`;
  });
  phone.querySelector('.chh-list').innerHTML = (html ? html + '</div>' : '<p class="fav-none" style="display:block">No sessions match this filter</p>');
}
function chdFill(phone, id) {
  const x = CHH.find((s) => s.id === id); if (!x) return;
  const st = chhState(phone, x), b = chhBill(x), $ = (q) => phone.querySelector(q);
  phone.dataset.sess = id; phone.dataset.chdSt = st;
  $('.chd-when').textContent = `${x.wd}, ${x.day} · ${x.from}`;
  $('.chd-name').textContent = x.name;
  $('.chd-paid-k').textContent = st === 'due' ? 'Amount due' : 'Total paid';
  $('.chd-paid').textContent = inr2(b.total);
  $('.chd-txn').textContent = x.txn.replace('KZP', '');
  const [lab, k] = CHH_PAY[st];
  $('.chd-pill').className = `chd-pill amc-st is-${k}`; $('.chd-pill').textContent = lab;
  $('.chd-dur').textContent = x.dur; $('.chd-kwh').textContent = `${x.kwh} kWh`; $('.chd-rate').textContent = `₹${x.rate}/kWh`;
  phone.classList.toggle('chd-has-soc', !!x.soc);
  if (x.soc) $('.chd-soc').textContent = `${x.soc[0]}% → ${x.soc[1]}%`;
  $('.chd-grand').textContent = inr2(b.grand);
  phone.classList.toggle('chd-has-coupon', !!x.coupon);
  if (x.coupon) { $('.chd-coupon__k').textContent = `Coupon applied · ${x.coupon[0]}`; $('.chd-coupon__v').textContent = `− ${inr2(b.off)}`; }
  const paidLate = st === 'paid' && x.pay === 'due';
  $('.chd-method__v').textContent = paidLate ? 'Kazam Wallet' : x.method.split(' · ')[0];
  phone.classList.toggle('chd-has-refund', !!x.held && st !== 'due' && !paidLate);
  if (x.held) {
    $('.chd-refund__k').innerHTML = `Refund of unused amount<small>${x.when}</small>`;
    $('.chd-refund__v').textContent = inr2(+(x.held - b.total).toFixed(2));
  }
  $('.chd-alert__t').textContent = st === 'due' ? `Your UPI payment didn’t go through. Pay ${inr2(b.total)} to clear it before your next session.` : '';
  $('.chd-paynow__t').textContent = phone.classList.contains('is-busy') ? 'Processing…' : `Pay ${inr2(b.total)}`;
  const fb = fbGet(phone, id);
  phone.querySelectorAll('.chd-star').forEach((s) => s.classList.toggle('is-on', +s.dataset.v <= fb.r));
  phone.classList.toggle('chd-rated', fb.r > 0);
  $('.chd-rate-t').textContent = fb.r ? 'Thanks for your feedback' : 'Rate your charging experience';
}
// Feedback sheet: the star tapped opens it; pills switch between "what went wrong" (1–3) and "what you liked" (4–5).
const FB_WORD = ['', 'Terrible', 'Poor', 'Okay', 'Good', 'Excellent'];
const FB_LOW = ['Charger not working', 'Slow charging', 'Charger was occupied', 'Payment issue', 'Hard to find', 'Wrong pricing', 'Unsafe or dirty spot', 'App issue'];
const FB_HIGH = ['Fast charging', 'Easy to find', 'Smooth payment', 'Fair pricing', 'Clean & safe spot', 'Helpful host', 'Good amenities'];
const fbGet = (phone, id) => { const v = JSON.parse(phone.dataset.chhRate || '{}')[id]; return v && typeof v === 'object' ? v : { r: 0, picks: [], note: '' }; };
function fbPaint(phone) {
  const r = +phone.dataset.fbR || 0, picks = JSON.parse(phone.dataset.fbPicks || '[]');
  phone.querySelectorAll('.fb-star').forEach((s) => s.classList.toggle('is-on', +s.dataset.v <= r));
  phone.querySelector('.fb-word').textContent = FB_WORD[r];
  phone.querySelector('.fb-word').dataset.r = r;
  phone.querySelector('.fb-q').textContent = r <= 3 ? 'What went wrong?' : 'What did you like?';
  phone.querySelector('.fb-pills').innerHTML = (r <= 3 ? FB_LOW : FB_HIGH).map((t) => `<button class="fb-pill${picks.includes(t) ? ' is-on' : ''}">${t}</button>`).join('');
}
function fbOpen(phone, r, seed) {
  const x = CHH.find((s) => s.id === phone.dataset.sess); if (!x) return;
  const prev = seed || fbGet(phone, x.id);
  const keep = prev.r && (prev.r <= 3) === (r <= 3);
  phone.dataset.fbR = r;
  phone.dataset.fbPicks = JSON.stringify(keep ? prev.picks : []);
  phone.querySelector('.fb-sub').textContent = x.name;
  phone.querySelector('.fb-note textarea').value = keep ? (prev.note || '') : '';
  fbPaint(phone);
  phone.classList.add('is-hs-open');
}
document.querySelectorAll('.phone--chd[data-fb-demo]').forEach((p) => { const d = JSON.parse(p.dataset.fbDemo); fbOpen(p, d.r, { ...d, note: '' }); });
document.querySelectorAll('.phone--chh').forEach(chhRender);
document.querySelectorAll('.phone--chd').forEach((p) => chdFill(p, p.dataset.sess));
function chhPrep(phone) {
  const pg = pageOf(phone);
  if (pg === 'Charging History') chhRender(phone);
  if (pg === 'Session Details') chdFill(phone, phone.dataset.sess || 's2');
}
document.addEventListener('click', (e) => {
  const phone = e.target.closest('.phone');
  if (!phone) return;
  const entry = e.target.closest('.pf-tile, .pf2-row, .more-item');
  if (entry && /^Charg(e|ing) History/i.test(entry.textContent.trim())) { phone.dataset.chhBack = pageOf(phone); delete phone.dataset.chhFilter; return navigate(phone, 'Charging History'); }
  if (e.target.closest('.chh-back')) { const b = phone.dataset.chhBack; return navigate(phone, b && pages[b] && b !== 'Charging History' ? b : 'Home'); }
  const chip = e.target.closest('.chh-chips .mc-chip');
  if (chip) { phone.dataset.chhFilter = chip.dataset.hf; return chhRender(phone); }
  const tile = e.target.closest('.chh-tile');
  if (tile) { phone.dataset.sess = tile.dataset.id; return navigate(phone, 'Session Details'); }
  if (!phone.classList.contains('phone--chd')) return;
  if (e.target.closest('.chd-back')) return navigate(phone, 'Charging History');
  if (e.target.closest('.chd-copy')) return refToast(phone, 'Transaction ID copied');
  if (e.target.closest('.chd-invoice')) return refToast(phone, 'Receipt downloaded');
  if (e.target.closest('.chd-share')) return refToast(phone, 'Receipt ready to share');
  if (e.target.closest('.chd-support')) { phone.dataset.hsBack = 'Session Details'; return navigate(phone, 'Help & Support'); }
  const star = e.target.closest('.chd-star');
  if (star) return fbOpen(phone, +star.dataset.v);
  if (e.target.closest('.fb-scrim, .fb-close')) return phone.classList.remove('is-hs-open');
  const fs = e.target.closest('.fb-star');
  if (fs) {
    const was = +phone.dataset.fbR, now = +fs.dataset.v;
    if ((was <= 3) !== (now <= 3)) phone.dataset.fbPicks = '[]';
    phone.dataset.fbR = now; return fbPaint(phone);
  }
  const pill = e.target.closest('.fb-pill');
  if (pill) {
    const picks = JSON.parse(phone.dataset.fbPicks || '[]'), t = pill.textContent, i = picks.indexOf(t);
    if (i < 0) picks.push(t); else picks.splice(i, 1);
    phone.dataset.fbPicks = JSON.stringify(picks);
    return pill.classList.toggle('is-on', i < 0);
  }
  if (e.target.closest('.fb-send')) {
    const rates = JSON.parse(phone.dataset.chhRate || '{}');
    rates[phone.dataset.sess] = { r: +phone.dataset.fbR, picks: JSON.parse(phone.dataset.fbPicks || '[]'), note: phone.querySelector('.fb-note textarea').value.trim() };
    phone.dataset.chhRate = JSON.stringify(rates);
    phone.classList.remove('is-hs-open');
    chdFill(phone, phone.dataset.sess);
    return refToast(phone, 'Thanks for your feedback');
  }
  if (e.target.closest('.chd-paynow') && !phone.classList.contains('is-busy')) {
    phone.classList.add('is-busy');
    phone.querySelector('.chd-paynow__t').textContent = 'Processing…';
    setTimeout(() => {
      if (pageOf(phone) !== 'Session Details') return;
      const paid = JSON.parse(phone.dataset.chhPaid || '[]'); paid.push(phone.dataset.sess);
      phone.dataset.chhPaid = JSON.stringify(paid);
      phone.classList.remove('is-busy');
      chdFill(phone, phone.dataset.sess);
      refToast(phone, 'Payment successful');
    }, 1300);
  }
});

// ----- Profile · theme (System | Light | Dark) -----
// One setting with the toolbar: Light/Dark here = toolbar Light/Dark; System follows the computer's appearance.
function themePaint(phone) {
  const t = localStorage.getItem('theme-pref') === 'system' ? 'system' : phone.dataset.theme || 'light';
  phone.querySelectorAll('.pf-theme button').forEach((b) => { b.classList.toggle('is-on', b.dataset.t === t); b.setAttribute('aria-checked', b.dataset.t === t); });
}
function themeApply(t) {
  if (t === 'system') { localStorage.setItem('theme-pref', 'system'); setMode(sysDark.matches ? 'dark' : 'light', true); }
  else setMode(t);
  demoTheme();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.pf-theme button');
  if (b) themeApply(b.dataset.t);
});
sysDark.addEventListener('change', () => { if (localStorage.getItem('theme-pref') === 'system') themeApply('system'); });

const demo = document.getElementById('demo');
const demoDevice = document.getElementById('demoDevice');
const demoJump = document.getElementById('demoJump');
const viewButtons = document.querySelectorAll('.segmented button[data-view]');
let demoPhone = null;
function demoTheme() {
  if (!demoPhone) return;
  demoPhone.dataset.theme = localStorage.getItem('design-mode') === 'dark' ? 'dark' : 'light';
  themePaint(demoPhone);
}
function demoGo(name) {
  navigate(demoPhone, name);
  demoJump.value = [...demoJump.options].some((o) => o.value === name) ? name : demoJump.value;
  if (name === 'Splash') {                                // splash plays, then moves on by itself
    const run = String(Date.now());
    demoPhone.dataset.splashRun = run;
    setTimeout(() => { if (demoPhone.dataset.splashRun === run && pageOf(demoPhone) === 'Splash') navigate(demoPhone, 'Login'); }, 3200);
  }
}
function demoStart(name = 'Splash') {
  demoPhone = document.createElement('div');
  demoPhone.className = 'phone';
  demoTheme();
  demoDevice.replaceChildren(demoPhone);
  demoGo(name);
}
function demoFit() {
  const top = document.querySelector('.toolbar').offsetHeight;
  demoDevice.style.zoom = Math.min(1, (window.innerHeight - top - 56) / 864);
}
function setView(view) {
  const on = view === 'demo';
  document.body.classList.toggle('is-demo', on);
  canvas.style.display = on ? 'none' : '';
  demo.hidden = !on;
  viewButtons.forEach((b) => b.classList.toggle('is-active', b.dataset.view === view));
  localStorage.setItem('design-view', view);
  if (on) { demoFit(); if (!demoPhone) demoStart(); }
}
viewButtons.forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
modeButtons.forEach((b) => b.addEventListener('click', demoTheme));
document.addEventListener('keydown', (e) => { if (!e.target.matches('input, textarea, select')) demoTheme(); });
document.getElementById('demoRestart').addEventListener('click', () => demoStart());
demoJump.addEventListener('change', () => demoStart(demoJump.value));
window.addEventListener('resize', () => { if (!demo.hidden) demoFit(); });
setView(localStorage.getItem('design-view') || 'canvas');
