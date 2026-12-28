'use strict';
const $ = s => document.querySelector(s), DAY = 864e5;
const mac = window.webkit?.messageHandlers?.slate;
const send = (cmd, x = {}) => mac && mac.postMessage({ cmd, ...x });
const prefs = window.__prefs || JSON.parse(localStorage.getItem('slate') || '{}');
const keep = (k, v) => { prefs[k] = v; mac ? send('prefs', { json: JSON.stringify(prefs) }) : localStorage.setItem('slate', JSON.stringify(prefs)); };
const calm = matchMedia('(prefers-reduced-motion: reduce)'), solid = matchMedia('(prefers-reduced-transparency: reduce)');
const lerp = (a, b, k) => a + (b - a) * k, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// ── words ────────────────────────────────────────────────────────────────
const LIGHT = { needs: [1, .74, .36], working: [.60, .85, 1], done: [.50, .93, .74], failed: [1, .50, .46], idle: [1, 1, 1] };
const MODE = { needs: 2, working: 1, done: 3, failed: 2, idle: 0 }, RANK = { needs: 0, failed: 1, working: 2, done: 3, idle: 4 };
const maker = d => d.app === 'codex' ? 'Codex' : 'Claude';
// Which app a thread belongs to: a spark for Claude, a prompt for Codex. Plain shapes, not either company's logo.
const MARK = { Claude: 'M8 2.2v11.6M2.2 8h11.6M3.9 3.9l8.2 8.2M12.1 3.9l-8.2 8.2', Codex: 'M3 4.2 7 8l-4 3.8M8.6 12h4.6' };
function mark(e, d) { const m = maker(d); if (e.title === m) return; e.title = m; e.dataset.app = m; e.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${MARK[m]}"/></svg>`; }
// The interface is in English, but the order of day and month follows the Mac's region.
const LOCALE = 'en-' + (window.__region || new Intl.Locale(navigator.language).maximize().region || 'GB');
const date = t => new Date(t).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' });
function span(ms) { const m = Math.floor(ms / 6e4); return m < 1 ? '' : m < 60 ? m + 'm' : m < 1440 ? Math.floor(m / 60) + 'h' : Math.floor(m / 1440) + 'd'; }
function ago(t) { const d = Date.now() - t; if (d < 6e4) return 'just now'; return d < 7 * DAY ? span(d) + ' ago' : date(t); }
function status(d) {
  if (isDone(d)) return 'Done';
  if (d.status === 'needs') return 'Needs you';
  if (d.status === 'working') return ('Working ' + span(Date.now() - d.since)).trim();
  if (d.status === 'done') return 'Finished';
  if (d.status === 'failed') return 'Stopped';
  return ago(d.active);
}
// A glance needs words, so skip lines that are only rules or symbols.
const glance = t => (t.split('\n').filter(l => /[\p{L}\p{N}]/u.test(l)).join(' ') || t).replace(/\s+/g, ' ').trim().slice(0, 420);

// ── state ────────────────────────────────────────────────────────────────
const cards = new Map(); let all = [], shown = [], filter = 'now', query = '', sel = null, hot = null, focus = null, booted = false, loaded = false;
let W = innerWidth, H = innerHeight, zoom = prefs.zoom ?? 1, scroll = 0, scrollTo = 0, maxScroll = 0, wall = { head: 0 };
const SIZE = [[232, 178], [292, 206], [352, 232], [440, 262]], GAP = 14, TOP = 78, SIDE = 24, HEAD = 34;
const ptr = { x: W / 2, y: H / 2, on: 0, want: 0, mx: 0, my: 0 };
// Done clears a tile from Slate only. It holds until the thread moves again: a new message, a new turn or a new request.
const isDone = d => { const m = (prefs.done || {})[d.id]; return !!m && d.active <= m[0] + 1000 && (d.status === 'done' || d.status === 'idle' || d.since <= m[1] + 1000); };

// A new request can arrive on a much older conversation.
const activity = d => RANK[d.status] < 2 ? Math.max(d.active, d.since) : d.active;
// Keep the whole last weekday, even across local daylight-saving changes.
function expires(at, weekdays) {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  while (weekdays > 0) {
    date.setDate(date.getDate() + 1);
    if (date.getDay() !== 0 && date.getDay() !== 6) weekdays--;
  }
  return date.setDate(date.getDate() + 1);
}
const current = (d, now) => d.status === 'working' ||
  (d.task && d.status === 'done' ? now - d.active < DAY :
    (!d.task || d.status !== 'idle') && now < expires(activity(d), 3));

const FILTERS = [
  ['now', 'Now', d => current(d, Date.now())],
  ['needs', 'Needs you', d => d.status === 'needs' || d.status === 'failed'],
  ['working', 'Working', d => d.status === 'working'],
  ['done', 'Finished', d => d.status === 'done' && Date.now() - d.active < 14 * DAY],
  ['scheduled', 'Scheduled', d => !!d.task],
  ['earlier', 'Earlier', d => !d.task && !current(d, Date.now())],
  ['cleared', 'Done', null]];
const EMPTY = { now: 'No recent activity. Check Earlier or Scheduled.', needs: 'Nothing is waiting on you.', working: 'No agents are running right now.', done: 'You have seen everything that finished.',
  scheduled: 'No scheduled tasks have run.', earlier: 'No older conversations.', cleared: 'Tiles you mark done wait here.' };
const inFilter = (d, k) => k === 'cleared' ? isDone(d) : !isDone(d) && FILTERS.find(f => f[0] === k)[2](d);

// ── focus: the few threads to look at first ──────────────────────────────
// Defer only this request. A new turn or status can need attention immediately.
function deferred(d, now = Date.now()) {
  const m = prefs.later?.[d.id];
  return m && m.until > now && m.status === d.status && m.active === d.active && m.since === d.since;
}
function priority(d, now) {
  if (now < expires(activity(d), 1)) {
    if (d.status === 'needs') return 0;
    if (d.status === 'failed') return 1;
    if (d.status === 'done' && !d.task) return 2;
  }
  return Infinity;
}
function leads(pool, now = Date.now()) {
  const ready = pool.filter(d => priority(d, now) < Infinity && !deferred(d, now));
  // Keep reviews separate until every blocker has been handled or deferred.
  const blockers = ready.filter(d => priority(d, now) < 2);
  const batch = blockers.length ? blockers : ready;
  batch.sort((a, b) => priority(a, now) - priority(b, now) ||
    activity(b) - activity(a) || a.id.localeCompare(b.id));
  return new Set(batch.slice(0, 3));
}

// ── feedback: haptics and optional sound ─────────────────────────────────
let ac = null;
function tone(f, len, vol, to = f) {
  if (!prefs.sound) return; ac ||= new AudioContext(); if (ac.state === 'suspended') ac.resume();
  const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine';
  o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .004); g.gain.exponentialRampToValueAtTime(1e-4, t + len);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len);
}
const feel = {
  over() { send('haptic', { kind: 'light' }); tone(2100, .035, .010); },
  press() { send('haptic', { kind: 'firm' }); tone(420, .07, .05, 300); },
  open() { tone(300, .20, .07, 620); tone(1240, .30, .018); }, shut() { tone(560, .15, .05, 260); },
  done() { tone(784, .5, .05); setTimeout(() => tone(1175, .7, .04), 110); }, needs() { tone(660, .18, .06); setTimeout(() => tone(660, .3, .06), 170); }
};

