// Run with node tests/focus.js. Exercise the page's ranking with a fixed clock.
const assert = require('node:assert/strict');
const source = require('node:fs').readFileSync(__dirname + '/../web/app.js', 'utf8');
const prefs = {}, DAY = 86400000, now = 100 * DAY;
const { leads, current } = Function('prefs', 'DAY', 'RANK', source.slice(source.indexOf('const activity ='), source.indexOf('const FILTERS')) + source.slice(source.indexOf('function deferred('),
  source.indexOf('// ── feedback')) + 'return { leads, current };')(prefs, DAY, { needs: 0, failed: 1 });
const thread = (id, status, age = 0) => ({ id, status, active: now - age, since: now - age });
const pick = (...pool) => [...leads(pool, now)].map(d => d.id);
const ask = thread('ask', 'needs', DAY / 2), stop = thread('stop', 'failed');
const review = thread('review', 'done');
assert.deepEqual(pick(thread('busy', 'working'), thread('quiet', 'idle'),
  thread('old', 'failed', DAY), thread('seen', 'done', DAY), { ...review, task: 'daily' }), []);
assert.deepEqual(pick(review, stop, ask), ['ask', 'stop']);
assert.deepEqual(pick(review, { ...ask, task: 'daily' }), ['ask']);
assert.deepEqual(pick(stop, ask, thread('b', 'needs'), thread('a', 'needs')), ['a', 'b', 'ask']);
prefs.later = { ask: { ...ask, until: now + 1 } };
assert.deepEqual(pick(ask, review), ['review']);
assert.deepEqual(pick({ ...ask, since: now }, review), ['ask']);
assert.deepEqual([...leads([ask], now + 1)], [ask]);

const stale = thread('stale', 'needs', 3 * DAY);
assert.deepEqual(pick(stale, review), ['review']);
assert.equal(current(stale, now), false);
assert.equal(current({ ...stale, since: now }, now), true);
assert.equal(current(thread('run', 'working', 5 * DAY), now), true);
assert.equal(current(thread('yesterday', 'needs', DAY), now), true);
assert.deepEqual(pick(thread('yesterday', 'needs', DAY)), []);
