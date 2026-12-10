// Self-check for the helper's security gate. Run: node helper/test.js
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.HOMI_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'homi-test-'));
const http = require('node:http');
const { handler, loadConfig, applyConfig } = require('./homi.js');
const { mergeWorker, rollDay, withRetry, addFollowup, applyMerge, tidyMeetings } = require('./engine.js');
const { applyTodoOp, setTop3, applyChanges, itemOp, tidyReply, tidyText } = require('./assistant.js');

// The calendar can return the same meeting under another id: it stays one meeting and keeps its prep.
{
  const S = '2030-01-06T09:00:00+04:00', P = '2020-01-06T09:00:00+04:00';
  // prefixed id comes back: keeps the prepped id, not removed, one entry
  let mem = { meeting_prep: { abc: {} }, meetings: [{ id: 'abc', start: S, title: 'Sync', prep: 'x' }] };
  tidyMeetings(mem, [{ id: 'calendar:abc', start: S, title: 'Sync (clashes)', prep: '' }]);
  assert.deepEqual(mem.meetings.map((m) => [m.id, !!m.removed, m.prep, m.title]), [['abc', false, 'x', 'Sync (clashes)']]);
  // different series id, same title+start
  mem = { meeting_prep: { old1: {} }, meetings: [{ id: 'old1', start: S, title: 'Weekly Prep', prep: '' }] };
  tidyMeetings(mem, [{ id: 'new_2030', start: S, title: 'Weekly Prep', prep: '' }, { id: 'g', start: S, title: 'Team daily call', prep: '' }]);
  assert.deepEqual(mem.meetings.map((m) => [m.id, !!m.removed]), [['old1', false], ['g', false]]);
  // not returned: upcoming → removed, past → kept as is
  mem = { meetings: [{ id: 'u', start: S, title: 'A' }, { id: 'p', start: P, title: 'B' }] };
  tidyMeetings(mem, []);
  assert.deepEqual(mem.meetings.map((m) => [m.id, !!m.removed]), [['p', false], ['u', true]]);
  // repair pass: removed prepped copy + shown copy → one shown entry with prepped id
  mem = { meeting_prep: { a: {} }, meetings: [{ id: 'a', start: S, title: 'X', removed: true }, { id: 'calendar:a', start: S, title: 'X' }] };
  tidyMeetings(mem);
  assert.deepEqual(mem.meetings.map((m) => [m.id, !!m.removed]), [['a', false]]);
  // same id, different start (model reused an id) → two meetings
  mem = { meetings: [{ id: 'v', start: S, title: 'Lunch' }, { id: 'v', start: S.replace('09:00', '09:30'), title: 'Standup' }] };
  tidyMeetings(mem); assert.equal(mem.meetings.length, 2);
}

// Your edits win, nothing auto-closes, chat changes are applied safely.
{
  const mem = { date: '2026-11-16', items: [{ id: 'slack:1', title: 'Approve deploy', urgent: true, status: 'open' }], todos: [], plan: null };
  assert.equal(applyTodoOp(mem, { op: 'add', text: '  Call Ahmed ' }), null);
  const t = mem.todos[0]; assert.equal(t.text, 'Call Ahmed'); assert.equal(t.created_by, 'me');
  assert.equal(applyTodoOp(mem, { op: 'update', id: t.id, importance: 9 }), null); assert.equal(t.importance, 5, 'clamped'); assert.equal(t.scored_by, 'me');
  assert.ok(applyTodoOp(mem, { op: 'update', id: t.id, target_date: 'tomorrow' }), 'bad date rejected');
  assert.equal(applyTodoOp(mem, { op: 'update', id: t.id, done: true }), null); assert.ok(t.done_at);
  assert.equal(applyTodoOp(mem, { op: 'update', id: t.id, done: false }), null); assert.equal(t.done_at, null);
  assert.equal(itemOp(mem, 'slack:1', 'todo', 'now'), null); assert.equal(mem.todos.length, 2);
  assert.equal(itemOp(mem, 'slack:1', 'todo', 'now'), null); assert.equal(mem.todos.length, 2, 'make-todo is idempotent');
  assert.equal(itemOp(mem, 'slack:1', 'dismiss', 'now'), null); assert.equal(mem.items[0].status, 'dismissed');
  assert.equal(setTop3(mem, [t.id]), null); assert.equal(mem.plan.top3_by, 'me');
  assert.ok(setTop3(mem, ['nope']), 'unknown id rejected');
  assert.equal(applyTodoOp(mem, { op: 'delete', id: t.id }), null); assert.ok(t.deleted);
  assert.ok(applyTodoOp(mem, { op: 'update', id: t.id, done: true }), 'deleted todo not editable');
  const c = { watched_channels: ['#a'] };
  const r = applyChanges(mem, c, { add_todos: [{ text: 'Prep deck', importance: 4, effort: 3, target_date: 'soon' }], update_todos: [], close_todos: [], watch: ['Incidents', 'bad name!'], unwatch: ['#a'] }, 'now');
  assert.deepEqual(c.watched_channels, ['#incidents']); assert.ok(r.changedWatch);
  assert.equal(mem.todos.at(-1).target_date, null, 'bad date from chat dropped');
}

