// Run with node tests/focus.js. Exercise the page's ranking with a fixed clock.
const assert = require('node:assert/strict');
const source = require('node:fs').readFileSync(__dirname + '/../web/attention.js', 'utf8');
const prefs = {}, DAY = 86400000, now = new Date(2026, 0, 9, 12).getTime(); // Friday
const { leads, current, briefing, outcome } = Function('prefs', 'DAY', 'RANK',
  source + 'return { leads, current, briefing, outcome };')(prefs, DAY, { needs: 0, failed: 1, working: 2, done: 3, idle: 4 });
const thread = (id, status, age = 0) => ({ id, status, active: now - age, since: now - age });
const pick = (...pool) => [...leads(pool, now)].map(d => d.id);
const ask = thread('ask', 'needs', DAY / 2), stop = thread('stop', 'failed');
const review = thread('review', 'done');
assert.deepEqual(pick(thread('busy', 'working'), thread('quiet', 'idle'),
  thread('old', 'failed', 2 * DAY), thread('seen', 'done', 2 * DAY), { ...review, task: 'daily' }), []);
assert.deepEqual(pick(review, stop, ask), ['ask', 'stop']);
assert.deepEqual(pick(review, { ...ask, task: 'daily' }), ['ask']);
assert.deepEqual(pick(stop, ask, thread('b', 'needs'), thread('a', 'needs')), ['a', 'b', 'ask']);
prefs.later = { ask: { ...ask, until: now + 1 } };
assert.deepEqual(pick(ask, review), ['review']);
assert.deepEqual(pick({ ...ask, since: now }, review), ['ask']);
assert.deepEqual([...leads([ask], now + 1)], [ask]);

const stale = thread('stale', 'needs', 4 * DAY);
assert.deepEqual(pick(stale, review), ['review']);
assert.equal(current(stale, now), false);
assert.equal(current({ ...stale, since: now }, now), true);
assert.equal(current(thread('run', 'working', 5 * DAY), now), true);
assert.equal(current(thread('yesterday', 'needs', DAY), now), true);
assert.deepEqual(pick(thread('yesterday', 'needs', DAY)), ['yesterday']);

// Friday and weekend work stays eligible through Monday, including DST weekends.
for (const month of [2, 9]) {
  const friday = new Date(2026, month, month === 2 ? 6 : 30, 8);
  const at = offset => new Date(2026, month, friday.getDate() + offset).getTime();
  for (const offset of [0, 1, 2]) {
    const request = { ...ask, id: 'weekend', active: at(offset), since: at(offset) };
    assert.equal(leads([request], at(4) - 1).size, 1);
    assert.equal(leads([request], at(4)).size, 0);
    assert.equal(current(request, at(6) - 1), true);
    assert.equal(current(request, at(6)), false);
  }
}

const favorite = { ...thread('favorite', 'needs', 30 * 60000), folder: 'site', project: '/a/site' };
const recent = { ...thread('recent', 'needs'), folder: 'site', project: '/b/site' };
prefs.visits = [['favorite', now]];
assert.deepEqual(pick(recent, favorite), ['favorite', 'recent']);
const related = { ...thread('related', 'needs', 60000), folder: favorite.folder, project: favorite.project };
assert.deepEqual([...leads([recent, related], now, [recent, related, favorite])], [related, recent]);
prefs.visits = [['favorite', now - 29 * DAY]];
assert.deepEqual(pick(recent, favorite), ['recent', 'favorite']);
assert.deepEqual(briefing([thread('early', 'done', 18 * 36e5 + 1), review, favorite], now), [favorite, review]);
const watch = { run: 'run' };
assert.equal(outcome(watch, thread('run', 'working')), undefined);
assert.equal(outcome(watch, thread('run', 'idle')), 'Stopped running');
assert.equal(outcome(watch, thread('run', 'failed')), 'Failed');
assert.equal(outcome(watch, thread('run', 'done')), 'Finished');
assert.equal(outcome(watch, { ...review, open: 'replacement' }), 'Unavailable');
assert.equal(outcome(watch, undefined), 'Unavailable');