// ── cards ────────────────────────────────────────────────────────────────
function make(d) {
  const e = el('div', 'card'); e.tabIndex = 0; e.setAttribute('role', 'group'); e.dataset.id = d.id;
  const top = el('span', 'top'), n = el('span', 'n'), t = el('h2'), s = el('span', 'st'), app = el('span', 'app'); mark(app, d); top.append(n, app, t, s);
  const th = el('div', 'thread'), line = el('span', 'line'); const flow = el('i'); line.append(flow);
  const msg = c => { const m = el('div', 'm ' + c), k = el('small'), p = el('p'); m.append(k, p); return { m, k, p }; };
  const a = msg('a'), b = msg('b'), note = el('div', 'note'); th.append(line, a.m, b.m); const tick = el('button', 'tick'); tick.type = 'button'; tick.tabIndex = -1; tick.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path class="ok" d="M3.6 8.4 6.7 11.4 12.5 5"/><path class="back" d="M6.2 4 3.4 6.8l2.8 2.8M3.8 6.8h5.4a3.2 3.2 0 0 1 0 6.4H7"/></svg>';
  e.append(top, th, note, tick); $('#wall').append(e);
  return { id: d.id, d, e, n, t, s, a, b, line, flow, th, note, tick, out: false, x: 0, y: 0, w: 0, h: 0, vx: 0, vy: 0, vw: 0, vh: 0, tx: 0, ty: 0, tw: 0, th_: 0, z: .8, vz: 0, o: 0, rx: 0, ry: 0, vrx: 0, vry: 0,
    hov: 0, pick: 0, fresh: true, wait: 0, seed: Math.random() * 6.28, kicks: [], light: [...LIGHT[d.status]], on: false, op: -1 };
}
const put = (n, t) => { if (n.textContent !== t) n.textContent = t; };
function fill(c) {
  const d = c.d, one = !d.last || d.first && d.last.at === d.first.at, cleared = isDone(d); c.e.dataset.s = cleared ? 'idle' : d.status; c.e.classList.toggle('cleared', cleared);
  c.tick.hidden = d.status === 'working'; c.tick.title = cleared ? 'Bring back' : 'Done'; c.tick.setAttribute('aria-label', (cleared ? 'Bring back ' : 'Mark done: ') + d.title);
  put(c.t, d.title); put(c.s, status(d));
  let a = d.first, b = d.last, la = d.auto ? 'Runs on a schedule' : 'First, ', lb = 'Last, ';
  if (d.auto) { if (!b && d.runs) { b = { text: d.runs[0].text || 'No summary yet', at: d.runs[0].at }; lb = 'Latest run, '; } } else if (a) la += ago(a.at);
  if (one && !d.auto) { b = d.first; a = null; lb = 'Only message, '; }
  c.a.m.hidden = !a; c.line.hidden = !a || !b; c.b.m.hidden = !b;
  if (a) { put(c.a.k, la); put(c.a.p, glance(a.text)); }
  if (b) { put(c.b.k, lb + ago(b.at)); put(c.b.p, glance(b.text)); }
  put(c.note, d.note || ''); c.note.hidden = !d.note;
  c.e.setAttribute('aria-label', `${d.title}. ${maker(d)}. ${status(d)}. ${d.note || ''} ${a ? 'First: ' + glance(a.text) + '.' : ''} ${b ? 'Last: ' + glance(b.text) : ''}`);
}
/** Fit the thread line and the number of text rows to each card. Reads first, then writes. */
function fit(list) {
  const r = list.map(c => { const b = c.b.m.hidden ? 0 : c.b.m.offsetTop; return [b, c.th.clientHeight]; });
  list.forEach((c, i) => { const [b, h] = r[i]; c.line.style.height = Math.max(0, b - 11) + 'px'; c.e.style.setProperty('--lines', Math.max(1, Math.floor((h - b - 15) / 19))); });
}