// One retry: a single failure recovers, two failures surface the error.
(async () => {
  let n = 0, retried = 0;
  assert.equal(await withRetry(async () => { if (n++ === 0) throw new Error('timed out'); return 'ok'; }, () => retried++), 'ok');
  assert.equal(retried, 1);
  n = 0; await assert.rejects(withRetry(async () => { n++; throw new Error('down'); }), /down/); assert.equal(n, 2, 'tries exactly twice');
})();

// Engine merge rules (pure, no Claude calls).
{
  const item = (o) => ({ id: 'C1:1', category: 'waiting_on_you', title: 'Go/no-go', so_far: '', next: '', people: ['Ahmed'], where: '#releases', last_activity: new Date().toISOString(), link: '', due: null, urgent: false, todo: { text: 'Approve v2.3 deploy', importance: 5, effort: 1, target_date: null }, looks_done: null, ...o });
  const mem = { date: '2026-11-16', items: [], todos: [], meetings: [] };
  mergeWorker(mem, 'slack', { items: [item()] }, 'now');
  assert.equal(mem.items[0].id, 'slack:C1:1', 'id gets source prefix');
  assert.equal(mem.todos.length, 1, 'todo proposed');
  mem.items[0].status = 'dismissed'; mem.todos[0].text = 'my edit'; mem.todos[0].importance = 2;
  mergeWorker(mem, 'slack', { items: [item({ id: 'slack:C1:1', title: 'Updated' })] }, 'later');
  assert.equal(mem.items.length, 1, 'no duplicate item');
  assert.equal(mem.items[0].status, 'dismissed', 'user status kept');
  assert.equal(mem.items[0].title, 'Updated', 'fields refreshed');
  assert.equal(mem.todos.length, 1, 'no duplicate todo');
  assert.equal(mem.todos[0].importance, 2, 'user score kept');
  mergeWorker(mem, 'slack', { items: [item({ id: 'D1:promise', category: 'fyi', kind: 'commitment_mine', todo: null })] }, 'later');
  assert.equal(mem.items.find((i) => i.id === 'slack:D1:promise').category, 'waiting_on_you', 'your own open promise is waiting on you, not FYI');
  mem.items = mem.items.filter((i) => i.id !== 'slack:D1:promise');
  mergeWorker(mem, 'gmail', { items: [item({ id: 'x', todo: null, looks_done: { todo_id: mem.todos[0].id, reason: 'sent' } })] }, 'later');
  assert.equal(mem.todos[0].done, false, 'never auto-closed'); assert.equal(mem.todos[0].looks_done.reason, 'sent');
  mergeWorker(mem, 'calendar', { items: [], meetings: [{ id: 'b', start: '2026-11-16T11:00', end: '', title: 'B', link: null, prep: '' }, { id: 'a', start: '2026-11-16T09:00', end: '', title: 'A', link: null, prep: '' }] }, 'x');
  assert.deepEqual(mem.meetings.map((m) => m.id), ['a', 'b'], 'meetings sorted');
  { // a refresh that only returns what's ahead keeps today's earlier meetings, marks a future one it no longer lists as removed
    const past = '2000-01-01T09:00:00', future = (h) => `2999-01-01T${h}:00:00`; // fixed dates, so the test passes at any time of day
    const keep = { ...mem, meetings: [{ id: 'early', start: past, end: '', title: 'E' }, { id: 'gone', start: future(10), end: '', title: 'G' }] };
    mergeWorker(keep, 'calendar', { items: [], meetings: [{ id: 'late', start: future(11), end: '', title: 'L' }] }, 'x');
    assert.deepEqual(keep.meetings.map((m) => [m.id, !!m.removed]), [['early', false], ['gone', true], ['late', false]], 'no meeting dropped; a vanished future one is marked removed');
  }
  const next = rollDay({ ...mem, date: '2000-01-01', items: [...mem.items, { id: 'y', status: 'open', category: 'fyi' }, { id: 'z', status: 'open', category: 'waiting_on_you' }] }, process.env.HOMI_DIR);
  assert.deepEqual(next.items.map((i) => i.id), ['gmail:x', 'z'], 'new day keeps only open waiting items');
  assert.equal(next.todos.length, 1, 'undone todos carry over');
}

