#!/usr/bin/env node
// Homi helper: local HTTP server the new tab talks to. Node standard library only.
// Token + Origin check · routes below. Refresh engine: engine.js. Edits, actions and chat: assistant.js.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { setUserName, resetRecapPrompt, resetInstructions, readClosed, activity, readActivity, writeAtomic, SOURCES, setUsageDir, readUsage, readRuns, createEngine, readInstructions, writeInstructions, INSTR_MAX, readRecapPrompt, writeRecapPrompt, RECAP_MAX } = require('./engine.js');
const { createAssistant, applyTodoOp, setTop3 } = require('./assistant.js');
const { voiceFile, VOICES } = require('./voice.js');

const VERSION = require('../package.json').version;
const EXT_ORIGIN = 'chrome-extension://jpfofkfiihecpnjijcgfmcpamfmlnmlg'; // fixed by "key" in manifest.json
const DIR = process.env.HOMI_DIR || path.join(os.homedir(), '.homi');
const CONFIG = path.join(DIR, 'config.json');
const MEMORY = path.join(DIR, 'memory.json');

const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJSON = (f, v) => writeAtomic(f, JSON.stringify(v, null, 2));

// Your name for greetings and prompts: the macOS account's full name, else the login name. Change it in Settings.
function defaultName() {
  try { return require('child_process').execFileSync('id', ['-F'], { encoding: 'utf8' }).trim() || os.userInfo().username; } catch { return os.userInfo().username; }
}

function loadConfig() {
  fs.mkdirSync(path.join(DIR, 'logs'), { recursive: true, mode: 0o700 });
  const cfg = readJSON(CONFIG, {});
  const full = {
    token: cfg.token || crypto.randomBytes(24).toString('base64url'),
    port: cfg.port || 4848,
    allowed_origins: cfg.allowed_origins || [EXT_ORIGIN],
    name: cfg.name ?? defaultName(),
    role: cfg.role ?? '',
    timezone: cfg.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    work_hours: cfg.work_hours || { days: [1, 2, 3, 4, 5], start: 8, end: 19 },
    watched_channels: cfg.watched_channels || [],
    models: cfg.models || {},
    voice: cfg.voice || VOICES[0],
  };
  if (JSON.stringify(full) !== JSON.stringify(cfg)) writeJSON(CONFIG, full);
  return full;
}

const emptyMemory = (cfg) => ({ date: new Date().toLocaleDateString('en-CA'), timezone: cfg.timezone, last_run: null, summary: '', items: [], todos: [], plan: null, meetings: [], wrapup: null, cursors: {} });
const readMem = (cfg) => readJSON(MEMORY, null) || emptyMemory(cfg);

// Background job bookkeeping in memory.jobs: running → done (with result) or error. Finished jobs are kept 30 minutes
// so a page opened later still sees the result.
function startJob(cfg, key, info, fn) {
  const mem = readMem(cfg), now = Date.now();
  if (mem.jobs?.[key]?.status === 'running') return false;
  const keep = Object.entries(mem.jobs || {}).filter(([, j]) => j.status === 'running' || Date.parse(j.done_at || j.at) > now - 30 * 60e3);
  mem.jobs = { ...Object.fromEntries(keep), [key]: { ...info, status: 'running', at: new Date(now).toISOString() } };
  writeJSON(MEMORY, mem);
  const finish = (patch) => {
    const m = readMem(cfg); m.jobs = { ...(m.jobs || {}), [key]: { ...(m.jobs?.[key] || info), ...patch, done_at: new Date().toISOString() } }; writeJSON(MEMORY, m);
    activity({ type: 'homi', kind: info.kind, status: patch.status === 'error' ? 'error' : 'ok', text: `${patch.status === 'error' ? "Couldn't finish" : 'Finished'}: ${JOB_NAME[info.kind] || info.kind}${about(m, info)}`,
      said: patch.status === 'error' ? patch.error : saidOf(patch.result), to: info.meeting ? { meeting: info.meeting } : info.item ? { item: info.item } : info.kind === 'chat' ? { dock: true } : undefined });
  };
  Promise.resolve().then(fn).then((r) => finish({ status: 'done', result: r ?? null }), (e) => { finish({ status: 'error', error: String(e?.message || e).slice(0, 200) }); });
  return true;
}