// The two headings that split the wall. They scroll with the tiles and move on the same spring.
const signs = ['Focus', 'Everything else'].map((name, i) => { const e = el('div', i ? 'sign rule' : 'sign'), t = el('h2', '', name), n = el('b'), needs = el('em'); t.append(n, needs); e.append(t); e.hidden = true; $('#wall').append(e); return { e, n, needs, y: 0, vy: 0, ty: 0, o: 0 }; });
function sign(s, y) { if (y == null) { s.e.hidden = true; return; } if (s.e.hidden) { s.e.hidden = false; s.y = y; s.vy = 0; s.o = 0; } s.ty = y; }

function arrange(refit = false) {
  const q = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = d => `${d.title} ${maker(d)} ${d.folder} ${d.first?.text || ''} ${d.last?.text || ''} ${d.note} ${d.detail}`.toLowerCase();
  const pool = q.length ? all.filter(d => { const h = hay(d); return q.every(w => h.includes(w)); }) : all.filter(d => inFilter(d, filter));
  const lead = filter === 'now' && !q.length ? leads(pool) : new Set();
  const rest = pool.filter(d => !lead.has(d));
  rest.sort((a, b) => RANK[a.status] - RANK[b.status] || b.active - a.active);
  shown = [...lead, ...rest].map(d => d.id);

  const spots = [], room = W - SIDE * 2; let end = TOP;
  /** Lays out the next `n` tiles in rows, from `end` down. */
  const grid = (n, [mw, h]) => {
    const cols = Math.max(1, Math.floor((room + GAP) / (mw + GAP))), w = Math.min((room - GAP * (cols - 1)) / cols, mw * 1.6), left = (W - (w * cols + GAP * (cols - 1))) / 2;
    for (let i = 0; i < n; i++) spots.push({ x: left + i % cols * (w + GAP) + w / 2, y: end + Math.floor(i / cols) * (h + GAP) + h / 2, w, h });
    end += Math.ceil(n / cols) * (h + GAP);
  };
  wall.head = lead.size ? HEAD : 0;
  sign(signs[0], lead.size ? end : null);
  if (lead.size) {
    put(signs[0].n, lead.values().next().value.status === 'done' ? 'Ready to review' : 'Needs action');
    end += HEAD; grid(lead.size, SIZE[Math.min(zoom + 1, SIZE.length - 1)]); end += 12;
  }
  sign(signs[1], lead.size && rest.length ? end : null);
  if (lead.size && rest.length) {
    end += HEAD;
    const n = rest.filter(d => RANK[d.status] < 2).length;
    put(signs[1].n, String(rest.length)); put(signs[1].needs, n ? `${n} ${n > 1 ? 'need' : 'needs'} you` : '');
  }
  grid(rest.length, SIZE[zoom]);

  const on = new Set(shown), late = []; let moved = false;
  shown.forEach((id, i) => {
    const c = cards.get(id), { x, y, w, h } = spots[i]; moved ||= !c.on || c.tx !== x || c.ty !== y || c.tw !== w || c.th_ !== h; c.tx = x; c.ty = y; put(c.n, String(i + 1));
    if (c.tw !== w || c.th_ !== h || refit) { c.tw = w; c.th_ = h; c.e.style.width = w + 'px'; c.e.style.height = h + 'px'; late.push(c); }
    if (!c.on) { c.on = true; c.out = false; c.e.hidden = false; late.push(c);
      if (c.o < .02) { c.x = c.tx; c.y = c.ty + 46; c.w = w; c.h = h; c.z = .84; c.vz = 0; c.wait = calm.matches ? 0 : Math.hypot(c.tx - ptr.x, (c.ty - scroll - ptr.y)) / 2600 + (c.fresh && !booted ? .12 : 0); }
      c.fresh = false; }
  });
  for (const c of cards.values()) if (!on.has(c.id) && c.on) { c.on = false; moved = true; if (sel === c.id) sel = null; }
  if (moved) stir();
  if (late.length) fit(late);
  // Tab and screen readers follow the same order the eye does.
  const order = lead.size + ':' + shown; if (order !== wall.order) { wall.order = order; const act = document.activeElement; const es = shown.map(id => cards.get(id).e); $('#wall').append(signs[0].e, ...es.slice(0, lead.size), signs[1].e, ...es.slice(lead.size)); if (act?.classList.contains('card')) act.focus({ preventScroll: true }); }
  maxScroll = Math.max(0, end + 10 - H);
  $('#empty').hidden = !!shown.length; put($('#empty'), !loaded ? 'Reading your threads…' : !all.length ? 'No Claude or Codex threads found on this Mac. If macOS asked to let Slate read files from other apps, allow it and reopen Slate.' : q.length ? `Nothing matches “${query}”.` : EMPTY[filter]); bar();
}

/** New truth from disk. */
function update(list) {
  const seen = new Set(), changed = [], n0 = all.length;
  for (const d of list) {
    seen.add(d.id); let c = cards.get(d.id), was = c?.d.status;
    if (!c) { c = make(d); cards.set(d.id, c); }
    const sig = JSON.stringify(d); if (sig !== c.sig) { c.sig = sig; c.d = d; fill(c); changed.push(c); }
    if (booted && was && was !== d.status) {
      if (d.status === 'done' || was === 'working' && d.status === 'idle') { ring(c, .8); feel.done(); }
      if (d.status === 'needs') { ring(c, 1); feel.needs(); }
    }
  }
  for (const [id, c] of cards) if (!seen.has(id)) { if (focus === id) shut(); c.e.remove(); cards.delete(id); }
  all = list; if (!changed.length && loaded && list.length === n0) return; loaded = true; arrange(); fit(changed.filter(c => c.on));
  badge(); booted = true;
  if (focus && changed.some(c => c.id === focus)) detail();
}
const ring = (c, k) => c.on && splash(c.x, c.y - scroll, k);