// Follow-ups: set by readers or chat, checked once due, survive the new day until dealt with.
{
  const mem = { date: '2026-11-16', items: [], todos: [], meetings: [] };
  const base = { id: 'D1', category: 'fyi', title: 'Contract', so_far: '', next: '', people: ['Bob'], where: 'DM', last_activity: '', link: '', due: null, urgent: false, todo: null, looks_done: null };
  mergeWorker(mem, 'slack', { items: [{ ...base, follow_up: { what: 'Did Bob send the contract?', at: '2026-11-16T15:00:00Z' } }], followups: [] }, 'now');
  assert.equal(mem.followups.length, 1); assert.equal(mem.followups[0].item_id, 'slack:D1');
  mergeWorker(mem, 'slack', { items: [{ ...base, follow_up: { what: 'Did Bob send it?', at: '2026-11-16T16:00:00Z' } }], followups: [] }, 'now');
  assert.equal(mem.followups.length, 1, 'one live follow-up per item');
  assert.ok(addFollowup(mem, { what: 'x', source: 'fax', at: 'soon' }, 'me', 'now'), 'bad follow-up rejected');
  const id = mem.followups[0].id;
  mergeWorker(mem, 'gmail', { items: [], followups: [{ id, resolved: true, note: 'wrong source' }] }, 'later');
  assert.equal(mem.followups[0].status, 'pending', 'only its own source can resolve it');
  mergeWorker(mem, 'slack', { items: [], followups: [{ id, resolved: false, note: 'No reply yet' }] }, 'later');
  assert.equal(mem.followups[0].status, 'nudge'); assert.equal(mem.followups[0].note, 'No reply yet');
  const next = rollDay({ ...mem, date: '2000-01-01', followups: [...mem.followups, { id: 'old', status: 'done' }] }, process.env.HOMI_DIR);
  assert.deepEqual(next.followups.map((f) => f.id), [id], 'nudges carry over, finished ones drop');
  const c = { watched_channels: [] };
  const r = applyChanges(mem, c, { remember: ['  Ignore #random  ', ''], follow_ups: [{ what: 'Check deck feedback', source: 'gmail', at: '2026-11-17T09:00:00+01:00', item_id: null }] }, 'now');
  assert.deepEqual(r.remember, ['Ignore #random']); assert.equal(mem.followups.at(-1).created_by, 'me');
}