// For the activity log: readable names, what a job was about, and the text of its result.
const JOB_NAME = { tidy: 'merge duplicate todos', reply: 'draft a reply', explain: 'explain', save_draft: 'save the draft', instruct: 'your instruction', todo_ask: 'check a todo', prep: 'meeting prep', notes: 'meeting notes', rsvp: 'RSVP', note: 'clean up a voice note', chat: 'answer in Ask' };
function about(mem, x) {
  const it = x.item && mem.items?.find((i) => i.id === x.item), mt = (x.meeting || x.target) && mem.meetings?.find((m) => m.id === (x.meeting || x.target)), td = x.todo && mem.todos?.find((t) => t.id === x.todo);
  const t = it ? `${(it.people || [])[0] || it.where}: ${it.title}` : mt ? mt.title : td ? td.text : '';
  return t ? ` "${String(t).slice(0, 120)}"` : '';
}
function saidOf(r) {
  if (r == null) return null;
  if (typeof r === 'string') return r;
  const t = r.text ?? r.reply ?? r.answer ?? r.note ?? r.summary ?? r.cleaned ?? r.what ?? null;
  return typeof t === 'string' ? t : Object.keys(r).length ? JSON.stringify(r).slice(0, 1500) : null;
}
// One readable line for every change you make through the page (logged once the helper has answered it).
const ITEM_VERB = { reply: 'Asked for a reply', instruct: 'Asked Homi about an item', comment: 'Commented on an item', todo: 'Made a todo', dismiss: 'Dismissed', undismiss: 'Undid a dismiss', save_draft: 'Saved a draft', explain: 'Asked to explain' };
function describe(method, p, b, mem) {
  const todo = (id) => mem.todos?.find((t) => t.id === id)?.text, q = (x) => `"${String(x || '').slice(0, 120)}"`, dec = decodeURIComponent;
  let m;
  if (p === '/todos') return b.op === 'add' ? [`Added to Plan: ${q(b.text)}`] : [`Plan: ${b.op || 'changed'} ${q(todo(b.id) || b.id)}`, b.op === 'comment' ? b.text : null];
  if (p === '/plan') return ['Changed your top priorities'];
  if (p === '/followups') return [`Cancelled a follow-up: ${q(mem.followups?.find((f) => f.id === b.id)?.what)}`];
  if (p === '/recap') return ['Asked to rebuild the briefing'];
  if (p === '/refresh') return [`Asked to refresh ${Array.isArray(b.sources) ? b.sources.join(', ') : 'all sources'}`];
  if (p === '/config' || p === '/instructions' || p === '/recap-prompt') return [`Changed settings (${p.slice(1)})`];
  if (p === '/chat') return ['Asked Homi', b.text];
  if (p === '/notes/clean') return ['Recorded a voice note', b.text];
  if (p === '/recap/ask') return [/@homi\b/i.test(b.text || '') ? 'Asked Homi about a briefing entry' : 'Commented on a briefing entry', b.text];
  if (p === '/recap/done') return [`${b.done ? 'Ticked' : 'Unticked'} a briefing entry`];
  if ((m = p.match(/^\/items\/([^/]+)\/action$/))) return [`${ITEM_VERB[b.action] || b.action}:${about(mem, { item: dec(m[1]) })}`, b.instruction || b.text || null];
  if ((m = p.match(/^\/todos\/([^/]+)\/ask$/))) return [`Asked about a todo: ${q(todo(dec(m[1])))}`, b.text];
  if ((m = p.match(/^\/meetings\/([^/]+)\/prep$/))) return [`Asked for meeting prep:${about(mem, { meeting: dec(m[1]) })}`];
  if ((m = p.match(/^\/meetings\/([^/]+)\/notes$/))) return [`Added meeting notes:${about(mem, { meeting: dec(m[1]) })}`, b.text ? `${String(b.text).length} characters of transcript` : null];
  if ((m = p.match(/^\/(?:meetings|items)\/([^/]+)\/rsvp$/))) return [`RSVP "${b.response}":${about(mem, { meeting: dec(m[1]), item: dec(m[1]) })}`];
  return [`${method} ${p}`];
}