// ── top bar ──────────────────────────────────────────────────────────────
const thumb = { x: 0, w: 60, vx: 0, vw: 0, tx: 0, tw: 60, pw: 0 }; let panes = [];
function bar() {
  const nav = $('#filters');
  for (const [k, name] of FILTERS) {
    const n = all.filter(d => inFilter(d, k)).length; let b = nav.querySelector(`[data-k=${k}]`);
    if (!b) { b = el('button', '', name); b.type = 'button'; b.dataset.k = k; b.append(el('b')); b.onclick = () => { pick(k); feel.press(); }; nav.append(b); }
    put(b.lastChild, String(n)); b.classList.toggle('on', n > 0); b.setAttribute('aria-pressed', filter === k && !query);
    b.hidden = k === 'cleared' && !n && filter !== k;
  }
  measure();
}
function measure() {
  const b = $('#filters').querySelector(`[data-k=${filter}]`); if (!b) return;
  thumb.tx = b.offsetLeft; thumb.tw = b.offsetWidth; thumb.pw ||= (thumb.x = thumb.tx, thumb.w = thumb.tw);
  panes = [...document.querySelectorAll('#bar .pane')].map(e => { const r = e.getBoundingClientRect(); return { e, r, hov: 0 }; });
}
function pick(k) { if (query) { query = ''; $('#q').value = ''; } filter = k; scrollTo = 0; sel = null; arrange(); }

// ── one thread, opened up ────────────────────────────────────────────────
let fA = 0, fV = 0, box = { x: 0, y: 0, w: 0, h: 0 };
function detail() {
  const c = cards.get(focus); if (!c) return; const d = c.d, B = $('#f-body'), keepTop = B.dataset.id === d.id ? B.scrollTop : 0; $('#focus').dataset.s = d.status;
  put($('#f-n'), c.n.textContent); mark($('#f-app'), d); put($('#f-title'), d.title); put($('#f-status'), status(d));
  put($('#f-meta'), [maker(d), d.folder || (d.terminal ? 'Terminal' : 'No folder'), d.runs ? `${d.runs.length} ${d.runs.length > 1 ? 'runs' : 'run'}` : `${d.count} ${d.count === 1 ? 'message' : 'messages'} from you`, d.pr && 'PR ' + d.pr, d.runs ? 'latest ' + ago(d.runs[0].at) : d.created && 'started ' + date(d.created)].filter(Boolean).join('  ·  '));
  B.replaceChildren(); B.dataset.id = d.id;
  const th = el('div', 'thread'), line = el('span', 'line'); line.append(el('i')); th.append(line);
  const one = !d.last || d.first && d.first.at === d.last.at;
  const add = (cls, label, m) => { const x = el('div', 'm ' + cls); x.append(el('small', '', label), el('p', '', m.text)); th.append(x); return x; };
  if (d.auto) { add('a', 'Runs on a schedule', d.first); if (d.last) add('b', 'Your last message, ' + ago(d.last.at), d.last); }
  else if (one && d.first) add('b', 'Your only message, ' + ago(d.first.at), d.first);
  else if (d.first) { add('a', 'Your first message, ' + ago(d.first.at), d.first); add('b', 'Your last message, ' + ago(d.last.at), d.last); }
  B.append(th);
  const block = (label, text) => { const s = el('div', 'stand'); s.append(el('small', '', label)); if (text) s.append(el('p', '', text)); B.append(s); return s; };
  if (d.note) block(d.status === 'failed' ? 'Why it stopped' : 'What it needs from you', d.note);
  if (d.runs) { const s = block('Runs'), r = el('div', 'runs'); for (const x of d.runs.slice(0, 12)) { const b = el('button'); b.type = 'button'; b.append(el('span', '', ago(x.at)), el('span', '', x.text || 'No summary')); b.onclick = () => launch(d, x.link); r.append(b); } s.append(r); }
  else if (d.status !== 'working' && (d.recap || d.detail)) block(`Where ${maker(d)} left it`, d.recap || d.detail);
  laterButton(d);
  $('#f-open').hidden = !d.link && !d.resume; put($('#f-open span'), d.link ? 'Open in ' + maker(d) : 'Copy resume command'); put($('#f-hide'), isDone(d) ? 'Bring back' : 'Done'); $('#f-hide').hidden = d.status === 'working';
  const f = $('#focus'); f.hidden = false; f.style.width = Math.min(760, W - 80) + 'px'; f.style.maxHeight = H - 130 + 'px';
  const h = f.offsetHeight; box = { w: f.offsetWidth, h, x: W / 2, y: Math.max(TOP - 6 + h / 2, H * .5) };
  const bs = th.querySelectorAll('.m'); line.style.height = bs.length > 1 ? bs[1].offsetTop - 12 + 'px' : 0; B.scrollTop = keepTop;
  const fp = th.querySelector('.a p'); if (fp) { const mark = () => fp.classList.toggle('more', fp.scrollTop + fp.clientHeight < fp.scrollHeight - 4); fp.onscroll = mark; mark(); }
}
function openUp(id, x, y) {
  const c = cards.get(id); if (!c) return; if (focus && focus !== id) fA = Math.min(fA, .35);
  focus = sel = id; c.o = Math.max(c.o, .6); detail(); splash(x ?? c.x, y ?? c.y - scroll, .9); feel.open(); $('#f-open').focus({ preventScroll: true });
}
function shut() { if (!focus) return; focus = null; stir(); feel.shut(); document.activeElement?.blur(); }
function launch(d, link = d.link) {
  if (!link) {      // a Terminal session: nothing to click through to, so hand over the way back in
    if (!d.resume) return toast('This one is already open in Terminal.');
    mac ? send('copy', { text: d.resume }) : navigator.clipboard?.writeText(d.resume).catch(() => {}); feel.press(); shut(); return toast('Copied. Paste it in Terminal to pick this thread up again.');
  }
  const c = cards.get(d.id); if (c) splash(c.x, focus ? c.y : c.y - scroll, 1); feel.open();
  mac ? send('open', { url: link }) : toast('Opens this thread in ' + maker(d)); setTimeout(shut, 260);
}
function step(k) { const i = shown.indexOf(focus); if (i < 0 || !shown.length) return; const id = shown[(i + k + shown.length) % shown.length]; openUp(id, k > 0 ? W * .8 : W * .2, H / 2); reveal(id); }
let undo = null;
function laterButton(d) {
  const b = $('#f-later');
  b.hidden = isDone(d) || priority(d, Date.now()) === Infinity;
  put(b, deferred(d) ? 'Restore to Focus' : 'Skip Focus 1h');
}
$('#f-later').onclick = () => {
  const d = cards.get(focus).d, later = {};
  for (const x of all) if (x !== d && deferred(x)) later[x.id] = prefs.later[x.id];
  const skip = !deferred(d);
  if (skip) later[d.id] = { until: Date.now() + DAY / 24, active: d.active, since: d.since, status: d.status };
  keep('later', later); shut(); arrange();
  toast(skip ? 'Skipped in Focus for one hour. Still on the wall.' : 'Eligible for Focus again.');
};