// Freshness: old threads outside the window are dropped, readers can resolve carried items, 7-day-old items drop at the new day.
{
  const mem = { date: '2026-11-16', items: [], todos: [], meetings: [] };
  const base = { category: 'waiting_on_you', kind: 'request', title: 'x', so_far: '', next: '', people: [], where: '', link: '', due: null, urgent: false, todo: null, looks_done: null, follow_up: null };
  mergeWorker(mem, 'slack', { items: [{ ...base, id: 'old', last_activity: '2026-11-14T05:00:00Z' }, { ...base, id: 'new', last_activity: '2026-11-15T20:00:00Z' }] }, 'now', '2026-11-14T14:00:00Z');
  assert.deepEqual(mem.items.map((i) => i.id), ['slack:new'], 'thread older than the window dropped');
  mergeWorker(mem, 'calendar', { items: [{ ...base, id: 'inv', last_activity: '2026-11-10T05:00:00Z' }] }, 'now', '2026-11-14T14:00:00Z');
  assert.ok(mem.items.some((i) => i.id === 'calendar:inv'), 'old unanswered invite kept');
  mergeWorker(mem, 'slack', { items: [], resolved: [{ id: 'new', reason: 'You replied at 21:10' }] }, 'later');
  assert.equal(mem.items.find((i) => i.id === 'slack:new').status, 'resolved');
  const next = rollDay({ ...mem, date: '2000-01-01', items: [{ id: 'a', status: 'open', category: 'waiting_on_you', last_activity: new Date().toISOString() }, { id: 'b', status: 'open', category: 'waiting_on_you', last_activity: '2020-01-01T00:00:00Z' }] }, process.env.HOMI_DIR);
  assert.deepEqual(next.items.map((i) => i.id), ['a'], 'stale carried item dropped');
  const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
  { const g = { date: '2026-11-16', items: [], todos: [], meetings: [] };
    const it = { id: 'g1', category: 'waiting_on_you', kind: 'review', title: 'Review MR !1', so_far: '', next: '', people: [], where: '', last_activity: '2026-11-01T00:00:00Z', link: '', due: null, urgent: false, todo: null, looks_done: null, follow_up: null };
    mergeWorker(g, 'gitlab', { items: [it], resolved: [], followups: [] }, new Date().toISOString(), '2026-11-17T00:00:00Z');
    mergeWorker(g, 'slack', { items: [{ ...it, id: 's1' }], resolved: [], followups: [] }, new Date().toISOString(), '2026-11-17T00:00:00Z');
    assert.deepEqual(g.items.map((i) => i.id), ['gitlab:g1'], 'an old GitLab to-do is kept, an old Slack thread is not'); }
  { const { applyTidy } = require('./engine.js');
    const m = { plan: { top3: ['p'] }, todos: [{ id: 'a', text: 'Fill deck', created_by: 'claude', importance: 3 }, { id: 'b', text: 'Finish deck sections', created_by: 'claude', importance: 5, comments: [{ q: 'hi' }] },
      { id: 'c', text: 'My own deck todo', created_by: 'me' }, { id: 'p', text: 'Pinned deck', created_by: 'claude' }] };
    applyTidy(m, [{ keep: 'a', drop: ['b', 'c'], text: 'Finish my deck sections' }], 'now');
    assert.deepEqual(m.todos.filter((t) => !t.deleted).map((t) => t.id), ['a', 'c', 'p'], 'a todo you wrote is never merged away');
    assert.equal(m.todos[0].text, 'Finish my deck sections');
    const m2 = { plan: { top3: ['b'] }, todos: [{ id: 'a', text: 'Fix X', created_by: 'claude' }, { id: 'b', text: 'Confirm X fix', created_by: 'claude' }] };
    applyTidy(m2, [{ keep: 'a', drop: ['b'], text: 'Fix X and confirm it' }], 'now');
    assert.deepEqual(m2.todos.filter((t) => !t.deleted).map((t) => t.id), ['b'], 'the pinned one is kept'); assert.equal(m.todos[0].importance, 5); assert.equal(m.todos[0].comments.length, 1, 'comments move to the kept todo'); }
  { const { script } = require('./voice.js');
    assert.equal(script({ spoken: 'Morning. The [release MR](https://x.y/1) is ready.' }), 'Morning. The release MR is ready.', 'spoken script read without links');
    assert.match(script({ headline: 'Release week.', waiting_on_you: [{ who: 'Anna Lee', todo: 'Reply on keys' }] }), /^Release week\. Anna: Reply on keys\.$/, 'older briefings fall back to headline and asks'); }
  { const { hintTodo } = require('./engine.js'); const m = { todos: [{ id: 't', source_item: 'x', done: false }] };
    hintTodo(m, { id: 'x' }, 'RSVP given'); assert.equal(m.todos[0].looks_done.reason, 'RSVP given', 'a closed thread hints its todo'); assert.equal(m.todos[0].done, false, 'but never closes it'); }
  const kept = rollDay({ ...mem, date: '2000-01-01', meetings: [{ id: 'm3', start: ago(3) }, { id: 'm30', start: ago(30) }], meeting_prep: { m3: {}, m30: {} } }, process.env.HOMI_DIR);
  assert.deepEqual([kept.meetings.map((m) => m.id), Object.keys(kept.meeting_prep)], [['m3'], ['m3']], 'past meetings and their prep kept for two weeks');
}

