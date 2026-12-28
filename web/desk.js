'use strict';
const desk = document.querySelector('#desk'), drafts = new Map();
const watches = () => prefs.watches || [];
function checkWatches() {
  let changed = false;
  const next = watches().map(w => {
    if (w.result) return w;
    const result = outcome(w, cards.get(w.source)?.d);
    if (!result) return w;
    changed = true;
    return { ...w, result };
  });
  if (changed) { keep('watches', next); toast('A watched thread changed. Open Reminders.'); }
  const n = next.filter(w => w.result).length;
  put($('#hub'), n ? 'Reminders ' + n : 'Briefing');
  if (desk.open && desk.dataset.tab !== 'Actions') workspace(desk.dataset.tab);
}
function button(label, click) {
  const b = el('button', '', label);
  b.onclick = click;
  return b;
}
function threadRow(d) {
  const row = button('', () => {
    desk.close();
    if (!cards.has(d.id)) return;
    if (!shown.includes(d.id)) pick(isDone(d) ? 'cleared' : inFilter(d, 'now') ? 'now' : d.task ? 'scheduled' : 'earlier');
    openUp(d.id); reveal(d.id);
  });
  row.className = 'desk-row';
  row.append(el('strong', '', d.title), el('small', '', [status(d), maker(d), d.folder, ago(activity(d))].filter(Boolean).join(' · ')));
  const text = d.note || d.recap || d.detail;
  if (text) row.append(el('p', '', glance(text).slice(0, 180)));
  return row;
}
function workspace(tab) {
  const body = $('#desk-body'), nav = $('#desk nav');
  const expanded = new Set([...body.querySelectorAll('details[open]')].map(e => e.dataset.key));
  const top = desk.dataset.tab === tab ? body.scrollTop : 0;
  desk.dataset.tab = tab;
  put($('#desk-title'), tab === 'Briefing' ? 'Since yesterday at 6 PM' : tab);
  nav.replaceChildren(); body.replaceChildren();
  if (tab === 'Actions') actions(body, cards.get(focus).d);
  else {
    for (const name of ['Briefing', 'Projects', 'Reminders', 'Preferences']) {
      const b = button(name, () => workspace(name));
      b.setAttribute('aria-pressed', name === tab); nav.append(b);
    }
    if (tab === 'Briefing') {
      const rows = briefing(all.filter(d => !isDone(d)));
      const counts = new Map();
      for (const d of rows) {
        const label = ({ needs: 'decisions', failed: 'stopped', working: 'running', idle: 'updates', done: 'finished' })[d.status];
        counts.set(label, (counts.get(label) || 0) + 1);
      }
      body.append(el('p', '', [...counts].map(([label, n]) => n + ' ' + label).join('  ·  ') || 'No new activity.'));
      for (const d of rows) body.append(threadRow(d));
    }
    if (tab === 'Projects') {
      const groups = new Map();
      for (const d of all.filter(d => !isDone(d)).sort((a,b) => activity(b) - activity(a))) {
        const key = projectKey(d);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(d);
      }
      for (const [key, rows] of groups) {
        const group = el('details');
        group.dataset.key = key; group.open = expanded.has(key);
        const n = rows.filter(d => RANK[d.status] < 2).length;
        group.append(el('summary', '', (key || 'Unassigned') + ' · ' + rows.length + (n ? ' · Waiting: ' + n : '')));
        const populate = () => { if (group.open && group.childElementCount === 1) for (const d of rows) group.append(threadRow(d)); };
        group.ontoggle = populate; populate(); body.append(group);
      }
      if (!groups.size) body.append('No open threads.');
    }
    if (tab === 'Reminders') {
      if (!watches().length) body.append('Open a thread and choose Actions to watch a running agent.');
      for (const w of watches()) {
        const target = cards.get(w.target)?.d, source = cards.get(w.source)?.d;
        const valid = source && runId(source) === w.run;
        body.append(el('p', '', (w.result || 'Watching') + ' · ' + (valid ? source.title : 'Original run unavailable')));
        if (target && runId(target) === w.targetRun) body.append(threadRow(target));
        else body.append('Follow-up unavailable. ');
        body.append(button(w.result ? 'Dismiss' : 'Cancel watch', () => {
          keep('watches', watches().filter(x => x !== w)); checkWatches();
        }));
      }
    }
    if (tab === 'Preferences') {
      const box = el('input'); box.type = 'checkbox'; box.checked = prefs.learn !== false;
      box.onchange = () => { keep('learn', box.checked); if (!box.checked) keep('visits', []); arrange(); };
      const label = el('label'); label.append(box, ' Prioritize threads and projects I revisit');
      body.append(label, el('p', '', 'Within the same priority, recent visits can give a thread up to six hours of extra weight. Turning this off clears local history.'),
        button('Reset history', () => { keep('visits', []); arrange(); workspace(tab); }));
    }
  }
  if (!desk.open) desk.showModal();
  body.scrollTop = top;
}
function actions(body, d) {
  const key = runId(d), draft = el('textarea');
  draft.placeholder = 'Write a reply or redirect the agent…';
  draft.setAttribute('aria-label', 'Reply or redirect');
  draft.value = drafts.get(key) || '';
  const live = () => {
    const x = cards.get(d.id)?.d;
    if (x && runId(x) === key) return x;
    desk.close();
    toast('This run is no longer available.');
  };
  const copy = button(d.link ? 'Copy draft & open ' + maker(d) : 'Copy draft', async () => {
    if (!live()) return;
    if (mac) send('copy', { text: draft.value });
    else try { await navigator.clipboard.writeText(draft.value); } catch { return put(help, 'Clipboard unavailable. Select and copy your draft manually.'); }
    desk.close();
    if (d.link) launch(d);
    else toast('Draft copied. Paste it in the agent prompt.');
  });
  copy.disabled = !draft.value.trim();
  draft.oninput = () => {
    if (draft.value) drafts.set(key, draft.value); else drafts.delete(key);
    copy.disabled = !draft.value.trim();
  };
  const help = el('p', '', 'Paste and send in the agent. Review and approve permissions there. Drafts stay in memory until you clear them or quit.');
  body.append(el('strong', '', d.title), help, draft, copy);
  if (d.link || d.resume) body.append(button(d.link ? 'Review in ' + maker(d) : 'Copy resume command', () => {
    const x = live(); if (x) { desk.close(); launch(x); }
  }));
  body.append(el('h3', '', 'Remind me about this thread'));
  const select = el('select'); select.setAttribute('aria-label', 'Wait for agent');
  const runs = new Map();
  for (const x of all) if (x.status === 'working') {
    runs.set(x.id, runId(x));
    const option = new Option(x.id === d.id ? 'When this agent stops' : 'After ' + x.title, x.id);
    option.selected = x.id === d.id; select.add(option);
  }
  if (!select.length) return body.append('No agents are running.');
  const watch = button('Watch', () => {
    const x = cards.get(select.value)?.d;
    if (!live()) return;
    if (!x || x.status !== 'working' || runId(x) !== runs.get(x.id)) return put(watch, 'Run changed. Reopen Actions.');
    const w = { source: x.id, run: runId(x), target: d.id, targetRun: key };
    if (!watches().some(v => v.run === w.run && v.targetRun === key && !v.result)) keep('watches', [...watches(), w]);
    workspace('Reminders');
  });
  body.append(select, watch);
}
document.querySelector('#hub').onclick = () => workspace(watches().some(w => w.result) ? 'Reminders' : 'Briefing');
document.querySelector('#actions').onclick = () => workspace('Actions');
document.querySelector('#close-desk').onclick = () => desk.close();