function finish(d) {
  if (d.status === 'working') return toast('Still working. Mark it done when it stops.');
  const c = cards.get(d.id), was = isDone(d);
  const set = v => { const n = Object.fromEntries(Object.entries(prefs.done || {}).filter(([id]) => cards.has(id))); v ? n[d.id] = v : delete n[d.id]; keep('done', n); c.out = !!v; fill(c); arrange(); badge(); };
  const i = shown.indexOf(d.id), next = shown[i + 1] || shown[i - 1], keys = sel === d.id && !focus;
  c.e.classList.add('ticked'); ring(c, .55); was ? feel.press() : feel.done(); shut();
  const go = () => { c.e.classList.remove('ticked'); set(was ? null : [d.active, d.since]); if (keys && next) sel = next; };
  undo = () => { set(was ? [d.active, d.since] : null); undo = null; $('#toast').classList.remove('on'); feel.press(); };
  calm.matches ? go() : setTimeout(go, 150);
  toast(was ? 'Back on the wall' : 'Done. It returns if the thread moves again.', () => undo?.());
}
let lastBadge;
function badge() {
  const n = all.filter(d => d.status === 'needs' && inFilter(d, 'now')).length;
  if (n !== lastBadge) send('badge', { n });
  lastBadge = n;
}
let toastT; function toast(t, back) { const e = $('#toast'); e.replaceChildren(t); if (back) { const b = el('button', '', 'Undo'); b.type = 'button'; b.onclick = back; e.append(b); } e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 4200); }

// ── input ────────────────────────────────────────────────────────────────
function splash(x, y, k) { stir(); if (calm.matches) return; glass?.splash(x, y, k);
  for (const c of cards.values()) if (c.on) { const d = Math.hypot(c.x - x, c.y - scroll - y); c.kicks.push([d / 1500, k * 1.5 * Math.exp(-d / 620)]); } }