// Constant-time token compare.
const tokenOk = (got, want) => {
  const a = Buffer.from(String(got)), b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

function handler(cfg, engine, assistant) {
  return (req, res) => {
    const origin = req.headers.origin;
    // Browsers always send Origin on cross-origin fetches; a missing Origin means curl/CLI on this Mac, which still needs the token.
    if (origin && !cfg.allowed_origins.includes(origin)) return send(res, 403, { error: 'origin not allowed' });
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') return send(res, 204);
    const auth = (req.headers.authorization || '').replace(/^Bearer /, '');
    if (!tokenOk(auth, cfg.token)) return send(res, 401, { error: 'bad or missing token' });

    const url = new URL(req.url, 'http://x');
    // Body errors carry their code (400 bad JSON, 413 too large); anything else thrown while handling is a 500.
    const fail = (e) => send(res, e.code || 500, { error: e.message || 'failed' });
    // Every change you make is logged once the helper has answered it (refused ones are not).
    if (req.method !== 'GET') res.on('finish', () => {
      if (res.statusCode >= 400) return;
      try { const [text, asked] = describe(req.method, url.pathname, req.body || {}, readMem(cfg)); activity({ type: 'you', text, asked: asked ?? null }); }
      catch (e) { console.error('activity log error', e.message); } // an event handler: a throw here would kill the helper
    });
    if (req.method === 'GET' && url.pathname === '/closed') return send(res, 200, readClosed(Math.min(3650, +url.searchParams.get('days') || 60)));
    if (req.method === 'GET' && url.pathname === '/activity') return send(res, 200, readActivity(Math.min(2000, +url.searchParams.get('limit') || 300), url.searchParams.get('before')));
    if (req.method === 'GET' && url.pathname === '/voice') {
      const rc = readJSON(MEMORY, null)?.recap;
      if (!rc) return send(res, 404, { error: 'No briefing yet' });
      return void voiceFile(DIR, rc, cfg.voice).then((f) => {
        const buf = fs.readFileSync(f);
        res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': buf.length, 'Cache-Control': 'no-store' });
        res.end(buf);
      }, (e) => send(res, 500, { error: `Couldn't make the voice: ${e.message}` }));
    }
    if (req.method === 'GET' && url.pathname === '/health') {
      const mem = readJSON(MEMORY, null);
      return send(res, 200, { ok: true, version: VERSION, last_run: mem?.last_run ?? null, refreshing: !!engine?.status.running, recapping: engine?.status.recap === 'running' });
    }
    if (req.method === 'GET' && url.pathname === '/memory') return send(res, 200, readMem(cfg));
    if (req.method === 'GET' && url.pathname === '/status') return send(res, 200, engine.status);
    if (req.method === 'GET' && url.pathname === '/config') return send(res, 200, publicConfig(cfg));
    if (req.method === 'PUT' && url.pathname === '/config') return readBody(req).then((b) => {
      const err = applyConfig(cfg, b);
      if (err) return send(res, 400, { error: err });
      writeJSON(CONFIG, cfg);
      send(res, 200, publicConfig(cfg));
    }).catch(fail);
    // Your edits: applied synchronously (read → change → write), answer with the new memory.
    const edit = (fn) => readBody(req).then((b) => {
      const mem = readMem(cfg), err = fn(mem, b);
      if (err) return send(res, 400, { error: err });
      writeJSON(MEMORY, mem); send(res, 200, mem);
    }).catch(fail);
    if (req.method === 'POST' && url.pathname === '/todos') return edit((mem, b) => applyTodoOp(mem, b || {}));
    if (req.method === 'POST' && url.pathname === '/plan') return edit((mem, b) => setTop3(mem, b?.top3));
    if (req.method === 'POST' && url.pathname === '/followups') return edit((mem, b) => {
      const f = (mem.followups || []).find((x) => x.id === b?.id);
      if (!f) return 'no such follow-up';
      if (b.op !== 'dismiss') return 'unknown op';
      f.status = 'dismissed'; return null;
    });
    if (req.method === 'POST' && url.pathname === '/recap') {
      if (engine.status.recap === 'running') return send(res, 409, { error: 'already running', status: engine.status });
      engine.recap('manual').catch((e) => console.error('recap failed', e));
      return send(res, 202, { started: true });
    }
    if (req.method === 'GET' && url.pathname === '/recap-prompt') return send(res, 200, { text: readRecapPrompt(DIR), max: RECAP_MAX });
    if (req.method === 'PUT' && url.pathname === '/recap-prompt') return readBody(req).then((b) => {
      if (typeof b?.text !== 'string' || !b.text.trim() || b.text.length > RECAP_MAX) return send(res, 400, { error: `text must be 1–${RECAP_MAX} characters` });
      writeRecapPrompt(DIR, b.text); send(res, 200, { text: readRecapPrompt(DIR), max: RECAP_MAX });
    }).catch(fail);
    if (req.method === 'DELETE' && url.pathname === '/recap-prompt') { resetRecapPrompt(DIR); return send(res, 200, { text: readRecapPrompt(DIR), max: RECAP_MAX }); }
    if (req.method === 'GET' && url.pathname === '/instructions') return send(res, 200, { text: readInstructions(DIR), max: INSTR_MAX });
    if (req.method === 'PUT' && url.pathname === '/instructions') return readBody(req).then((b) => {
      if (typeof b?.text !== 'string' || b.text.length > INSTR_MAX) return send(res, 400, { error: `text must be a string up to ${INSTR_MAX} characters` });
      writeInstructions(DIR, b.text); send(res, 200, { text: readInstructions(DIR), max: INSTR_MAX });
    }).catch(fail);
    if (req.method === 'DELETE' && url.pathname === '/instructions') { resetInstructions(DIR); return send(res, 200, { text: readInstructions(DIR), max: INSTR_MAX }); }
    // Long Claude work runs as a background job (recorded in memory.jobs): the request returns 202 at once and the
    // page follows the job, so a refresh or a closed tab never loses it.
    const job = (key, info, fn) => {
      if (!startJob(cfg, key, info, fn)) return send(res, 409, { error: 'already running', job: key });
      send(res, 202, { job: key });
    };
    if (req.method === 'POST' && url.pathname === '/todos/tidy') return job('tidy', { kind: 'tidy' }, () => engine.tidyTodos(true).then((m) => ({ text: m.length ? `Merged ${m.length} group(s) of duplicates` : 'No duplicates found' })));
    const am = url.pathname.match(/^\/items\/([^/]+)\/action$/);
    if (req.method === 'POST' && am) return readBody(req).then((b) => {
      const id = decodeURIComponent(am[1]);
      if (!['reply', 'explain', 'save_draft', 'instruct'].includes(b.action)) return assistant.action(id, b).then((r) => send(res, 200, r), (e) => send(res, e.code || 502, { error: e.message }));
      const it = readMem(cfg).items.find((x) => x.id === id);
      if (!it) return send(res, 404, { error: 'no such item' });
      const app = it.source === 'gmail' ? 'Gmail' : 'Slack';
      const label = { reply: `Reading the thread and drafting a ${b.tone || 'short'} reply…`, explain: 'Reading the thread and linked docs…', save_draft: `Saving the draft in ${app}…`, instruct: 'Working on your instruction…' }[b.action];
      job(`item:${id}`, { kind: b.action, label, item: id, ...(b.action === 'instruct' && { q: String(b.instruction || '').slice(0, 500) }) }, () => assistant.action(id, b));
    }).catch(fail);
    const ta = url.pathname.match(/^\/todos\/([^/]+)\/ask$/);
    if (req.method === 'POST' && ta) return readBody(req).then((b) => {
      const id = decodeURIComponent(ta[1]), text = String(b?.text || '').trim();
      if (!text) return send(res, 400, { error: 'text required' });
      if (!readMem(cfg).todos.some((t) => t.id === id && !t.deleted)) return send(res, 404, { error: 'no such todo' });
      job(`todo:${id}`, { kind: 'todo_ask', label: 'Checking your sources…', todo: id, q: text.slice(0, 500) }, () => assistant.todoAsk(id, text));
    }).catch(fail);
    if (req.method === 'POST' && url.pathname === '/chat') return readBody(req).then((b) => {
      if (!b?.text?.trim()) return send(res, 400, { error: 'text required' });
      job('chat', { kind: 'chat' }, () => assistant.chat(String(b.text).slice(0, 4000)));
    }).catch(fail);
    const mp = url.pathname.match(/^\/meetings\/([^/]+)\/prep$/);
    if (req.method === 'POST' && mp) return readBody(req).then((b) => {
      const id = decodeURIComponent(mp[1]), cached = readMem(cfg).meeting_prep?.[id];
      if (cached && !b?.force) return send(res, 200, cached);
      job(`prep:${id}`, { kind: 'prep', meeting: id }, () => assistant.meetingPrep(id, !!b?.force).then((p) => ({ skipped: p.skipped || [] })));
    }).catch(fail);
    const mn = url.pathname.match(/^\/meetings\/([^/]+)\/notes$/);
    if (req.method === 'POST' && mn) return readBody(req).then((b) => {
      if (!String(b?.text || '').trim()) return send(res, 400, { error: 'paste the transcript as text' });
      const id = decodeURIComponent(mn[1]);
      // Notes first, then they are folded into the current recap (Needs you, Workstreams, Today) right away.
      job(`notes:${id}`, { kind: 'notes', meeting: id }, () => assistant.meetingNotes(id, String(b.text)).then(() => engine.mergeNotes(id)));
    }).catch(fail);
    const mr = url.pathname.match(/^\/(?:meetings|items)\/([^/]+)\/rsvp$/);
    if (req.method === 'POST' && mr) return readBody(req).then((b) => {
      if (!['accepted', 'tentative', 'declined'].includes(b?.response)) return send(res, 400, { error: 'response must be accepted, tentative or declined' });
      const id = decodeURIComponent(mr[1]);
      job(`rsvp:${id}`, { kind: 'rsvp', target: id, response: b.response }, () => assistant.rsvp(id, b.response));
    }).catch(fail);
    if (req.method === 'POST' && url.pathname === '/notes/clean') return readBody(req).then((b) => {
      if (!String(b?.text || '').trim()) return send(res, 400, { error: 'text required' });
      job(`note:${Date.now()}`, { kind: 'note', words: String(b.text).trim().split(/\s+/).length }, () => assistant.cleanNote(b.text));
    }).catch(fail);
    if (req.method === 'GET' && url.pathname === '/usage') return send(res, 200, readUsage());
    if (req.method === 'GET' && url.pathname === '/runs') return send(res, 200, readRuns(Math.min(1000, +url.searchParams.get('limit') || 200)));
    if (req.method === 'POST' && url.pathname === '/recap/draft') return readBody(req).then((b) => {
      engine.saveDraft(String(b.id), String(b.at)).catch((e) => console.error(`draft save error: ${e.message}`));
      send(res, 202, { started: true });
    }).catch(fail);
    // A briefing entry: { id } (recap.keys value, or "section:index") and/or { section, index }; see engine locate().
    const entryRef = (b) => {
      const id = typeof b.id === 'string' && b.id.length <= 80 ? b.id : null;
      if (!id && (!['waiting', 'where', 'today'].includes(b.section) || !Number.isInteger(b.index))) throw Object.assign(new Error('id, or section and index, required'), { code: 400 });
      return { id, section: b.section, index: b.index };
    };
    if (req.method === 'POST' && url.pathname === '/recap/ask') return readBody(req).then((b) => {
      if (!String(b.text || '').trim()) throw Object.assign(new Error('text required'), { code: 400 });
      return engine.recapAsk(entryRef(b), String(b.text).slice(0, 2000));
    }).then((r) => send(res, 200, r), (e) => send(res, e.code || 502, { error: e.message }));
    if (req.method === 'POST' && url.pathname === '/recap/done') return readBody(req).then((b) => {
      if (typeof b.done !== 'boolean') throw Object.assign(new Error('done required'), { code: 400 });
      return engine.recapDone(entryRef(b), b.done);
    }).then((r) => send(res, 200, r), (e) => send(res, e.code || 502, { error: e.message }));
    if (req.method === 'GET' && url.pathname === '/continue') return send(res, 200, assistant.continueInfo());
    if (req.method === 'GET' && url.pathname === '/slack/channels') return assistant.slackChannels(url.searchParams.get('refresh') === '1').then((c) => send(res, 200, c), (e) => send(res, 502, { error: e.message }));
    if (req.method === 'GET' && url.pathname === '/connections') {
      return engine.connections().then((c) => send(res, 200, c), (e) => send(res, 502, { error: e.message }));
    }
    if (req.method === 'POST' && url.pathname === '/refresh') return readBody(req).then((b) => {
      const only = Array.isArray(b?.sources) ? b.sources.filter((s) => SOURCES.includes(s)) : null;
      if (Array.isArray(b?.sources) && !only.length) return send(res, 400, { error: `sources must be some of ${SOURCES.join(', ')}` });
      const r = engine.refresh('manual', only);
      if (r === 'queued') return send(res, 202, { queued: true, status: engine.status });
      r.catch((e) => console.error('refresh failed', e));
      send(res, 202, { started: true, status: engine.status });
    }).catch(fail);
    send(res, 404, { error: 'not found' });
  };
}

// Settings the tab may read and change. The token and allowed origins are never exposed or editable over HTTP.
const publicConfig = ({ name, role, watched_channels, work_hours, models, timezone, voice }) => ({ name, role, watched_channels, work_hours, models: { ...MODEL_DEFAULTS, ...models }, timezone, voice, voices: VOICES });
// What each job uses unless you pick another model in Settings (engine.js and assistant.js fall back to the same).
const MODEL_DEFAULTS = { worker: 'sonnet', combine: 'sonnet', recap: 'opus', prep: 'sonnet', chat: 'sonnet' };
const MODELS = ['haiku', 'sonnet', 'opus'];
function applyConfig(cfg, b) {
  if (!b || typeof b !== 'object') return 'expected an object';
  if ('watched_channels' in b) {
    if (!Array.isArray(b.watched_channels) || b.watched_channels.length > 50) return 'watched_channels must be a list (max 50)';
    const ch = b.watched_channels.map((c) => '#' + String(c).trim().replace(/^#/, '').toLowerCase()).filter((c) => /^#[a-z0-9._-]{1,80}$/.test(c));
    cfg.watched_channels = [...new Set(ch)];
  }
  if ('work_hours' in b) {
    const { days, start, end } = b.work_hours || {};
    if (!Array.isArray(days) || !days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return 'work_hours.days must be 0–6';
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > 23 || start > end) return 'work_hours start/end must be hours 0–23, start ≤ end';
    cfg.work_hours = { days: [...new Set(days)].sort(), start, end };
  }
  for (const [k, max] of [['name', 60], ['role', 120]]) if (k in b) {
    const v = String(b[k] ?? '').replace(/\s+/g, ' ').trim();
    if (v.length > max) return `${k} must be at most ${max} characters`;
    cfg[k] = v;
  }
  if ('name' in b || 'role' in b) setUserName(cfg.name, cfg.role);
  if ('timezone' in b) {
    try { new Intl.DateTimeFormat('en', { timeZone: b.timezone }); } catch { return 'timezone must be an IANA name such as Europe/London'; }
    cfg.timezone = b.timezone;
  }
  if ('voice' in b) {
    if (!VOICES.includes(b.voice)) return `voice must be one of ${VOICES.join(', ')}`;
    cfg.voice = b.voice;
  }
  if ('models' in b) {
    const m = b.models || {};
    if (![m.worker, m.combine, m.recap, m.prep, m.chat].every((x) => x === undefined || MODELS.includes(x))) return `models must be one of ${MODELS.join(', ')}`;
    cfg.models = { ...cfg.models, ...m };
  }
  return null;
}
// Body limit 600 KB: room for a pasted meeting transcript. Resolves only to a plain object (so handlers can read b.x).
const bad = (code, msg) => Object.assign(new Error(msg), { code });
function readBody(req) {
  return new Promise((resolve, reject) => {
    // Too large: stop collecting and drain the rest (not destroy), so the 413 still reaches the page.
    let d = ''; const onData = (c) => { d += c; if (d.length > 6e5) { d = ''; req.off('data', onData); req.resume(); reject(bad(413, 'body too large')); } };
    req.on('data', onData);
    req.on('error', reject);
    req.on('end', () => {
      let b; try { b = JSON.parse(d || '{}'); } catch { return reject(bad(400, 'bad JSON')); }
      if (!b || typeof b !== 'object' || Array.isArray(b)) return reject(bad(400, 'body must be a JSON object'));
      resolve((req.body = b));
    });
  });
}

function send(res, code, body) {
  if (res.headersSent) return; // a late error after the answer went out
  if (!Number.isInteger(code)) code = 500; // e.code can be a string such as 'ENOENT'
  res.writeHead(code, body ? { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } : {});
  res.end(body ? JSON.stringify(body) : undefined);
}

if (require.main === module) {
  const cfg = loadConfig();
  setUsageDir(DIR);
  setUserName(cfg.name, cfg.role);
  // Backstop: a stray rejection is logged instead of killing the helper (and every running job with it).
  process.on('unhandledRejection', (e) => console.error(new Date().toISOString(), 'unhandled rejection:', e?.stack || e));
  if (process.argv[2] === 'token') { console.log(cfg.token); process.exit(0); }
  const engine = createEngine({ dir: DIR, cfg, readMem: () => readMem(cfg), writeMem: (m) => writeJSON(MEMORY, m) });
  const assistant = createAssistant({ dir: DIR, cfg, readMem: () => readMem(cfg), writeMem: (m) => writeJSON(MEMORY, m), saveConfig: () => writeJSON(CONFIG, cfg) });
  // Jobs still "running" from before a restart can never finish: mark them failed so the page stops waiting on them.
  { const m = readMem(cfg), now = new Date().toISOString(); let n = 0;
    for (const j of Object.values(m.jobs || {})) if (j.status === 'running') { Object.assign(j, { status: 'error', error: 'Homi restarted while this was running. Try again.', done_at: now }); n++; }
    // Same for briefing questions and draft saves, which keep their own "running" marks on the recap.
    for (const a of Object.values(m.recap?.asks || {})) if (a.status === 'running') { Object.assign(a, { status: 'error', error: 'Homi restarted while this was running. Try again.' }); n++; }
    for (const n0 of Object.values(m.recap?.notes || {}).flat()) if (n0.draft?.saving) { Object.assign(n0.draft, { saving: false, error: 'Homi restarted while saving. Try again.' }); n++; }
    if (n) writeJSON(MEMORY, m); }
  engine.startScheduler();
  http.createServer(handler(cfg, engine, assistant)).listen(cfg.port, '127.0.0.1', () =>
    console.log(`${new Date().toISOString()} Homi helper ${VERSION} on http://127.0.0.1:${cfg.port} (data: ${DIR})`));
}

module.exports = { handler, loadConfig, tokenOk, applyConfig };