// Recap prompt + recap model
{
  const { readRecapPrompt, prevWorkdayStart } = require('./engine.js');
  assert.ok(readRecapPrompt(process.env.HOMI_DIR).includes("the user's personal chief of staff"), 'default recap prompt ships with the helper');
  assert.equal(applyConfig({}, { role: 'Designer', timezone: 'Europe/London', voice: 'bf_emma' }), null, 'role, timezone and voice settable');
  assert.ok(applyConfig({}, { timezone: 'Mars/Base' }), 'bad timezone rejected'); assert.ok(applyConfig({}, { voice: 'robot' }), 'unknown voice rejected');
  const cfgW = { work_hours: { days: [1, 2, 3, 4, 5], start: 8, end: 19 } };
  const mon = new Date('2026-11-16T10:00:00'), since = new Date(prevWorkdayStart(cfgW, mon));
  assert.equal(since.getDay(), 5, 'Monday recap reaches back to Friday'); assert.equal(since.getHours(), 8);
  const c = { models: {} };
  assert.equal(applyConfig(c, { models: { recap: 'sonnet' } }), null); assert.equal(c.models.recap, 'sonnet');
  assert.ok(applyConfig(c, { models: { recap: 'gpt' } }), 'unknown recap model rejected');
}

// Settings validation
{
  const c = { watched_channels: [], work_hours: { days: [1], start: 8, end: 19 }, models: {} };
  assert.equal(applyConfig(c, { watched_channels: ['releases', '#Incidents', '#incidents', 'bad channel!'] }), null);
  assert.deepEqual(c.watched_channels, ['#releases', '#incidents'], 'channels normalised, deduped, junk dropped');
  assert.ok(applyConfig(c, { work_hours: { days: [1], start: 20, end: 8 } }), 'start after end rejected');
  assert.ok(applyConfig(c, { models: { worker: 'gpt' } }), 'unknown model rejected');
  assert.equal(applyConfig(c, { models: { worker: 'haiku' } }), null); assert.equal(c.models.worker, 'haiku');
  assert.equal(applyConfig(c, { token: 'x' }), null); assert.equal(c.token, undefined, 'token not settable');
}
const cfg = loadConfig();
const srv = http.createServer(handler(cfg, { status: { running: false } }, {})).listen(0, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${srv.address().port}`;
  const get = (p, headers = {}) => fetch(base + p, { headers });
  const auth = { Authorization: `Bearer ${cfg.token}` };
  const ext = 'chrome-extension://jpfofkfiihecpnjijcgfmcpamfmlnmlg';
  try {
    assert.equal((await get('/health')).status, 401, 'no token');
    assert.equal((await get('/health', { Authorization: 'Bearer nope' })).status, 401, 'wrong token');
    assert.equal((await get('/health', { ...auth, Origin: 'https://evil.example' })).status, 403, 'foreign origin');
    const ok = await get('/health', { ...auth, Origin: ext });
    assert.equal(ok.status, 200); assert.equal(ok.headers.get('access-control-allow-origin'), ext);
    assert.equal((await ok.json()).ok, true);
    const mem = await (await get('/memory', auth)).json();
    assert.deepEqual(mem.items, []);
    assert.equal((await get('/nope', auth)).status, 404);
    const post = (p, b) => fetch(base + p, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    const m1 = await (await post('/todos', { op: 'add', text: 'From test' })).json();
    assert.equal(m1.todos.at(-1).text, 'From test', 'todo saved via HTTP');
    { const { setUsageDir: sud, readActivity: ra } = require('./engine.js'); sud(process.env.HOMI_DIR);
      await post('/todos', { op: 'add', text: 'Logged one' }); await post('/todos', { op: 'update', id: 'nope', done: true });
      await new Promise((r) => setTimeout(r, 50));
      const log = ra(10).map((e) => e.text);
      assert.ok(log.includes('Added to Plan: "Logged one"'), 'a change is in the activity log'); assert.equal(log.length, 1, 'a refused change is not');
      const { closed: cl, readClosed: rc } = require('./engine.js');
      cl({ kind: 'entry', key: 'k1', section: 'waiting', what: 'Reply to Anna', by: 'you', how: 'Ticked done' });
      cl({ kind: 'entry', key: 'k2', section: 'where', what: 'KMS', by: 'briefing', how: 'Shipped' });
      assert.deepEqual(rc().map((e) => e.what).sort(), ['KMS', 'Reply to Anna'], 'closures are kept with who closed them');
      cl({ kind: 'entry', key: 'k1', reopened: true });
      assert.deepEqual(rc().map((e) => e.what), ['KMS'], 'unticking reopens');
      const tid = m1.todos.at(-1).id;
      await post('/todos', { op: 'update', id: tid, done: true });
      assert.ok(rc().some((e) => e.key === tid && e.section === 'plan'), 'a done todo is kept in the closed log');
      await post('/todos', { op: 'update', id: tid, done: false });
      assert.ok(!rc().some((e) => e.key === tid), 'reopening a todo takes it out'); }
    assert.equal((await post('/todos', { op: 'update', id: 'nope', done: true })).status, 400);
    assert.equal((await post('/todos/tidy', {})).status, 202, 'tidy starts as a job');
    assert.equal((await fetch(base + '/todos', { method: 'POST', headers: auth, body: '{bad' })).status, 400, 'bad JSON');
    // A body that is not a JSON object, or too large, is refused, and the helper stays up (it used to crash on null).
    for (const [p, body] of [['/items/x/action', 'null'], ['/recap/draft', 'null'], ['/todos', '[1]'], ['/recap/done', '"x"']])
      assert.equal((await fetch(base + p, { method: 'POST', headers: auth, body })).status, 400, `${p} with ${body} refused`);
    assert.equal((await post('/todos', { op: 'add', text: 5 })).status, 200, 'a non-string todo text no longer throws');
    assert.equal((await fetch(base + '/todos', { method: 'POST', headers: auth, body: 'x'.repeat(7e5) })).status, 413, 'body too large');
    assert.equal((await get('/health', auth)).status, 200, 'still up');
    // Briefing entries by id: found after the list moved, 409 once gone, "section:index" fallback, section/index still work.
    { const { createEngine } = require('./engine.js'); let m = { items: [], todos: [], recap: { at: 'r1', waiting_on_you: [], today: ['a', 'b', 'c'], where_we_are: [], keys: { waiting: [], where: [], today: ['ka', 'kb', 'kc'] } } };
      const e = createEngine({ dir: process.env.HOMI_DIR, cfg: { work_hours: { days: [], start: 8, end: 19 } }, readMem: () => structuredClone(m), writeMem: (x) => { m = x; } });
      m.recap.today.shift(); m.recap.keys.today.shift(); // "a" removed meanwhile: "c" is now index 1
      e.recapDone({ id: 'kc', section: 'today', index: 2 }, true); assert.ok(m.recap.done.kc, 'id wins over a stale index');
      assert.throws(() => e.recapDone({ id: 'ka' }, true), (x) => x.code === 409, 'a removed entry is 409');
      e.recapDone({ id: 'today:0' }, true); assert.ok(m.recap.done.kb, 'section:index fallback');
      e.recapDone({ section: 'today', index: 0 }, false); assert.equal(m.recap.done.kb, undefined, 'section and index still work');
      assert.throws(() => e.recapDone({ section: 'today', index: 9 }, true), (x) => x.code === 404);
      assert.equal(e.recapAsk({ id: 'kc' }, 'waiting for Josh').comment, true); assert.equal(m.recap.notes.kc[0].q, 'waiting for Josh'); }
    // Chat changes that rewrite standing instructions, channels or todos apply only when your own message asks for them.
    { const c = { watched_channels: [] }, m = { todos: [{ id: 't', text: 'x', done: false }] };
      const r = applyChanges(m, c, { remember: ['Mail from x is noise'], watch: ['evil'], close_todos: ['t'] }, 'now', 'what did Bob say?');
      assert.deepEqual([r.remember, c.watched_channels, m.todos[0].done], [[], [], false], 'injected changes ignored');
      assert.equal(applyChanges(m, c, { remember: ['Alice is my manager'] }, 'now', 'remember Alice is my manager').remember.length, 1); }
    const put = (p, b) => fetch(base + p, { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    const del = (p) => fetch(base + p, { method: 'DELETE', headers: auth });
    assert.ok((await (await fetch(base + '/instructions', { headers: auth })).json()).text.includes('my manager'), 'default instructions until you save yours');
    assert.equal((await (await put('/instructions', { text: 'Alice is my manager' })).json()).text, 'Alice is my manager');
    assert.ok((await (await del('/instructions')).json()).text.startsWith('- Anything from my manager'), 'reset brings the defaults back');
    assert.equal((await (await put('/instructions', { text: '' })).json()).text, '', 'emptied instructions stay empty');
    assert.equal((await put('/instructions', { text: 'x'.repeat(5000) })).status, 400, 'instructions capped');
    assert.equal((await post('/followups', { op: 'dismiss', id: 'nope' })).status, 400);
    assert.equal((await (await put('/recap-prompt', { text: 'My prompt' })).json()).text, 'My prompt');
    assert.equal((await put('/recap-prompt', { text: '  ' })).status, 400, 'empty recap prompt rejected');
    assert.ok((await (await del('/recap-prompt')).json()).text.includes('# WHO YOU ARE'), 'recap prompt reset to the default');
    assert.equal((fs.statSync(path.join(process.env.HOMI_DIR, 'config.json')).mode & 0o777), 0o600, 'config is private');
    // Meeting notes merged into a recap: only listed entries change; untouched ones keep text, id and tick.
    { const rc = { where_we_are: [{ project: 'KMS', status: 'at_risk', summary: 'x', points: [] }], waiting_on_you: [], today: ['a', 'b'], keys: { where: ['w1'], waiting: [], today: ['t1', 't2'] }, done: { t1: 'x' } };
      applyMerge(rc, { update_where: [{ id: 'w1', project: 'KMS', status: 'on_track', summary: 'go Tue', points: [], todo: 't' }], update_waiting: [], update_today: [],
        add_where: [], add_waiting: [{ who: 'Sanaya', when: 'today', ask: 'confirm', source: 'calendar', link: '', item_id: null, todo: 'Email client' }], add_today: [],
        remove: [{ section: 'today', id: 't2', reason: 'Answered in standup' }] }, 'standup', 'now');
      assert.equal(rc.where_we_are[0].status, 'on_track'); assert.equal(rc.updated.w1, 'now'); assert.equal(rc.waiting_on_you.length, 1);
      assert.deepEqual(rc.today, ['a']); assert.equal(rc.done.t1, 'x', 'tick kept'); assert.equal(rc.updated.t1, undefined, 'untouched not marked');
      assert.equal(rc.dropped[0].reason, 'Answered in standup'); }
    // A todo made from a recap entry ticks that entry when closed, and unticks it when reopened.
    { const mem = { todos: [], recap: { keys: { waiting: ['k1'], where: [], today: [] }, done: {} } };
      assert.equal(applyTodoOp(mem, { op: 'add', text: 'Reply to [TRA-1](https://linear.app/x/issue/TRA-1)', recap_id: 'k1' }), null);
      const t = mem.todos[0]; assert.equal(t.recap_id, 'k1'); assert.ok(t.text.includes('](https://'), 'links kept');
      applyTodoOp(mem, { op: 'update', id: t.id, done: true }); assert.ok(mem.recap.done.k1, 'recap ticked');
      applyTodoOp(mem, { op: 'update', id: t.id, done: false }); assert.equal(mem.recap.done.k1, undefined, 'recap unticked'); }
    // Reply drafts: no dashes, no contractions, no sign-off; hyphenated words stay.
    assert.equal(tidyReply("Hi Josh — I can't make it, I'll send the follow-up today.\n- point one\n\nThanks,\nAlex"),
      'Hi Josh, I cannot make it, I will send the follow-up today.\n• point one');
    assert.equal(tidyText('See [MR !12](https://gitlab.com/a/-/merge_requests/12) — it’s merged'), 'See [MR !12](https://gitlab.com/a/-/merge_requests/12), it is merged', 'URLs keep their /-/');
    assert.equal(tidyReply("It’s done – we’re good.\nBest"), 'It is done, we are good.');
    // A run that hangs on one source's tool runs again without that source, and says it skipped it.
    { const fake = path.join(process.env.HOMI_DIR, 'fake-claude.js');
      fs.writeFileSync(fake, `#!/usr/bin/env node
const tools = process.argv[process.argv.indexOf('--allowedTools') + 1] || '';
if (tools.includes('claude_ai_Linear')) { console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__claude_ai_Linear__list_issues' }] } })); setTimeout(() => {}, 10000); }
else console.log(JSON.stringify({ type: 'result', structured_output: { ok: true }, total_cost_usd: 0 }));`, { mode: 0o755 });
      const { claudeSkipping } = require('./engine.js'), was = process.env.HOMI_CLAUDE;
      process.env.HOMI_CLAUDE = fake;
      try { const r = await claudeSkipping('x', { schema: {}, timeoutMs: 1500, label: 'test' });
        assert.deepEqual(r.skipped, ['linear']); assert.deepEqual(r.data, { ok: true }); }
      finally { if (was === undefined) delete process.env.HOMI_CLAUDE; else process.env.HOMI_CLAUDE = was; } }
    console.log('helper ok');
  } finally { srv.close(); fs.rmSync(process.env.HOMI_DIR, { recursive: true }); }
});