for (const k of ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'input', 'focusin']) addEventListener(k, stir, { passive: true, capture: true });
const cardAt = e => e.target.closest?.('.card'); let down = null;
addEventListener('pointermove', e => { ptr.x = e.clientX; ptr.y = e.clientY; ptr.want = 1; const id = focus ? null : cardAt(e)?.dataset.id || null; if (id !== hot) { hot = id; if (id) feel.over(); } }, { passive: true });
document.documentElement.addEventListener('pointerleave', () => { ptr.want = 0; hot = null; });
addEventListener('pointerdown', e => {
  if (e.button) return; const c = e.target.closest('.tick') ? null : cardAt(e);
  if (c && !focus) { down = c.dataset.id; feel.press(); }
  else if (!e.target.closest('button,input,label,.card,#focus,#toast')) { if (focus) shut(); else { splash(e.clientX, e.clientY, .7); if (e.clientY < 64) send('drag'); } }
});
addEventListener('pointerup', () => setTimeout(() => down = null));
addEventListener('dblclick', e => { if (e.clientY < 64 && !e.target.closest('button,input,label')) send('zoomWindow'); });
$('#wall').addEventListener('click', e => { const c = cardAt(e); if (!c || focus) return; if (e.target.closest('.tick')) return finish(cards.get(c.dataset.id).d); const d = cards.get(c.dataset.id).d; e.metaKey ? launch(d) : openUp(d.id, e.clientX || undefined, e.clientY || undefined); });
$('#wall').addEventListener('focusin', e => { const c = cardAt(e); if (c && c.matches(':focus-visible')) { sel = c.dataset.id; reveal(sel); } });
let pinch = 0;
addEventListener('wheel', e => {
  if (e.target.closest?.('#f-body')) return; e.preventDefault(); if (focus) return;
  if (e.ctrlKey) { pinch -= e.deltaY; if (Math.abs(pinch) > 24) { size(Math.sign(pinch)); pinch = 0; } return; }
  const out = scrollTo < 0 || scrollTo > maxScroll; scrollTo += e.deltaY * (e.deltaMode ? 18 : 1) * (out ? .3 : 1);
}, { passive: false });
function size(k) { const z = clamp(k ? zoom + k : 1, 0, SIZE.length - 1); if (z === zoom) return; zoom = z; keep('zoom', z); arrange(); send('haptic', { kind: 'firm' }); tone(500 + z * 120, .08, .04); if (sel) reveal(sel); }
function reveal(id) { const i = shown.indexOf(id); if (i < 0) return; const c = cards.get(id), t = c.ty - c.th_ / 2 - TOP - wall.head, b = c.ty + c.th_ / 2 + 24 - H; scrollTo = clamp(Math.min(Math.max(scrollTo, b), t), 0, maxScroll); }
/** The tile a row above or below, nearest to straight up or down. Rows can differ in width, so this goes by where tiles are. */
function beside(id, dy) {
  const c = cards.get(id), far = shown.map(k => cards.get(k)).filter(o => (o.ty - c.ty) * dy > 1); if (!far.length) return shown[dy > 0 ? shown.length - 1 : 0];
  return far.reduce((a, o) => (Math.abs(o.ty - c.ty) - Math.abs(a.ty - c.ty) || Math.abs(o.tx - c.tx) - Math.abs(a.tx - c.tx)) < 0 ? o : a).id;
}
function move(dx, dy) { const i = shown.indexOf(sel), id = i < 0 ? shown[0] : dy ? beside(sel, dy) : shown[clamp(i + dx, 0, shown.length - 1)]; if (!id) return; sel = id; ptr.want = 0; reveal(sel); feel.over(); }
let digits = '', digitT;
addEventListener('keydown', e => {
  const q = $('#q'), typing = document.activeElement === q, k = e.key, d = () => cards.get(focus || sel)?.d;
  if (e.metaKey) { if (k === 'z' && !typing && undo) undo(); else if (k === '=' || k === '+') size(1); else if (k === '-') size(-1); else if (k === '0') size(0); else if (k === 'f') { shut(); q.focus(); q.select(); } else return; return e.preventDefault(); }
  if (e.ctrlKey || e.altKey) return;
  if (k === 'Backspace' && !typing) { const x = cards.get(focus || sel || hot)?.d; if (x) finish(x); return e.preventDefault(); }
  if (k === 'Escape') { if (focus) shut(); else if (query || typing) { q.value = query = ''; q.blur(); arrange(); } else sel = null; return e.preventDefault(); }
  if (focus) {
    if (k === 'ArrowRight' || k === 'ArrowDown') step(1); else if (k === 'ArrowLeft' || k === 'ArrowUp') step(-1);
    else if (k === ' ' && document.activeElement === $('#f-open')) shut(); else return; return e.preventDefault();
  }
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
  if (arrows && !(typing && arrows[0] && query)) { if (typing) q.blur(); move(...arrows); return e.preventDefault(); }
  if (k === 'Enter') { const x = d() || typing && cards.get(shown[0])?.d; if (x) { launch(x); e.preventDefault(); } return; }
  if (typing || document.activeElement?.closest?.('#bar')) return;
  if (k === ' ') { if (sel) openUp(sel); return e.preventDefault(); }
  if (/^\d$/.test(k)) { digits += k; clearTimeout(digitT); digitT = setTimeout(() => digits = '', 650); const id = shown[+digits - 1] || shown[+(digits = k) - 1]; if (id) { sel = id; ptr.want = 0; reveal(id); feel.over(); } return; }
  if (k.length === 1) q.focus();
});
$('#q').addEventListener('input', e => { query = e.target.value.trim(); scrollTo = 0; sel = null; arrange(); });
$('#f-open').onclick = () => launch(cards.get(focus).d); $('#f-hide').onclick = () => finish(cards.get(focus).d); $('#f-prev').onclick = () => step(-1); $('#f-next').onclick = () => step(1);
$('#snd').onclick = e => { keep('sound', !prefs.sound); e.currentTarget.setAttribute('aria-pressed', !!prefs.sound); feel.open(); }; $('#snd').setAttribute('aria-pressed', !!prefs.sound);
function scene(i, x, y) { stir(); glass?.go(i, x, y); keep('scene', i); document.querySelectorAll('#lenses button').forEach((b, j) => b.setAttribute('aria-pressed', i === j)); }
SCENES.forEach((s, i) => { const b = el('button'); b.type = 'button'; b.title = s.name; b.setAttribute('aria-label', s.name); b.style.background = `radial-gradient(circle at 35% 25%, ${s.dot[0]}, ${s.dot[1]} 78%)`;
  b.onclick = () => { const r = b.getBoundingClientRect(); scene(i, r.x + 10, r.y + 10); feel.open(); }; $('#lenses').append(b); });

