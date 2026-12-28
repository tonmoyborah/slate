'use strict';
const projectKey = d => d.folder && d.project || '';
const runId = d => d.open || d.id;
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
// Up to six hours of preference within a priority tier. History stores IDs only.
function affinity(history, threads, now) {
  const scores = new Map(), byId = new Map(threads.map(d => [d.id, d]));
  for (const [id, at] of history) {
    const d = byId.get(id);
    if (!d || at > now || now - at >= 28 * DAY) continue;
    const weight = 2 ** ((at - now) / (7 * DAY));
    scores.set(d, (scores.get(d) || 0) + weight);
    const project = projectKey(d);
    if (project) scores.set(project, (scores.get(project) || 0) + weight / 3);
  }
  return d => Math.min(6, (scores.get(d) || 0) + (scores.get(projectKey(d)) || 0)) * 36e5;
}
function leads(pool, now = Date.now(), threads = pool) {
  const boost = affinity(prefs.visits || [], threads, now);
  const tiers = [[], [], []];
  for (const d of pool) {
    const tier = tiers[priority(d, now)];
    if (tier && !deferred(d, now)) tier.push(d);
  }
  // Reviews only fill an empty queue. Requests always outrank failures.
  const [requests, failures, reviews] = tiers;
  const batch = requests.length || failures.length ? [requests, failures] : [reviews];
  for (const tier of batch) tier.sort((a, b) =>
    activity(b) + boost(b) - (activity(a) + boost(a)) || a.id.localeCompare(b.id));
  return new Set(batch.flat().slice(0, 3));
}


function briefing(threads, now = Date.now()) {
  const start = new Date(now);
  start.setHours(18, 0, 0, 0);
  start.setDate(start.getDate() - 1);
  return threads.filter(d => activity(d) >= start.getTime()).sort((a, b) =>
    RANK[a.status] - RANK[b.status] || activity(b) - activity(a));
}

// A watch refers to a specific run, even when several runs share a tile.
function outcome(w, source) {
  if (!source || runId(source) !== w.run) return 'Unavailable';
  return { done: 'Finished', idle: 'Stopped running', failed: 'Failed', needs: 'Needs you' }[source.status];
}