// ── every frame ──────────────────────────────────────────────────────────
function spring(o, p, v, to, k, d, dt) { o[v] += ((to - o[p]) * k - o[v] * d) * dt; o[p] += o[v] * dt; }
let last = 0, raf = 0, nap = 0, stirred = 0, pace = { front: true, seen: true, saver: false };
/** Frames a second worth drawing now. Full speed only just after input or while tiles move: drawing the scene is what heats the Mac. */
function rate(now) {
  if (!pace.seen || document.hidden) return 0;
  const quiet = now - stirred, k = pace.saver ? .5 : 1;
  return !pace.front ? 9 * k : quiet < 2000 ? (pace.saver ? 30 : Infinity) : quiet < 6000 ? 30 * k : 15 * k;
}
function next() {
  cancelAnimationFrame(raf); clearTimeout(nap); const now = performance.now(), fps = rate(now); if (!fps) return;
  const go = () => { raf = requestAnimationFrame(frame); }, wait = 1000 / fps - (now - last) - 3;
  wait > 0 ? nap = setTimeout(go, wait) : go();
}
/** Something is moving: go back to full speed at once. */
function stir() { const was = rate(performance.now()); stirred = performance.now(); if (rate(stirred) !== was) next(); }
const pane = (x, y, w, h, rx, ry, r, s, a, hov, mode, seed, L, s_) => [x, y, w / 2, h / 2, rx, ry, r, s, a, hov, mode, seed, L[0], L[1], L[2], s_];
function frame(now) {
  const full = rate(now) === Infinity, real = Math.min(.1, (now - last) / 1000 || .016), dt = Math.min(real, .034); last = now; const still = calm.matches; next();
  if (glass?.gl.isContextLost()) lose();
  // scrolling
  const lim = clamp(scrollTo, 0, maxScroll); if (lim !== scrollTo) scrollTo = lerp(scrollTo, lim, Math.min(1, dt * 11)), Math.abs(scrollTo - lim) < .3 && (scrollTo = lim);
  scroll = lerp(scroll, scrollTo, 1 - Math.pow(.0000002, dt));
  ptr.on = lerp(ptr.on, ptr.want, Math.min(1, dt * 9)); ptr.mx = lerp(ptr.mx, (ptr.x / W - .5) * 2, Math.min(1, dt * 3)); ptr.my = lerp(ptr.my, (ptr.y / H - .5) * 2, Math.min(1, dt * 3));
  // opened thread
  const F = focus && cards.get(focus); for (let i = 0; i < 2; i++) { fV += (((F ? 1 : 0) - fA) * 300 - fV * 31) * dt / 2; fA += fV * dt / 2; }
  const fEl = $('#focus'); if (!F && fA < .02 && !fEl.hidden) fEl.hidden = true;
  if (!fEl.hidden) { const a = clamp((fA - .42) / .5, 0, 1); fEl.style.opacity = F ? a : clamp((fA - .7) / .3, 0, 1); fEl.style.transform = `translate(${box.x - box.w / 2}px,${box.y - box.h / 2}px) scale(${.95 + .05 * fA})`; }
  const H_ = hot && !focus ? cards.get(hot) : null, out = [], over = [];
  let busy = 0; const run = (now % 1500) / 1500, flow = still ? '' : `translateY(${(run * run * (3 - 2 * run) * 370 - 100).toFixed(1)}%)`;      // the light on a working thread's line
  if (F?.d.status === 'working') $('#f-body .line i').style.transform = flow;
  for (const c of cards.values()) {
    if (c.d.status === 'working') busy++;
    if (!c.on && c.o < .01) { if (!c.e.hidden) { c.e.hidden = true; c.o = 0; } continue; }
    if (c.wait > 0) { c.wait -= dt; if (c.op !== 0) { c.e.style.opacity = 0; c.op = 0; } continue; }
    const me = c === H_, isF = c === F, away = !!F && !isF, vis = Math.abs(c.ty - scroll - H / 2) < H / 2 + 320 || isF;
    let tx = c.tx, ty = c.ty, tw = c.tw, th = c.th_, tz = c.on ? 1 : c.out ? .68 : .86, to = c.on ? 1 : 0, rx = 0, ry = 0;
    if (H_ && !me && !still) { const dx = c.tx - H_.tx, dy = c.ty - H_.ty, l = Math.hypot(dx, dy) + 1, p = 6.5 * Math.exp(-l / 330) * H_.hov; tx += dx / l * p; ty += dy / l * p; }
    if (me) { tz = down === c.id ? .955 : 1.028; if (!still) { rx = -clamp((ptr.y + scroll - c.y) / (c.h / 2), -1, 1) * .085; ry = clamp((ptr.x - c.x) / (c.w / 2), -1, 1) * .075; } }
    if (sel === c.id && !me && !F) tz = 1.022;
    if (isF) { tx = box.x; ty = box.y + scroll; tw = box.w; th = box.h; tz = 1; }
    if (away) { tx = lerp(tx, W / 2, .05); ty = lerp(ty, scroll + H / 2, .05); tz = .93; to = Math.min(to, .5); }
    if (c.kicks.length) c.kicks = c.kicks.filter(k => { k[0] -= dt; if (k[0] <= 0) c.vz -= k[1] * (isF ? .15 : 1); return k[0] > 0; });
    if (vis) {
      const K = isF ? 250 : 330, D = isF ? 27 : 30, h2 = dt / 2;
      for (let i = 0; i < 2; i++) { spring(c, 'x', 'vx', tx, K, D, h2); spring(c, 'y', 'vy', ty, K, D, h2); spring(c, 'w', 'vw', tw, K, D, h2); spring(c, 'h', 'vh', th, K, D, h2);
        spring(c, 'z', 'vz', tz, 420, 25, h2); spring(c, 'rx', 'vrx', rx, 300, 22, h2); spring(c, 'ry', 'vry', ry, 300, 22, h2); }
    } else { c.x = tx; c.y = ty; c.w = tw; c.h = th; c.z = tz; c.vx = c.vy = c.vw = c.vh = c.vz = 0; }
    c.o = lerp(c.o, to, Math.min(1, dt * 13)); c.hov = lerp(c.hov, me ? 1 : 0, Math.min(1, dt * 14)); c.pick = lerp(c.pick, sel === c.id && !F ? 1 : 0, Math.min(1, dt * 16));
    const L = c.out ? LIGHT.done : LIGHT[isDone(c.d) ? 'idle' : c.d.status]; for (let i = 0; i < 3; i++) c.light[i] = lerp(c.light[i], L[i], Math.min(1, dt * 5));
    const y = c.y - scroll; if (y < -c.h || y > H + c.h) { if (c.op !== 0) { c.e.style.opacity = 0; c.op = 0; } continue; }
    // the words ride on the glass, and step back when a thread is open
    const op = Math.round((isF ? clamp(1 - fA * 3, 0, 1) : c.o * clamp(1 - fA * 1.6, 0, 1)) * 100) / 100;
    if (op !== c.op) { c.e.style.opacity = op; c.op = op; }
    if (c.d.status === 'working') c.flow.style.transform = flow;
    const q = Math.abs(c.rx) + Math.abs(c.ry) > 1e-4 ? ` perspective(900px) rotateX(${c.rx.toFixed(4)}rad) rotateY(${c.ry.toFixed(4)}rad)` : '';
    c.e.style.transform = `translate(${(c.x - c.tw / 2).toFixed(2)}px,${(y - c.th_ / 2).toFixed(2)}px)${q} scale(${c.z.toFixed(4)})`;
    (isF || me || c.hov > .3 ? over : out).push(pane(c.x, y, c.w, c.h, c.rx, c.ry, isF ? 20 + 8 * clamp(fA, 0, 1) : 20, c.z, isF ? 1 : c.o, c.hov, c.out ? 2 : isDone(c.d) ? 0 : MODE[c.d.status], isF ? -1 - c.seed : c.seed + .01, c.light, c.pick));
  }
  for (const s of signs) if (!s.e.hidden) {
    for (let i = 0; i < 2; i++) spring(s, 'y', 'vy', s.ty, 330, 30, dt / 2); s.o = lerp(s.o, 1, Math.min(1, dt * 13));
    s.e.style.transform = `translateY(${(s.y - scroll).toFixed(2)}px)`; s.e.style.opacity = (s.o * clamp(1 - fA * 1.6, 0, 1)).toFixed(2);
  }
  // top bar
  for (let i = 0; i < 2; i++) { spring(thumb, 'x', 'vx', thumb.tx, 460, 32, dt / 2); spring(thumb, 'w', 'vw', thumb.tw, 460, 32, dt / 2); }
  $('#thumb').style.transform = `translateX(${thumb.x.toFixed(2)}px)`; $('#thumb').style.width = thumb.w.toFixed(1) + 'px'; $('#thumb').style.opacity = query ? .25 : 1;
  const heads = panes.map(p => { const r = p.r, on = ptr.want && ptr.x > r.x && ptr.x < r.right && ptr.y > r.y && ptr.y < r.bottom; p.hov = lerp(p.hov, on ? 1 : 0, Math.min(1, dt * 12)); return pane(r.x + r.width / 2, r.y + r.height / 2, r.width, r.height, 0, 0, 18, 1 + p.hov * .008, 1, p.hov * .4, 0, -1, LIGHT.idle, p.e.id === 'find' && document.activeElement === $('#q') ? .7 : 0); });
  if (glass) {
    glass.energy = lerp(glass.energy, .12 + Math.min(busy, 5) * .16, Math.min(1, dt * .8)); glass.dim = clamp(fA, 0, 1) * .55; glass.push = clamp(fA, 0, 1.2);
    over.sort((a, b) => b[11] - a[11]); glass.frame(real, [...out, ...(F ? heads : []), ...over, ...(F ? [] : heads)], { mouse: still ? [0, 0] : [ptr.mx, ptr.my], ptr: [ptr.x, ptr.y], on: ptr.on, still, full, solid: solid.matches });
  }
}

// ── start ────────────────────────────────────────────────────────────────
let glass = null, retry = 0;
const RETRY = [300, 1000, 3000, 8000, 20000];
/** Makes the glass. macOS can take the graphics away at any time, so this also runs again on a new canvas, with plain tiles until it works. */
function build(tries = 0) {
  clearTimeout(retry); const i = clamp(prefs.scene ?? 1, 0, SCENES.length - 1), cv = $('#gl');
  try {
    const g = new Glass(cv); if (g.gl.isContextLost()) throw new Error('The graphics context was lost');
    g.scene = i; g.tint = [...SCENES[i].tint]; g.key = [...SCENES[i].key]; g.resize(W, H, Math.min(2, devicePixelRatio || 1));
    cv.addEventListener('webglcontextlost', () => { if (glass === g) lose(); }); glass = g;
  } catch (e) {
    console.error(e); cv.replaceWith(cv.cloneNode());      // a canvas whose context failed can't be given another
    if (tries < RETRY.length) retry = setTimeout(() => build(tries + 1), RETRY[tries]);      // after that, coming back to Slate tries again
  }
  document.body.classList.toggle('flat', !glass); stir();
}
function lose() { glass = null; $('#gl').replaceWith($('#gl').cloneNode()); build(); }
build(); scene(clamp(prefs.scene ?? 1, 0, SCENES.length - 1), 0, 0);
function resized() { stir(); W = innerWidth; H = innerHeight; glass?.resize(W, H, Math.min(2, devicePixelRatio || 1)); arrange(); if (focus) detail(); measure(); }
addEventListener('resize', resized); document.addEventListener('visibilitychange', () => { stir(); next(); }); resized();
setInterval(() => { for (const c of cards.values()) if (c.on) fill(c); if (focus) { const d = cards.get(focus).d; put($('#f-status'), status(d)); laterButton(d); }
  if (!query) arrange(); else bar();
  badge(); }, 15000);
window.slate = { data: update, pace(p) { const back = p.front && !pace.front || p.seen && !pace.seen; pace = p; if (back) { stir(); if (!glass) build(); } next(); }, summon() { splash(W / 2, H + 60, .8); }, search() { shut(); $('#q').focus(); }, size, scene: i => scene(i, W / 2, H / 2), glass: () => glass };
next();
if (mac) send('ready'); else fetch('cards.json').then(r => r.json()).then(update).catch(() => update([]));
