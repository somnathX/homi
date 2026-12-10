# Homi: design notes

The working design document kept while building Homi: decisions, data model, prompts and phases. For installing and using Homi, see the [README](../README.md).

| The new tab | An ask, opened |
|---|---|
| ![Homi's new tab, light](screenshots/homi-light.png) | ![An ask opened with next step and actions](screenshots/homi-detail.png) |
| ![Homi's new tab, dark](screenshots/homi-dark.png) | <sub>All screenshots use the built-in demo data (`src/lib/demo.ts`); every name in them is made up. Retake them after UI changes: `npm run dev`, open the page with the helper stopped, 1440×900 at 2×.</sub> |


> Named after **Homi J. Bhabha**, the physicist who founded India's nuclear programme and built its institutions from scratch. Homi brings the same idea to your workday: turn a lot of scattered energy into something focused and useful.

Homi is a Chrome new-tab page that works as a **personal chief of staff**. Every new tab shows:
- a **recap** of where things stand: who needs you, how each workstream is going, and what to do today, written from your own recap prompt
- what's waiting on you across **Slack, Microsoft Teams, Gmail, Google Calendar, Notion, Google Drive, Linear and GitLab**
- your meetings, each with one-click **prep** and **RSVP**
- your **plan** (todos, top 3, follow-ups, an importance × effort chart) and timestamped **notes**, typed or by voice
- **Ask**, a chat with Claude that knows all of it

Claude reads and prepares; **you** decide, send and close.

**Status (2026-11-16, v0.11).** Built and in daily use:
- The helper runs at login and refreshes hourly, 08–19 Mon–Fri. It writes a recap every morning and runs every long job in the background.
- The page runs as an installed extension (`dist/`) or at <http://localhost:4850/newtab.html> while developing.

Not yet tried on real data:
- **Save draft to Gmail/Slack**
- **RSVP on a real event**
- **Voice notes inside the installed extension** (they work on the localhost page)

GitLab has no claude.ai connector, so Homi reads your **GitLab To-Do list** itself with the `glab` CLI and your own login (review requests, approvals, mentions, assignments, unmergeable or failed MRs). Pipelines and deploys beyond that aren't read yet.

---

## Setup

**1. Install the helper** (once; it then starts at every login and restarts if it crashes):
```bash
sh ./helper/install.sh
```
It prints a token. To copy it again later:
```bash
node ./helper/homi.js token | pbcopy
```

**2. Build the page:**
```bash
npm install && npm run build
```
- **As your new tab:** `chrome://extensions` → **Developer mode** on → **Load unpacked** → pick the **`dist`** folder. After code changes: `npm run build`, then ↻ on the Homi card.
- **While developing:** `npm run dev` and open <http://localhost:4850/newtab.html>. Edits show instantly, and it talks to the real helper, because `http://localhost:4850` and `http://127.0.0.1:4850` are in `allowed_origins` in `~/.homi/config.json`.

**3. Connect:** if the helper has no token for this page, the token dialog opens by itself. Paste the token and press **Connect**. The extension and the localhost page each keep their own copy.

**4. Settings** (⚙ top right, or `,`):

| Section | What it does |
|---|---|
| Connections | Live status of the six claude.ai connectors, plus each one's last refresh result. Fix one at claude.ai → Settings → Connectors |
| Watched Slack channels | **+ Add** opens a searchable list of your channels (cached a day, "Reload channel list" re-fetches). If nothing matches, add the typed name anyway |
| What Homi should remember | Your standing instructions (`~/.homi/instructions.md`; the defaults in `helper/default-instructions.md` until you save), read by every run |
| Recap prompt | The prompt the recap uses word for word (`~/.homi/recap-prompt.md` once edited) |
| Automatic refresh | Days and from/to hours |
| Reader model / Recap model | Haiku · Sonnet · Opus for the hourly readers; Sonnet · Opus for the recap |
| Usage | Today, last 7 days and daily average, by type of run, with tokens |
| Helper | Version, address, change token |

**From the terminal:**
```bash
curl -s -H "Authorization: Bearer $(node ./helper/homi.js token)" http://127.0.0.1:4848/health
```
```bash
curl -s -X POST -H "Authorization: Bearer $(node ./helper/homi.js token)" http://127.0.0.1:4848/refresh
```
After changing helper code, restart it:
```bash
launchctl kickstart -k gui/$(id -u)/com.homi.helper
```
Logs: `~/.homi/logs/helper.log`. Every Claude run is also logged in `~/.homi/runs.jsonl`. To remove the helper (this keeps `~/.homi`):
```bash
sh ./helper/install.sh uninstall
```

---

## 1. Decisions at a glance

| Topic | Decision |
|---|---|
| Audience | Personal use. Publishing would need a rework (§15) |
| Browser | Google Chrome only. No Mac app |
| Brain | Claude Code (`claude -p`) on your Mac, signed in with your claude.ai plan, using your claude.ai connectors. Nothing is billed per run; runs count against plan limits |
| Hosting | Local only: a helper on `127.0.0.1:4848`. No server |
| Storage | `~/.homi/` on the Mac is the source of truth. The page keeps only notes, the scratchpad, theme and view choices in the browser |
| Sources | Slack, Microsoft Teams (chats and channels only, through the Microsoft 365 connector), Gmail, Google Calendar, Notion, Google Drive, Linear, and GitLab (your To-Do list, read by the helper with `glab api todos`, one fixed read-only GET; the model never gets a shell. Run `glab auth login` once; Settings → Connections shows whether it works) |
| Schedule | Hourly, 08:00–19:00, Mon–Fri, Mac timezone. The first run each day also writes the recap. Refresh any time |
| Brief | The **recap** (one deep run over all sources with your own prompt) plus **hourly readers** (cheap, incremental, fill the inbox) |
| Actions | Claude reads everything. It may save **drafts** (Gmail, Slack) and create Notion pages or Google Docs **when you ask**. It never sends or deletes. It changes an RSVP only when **you click** Yes / Maybe / No |
| Todos | Both you and Claude create them. **Only you close them.** Your scores, dates and text are never overwritten |
| Work happens | In the helper, as background jobs. Closing or refreshing the page never loses work |
| Voice | Technical chief of staff: conclusions first, evidence, no fluff; "unverified" and "inferred" said out loud |
| Spoken brief | Each briefing writes a fresh ~30-second spoken script in Homi's own upbeat, JARVIS-style personality; Kokoro (open-source, on the Mac) reads it in the George voice. Free, private. Considered: OpenAI TTS (best, paid, sends text out), Sarvam Bulbul (Indian voices, paid after free credits), ElevenLabs |
| Name | Homi |

---

## 2. Architecture

```
┌──────────────────────────┐  HTTP 127.0.0.1:4848 · Bearer token · Origin allow-list  ┌───────────────────────────────┐
│ Chrome new tab (dist/)   │ ⇄──────────────────────────────────────────────────────⇄ │ Homi helper (Node, launchd)   │
│ or localhost:4850 (dev)  │                                                          │ ~/.homi/                      │
│ React · shadcn/ui        │  polls /status and /memory while anything runs           │ · scheduler (hourly, recap)   │
│ renders memory.json      │                                                          │ · background jobs             │
│ notes, scratchpad local  │                                                          │ · memory.json (truth)         │
└──────────────────────────┘                                                          └───────────────┬───────────────┘
                                                                                                      │ spawns
                                                                                                      ▼
                                   claude -p  (claude.ai login · read-only tool allow-lists · JSON schema output)
                                   claude.ai connectors: Slack · Teams · Gmail · Calendar · Notion · Drive · Linear  (+ GitLab via glab)
```

### Hourly refresh
```
Refresh (hourly, Check everything, or one source from the ↻ menu)
  ├─ Slack · Teams · Gmail · Calendar · Notion · Drive · Linear · GitLab readers, in parallel, read-only
  │    each reads only since its own cursor, re-checks items still shown as waiting,
  │    checks follow-ups that are due, and fails loudly if it couldn't use its tools (one retry)
  ↓  merged in code as each reader finishes (window check, dedupe, your edits kept)
  Brief step (full refreshes only): headline, bottom line, top 3, 19:00 wrap-up
```
A request for another source while one runs is **queued** and runs right after.

### Recap
One Claude run (Opus by default) with read access to every source and your **recap prompt**. It covers the time since the last recap; the first one reaches back to the previous workday's start. It writes:
- **Needs you:** who, when, the exact ask, a link
- **Workstreams:** one line each with a status, plus detail points
- **Today's plan:** ordered steps
- an offer of help

It also clears inbox items that no longer need you, and it becomes the start of that day's Ask conversation. It runs after the first refresh of each workday and on **Rebuild briefing**.

- **Carry forward:** a new recap starts from the previous one (sent as data), not from scratch. Every workstream and waiting entry that still stands is kept and re-checked; one is removed only with evidence that it is resolved, answered, done or no longer yours, and each removal is listed in `dropped` with its reason. New things from the window are then added. (Before this, **Rebuild briefing** read only the hours since the last recap and replaced everything, so older items such as the KMS thread with Josh vanished.)
- **Versions:** the recap being replaced moves to `recap_history` (newest first; every version of the day is kept, and at the new day the full list goes to `history/<date>.json` while `memory.json` keeps the latest 10). The Brief's "briefing 02:51 ▾" opens the list of versions with their counts; an earlier one shows read-only with a "Back to the current briefing" banner (no questions on old versions).
- **Nothing closed vanishes: the Closed section.** At the bottom of Needs you, Workstreams and Updates, **closed today stays right in the list**, struck through, with who closed it and the time, so you see the day's progress; the folded **Closed** section below ("4 · yesterday") holds **yesterday** by default, newest first, and **Show older** loads the last 7 days, then 14, 28… from the helper, so the list stays short however long Homi runs. Each row has **who closed it** and why: *Closed by You* (ticked done, dismissed, RSVP), *Closed by Homi* (after your comment, with its answer; or a source showed you replied), *Closed by Briefing* (the rebuild found it resolved, with the evidence) or *Closed by Meeting notes* (answered in a meeting). The helper appends each closure to `~/.homi/closed.jsonl` (0600, never pruned; unticking or undoing a dismiss writes a reopen line, so it leaves Closed). `GET /closed?days=N` (the page loads 2 days with the memory, more on Show older). On first start it is seeded from memory. A ticked entry still in the current briefing stays in place struck through and joins Closed once the briefing drops it. This replaces the old "dropped since the previous briefing" list.
- **Each briefing reads what was closed:** everything closed since the previous briefing, and always at least the last two days (so yesterday's closures count), goes into the prompt as data with who closed it and why. The briefing does not bring a closed entry back unless something new reopens it, and reflects closures in their workstream (a blocker cleared, an ask answered).

### Background jobs
Item actions (Reply, Explain, Save draft, Tell Homi), Ask, meeting prep, RSVP, voice-note cleanup and recap questions all run in the helper:
- A request returns `202` at once.
- The job is recorded in `memory.jobs` (`running → done | error`, finished ones kept 30 minutes).
- The page shows what's running, even after a refresh, picks up results when they land, and announces each finish once.
- **Meeting prep runs in parallel, in about 2 minutes.** Phase 1: one short reader per source (Slack, Teams, Gmail, Calendar, Linear, Notion, Drive), all at once, each with only its own tools, the worker model (`models.worker`, Haiku here), low effort, about 6 tool calls and a hard 100 second deadline (`READ_MS` in `assistant.js`); each returns up to 8 cited findings. Phase 2: one run with no tools (`models.prep`, Sonnet, low effort) writes the prep from the findings. Measured on a real meeting: readers 27 to 52 seconds, writing 61 seconds, 2 min 17 s in all (it was one 2 to 8 minute run before, and a single hung connector call lost everything). A reader that fails or misses the deadline is skipped, the prep says "Skipped Linear: it did not answer in time.", and the notification is amber; if no source answers, the prep fails. Worst case about 4.5 minutes.
- **Meeting notes** (from a transcript) still run as one Claude run, since tools are only used to look up links: each connector call gives up after 60 seconds, and if the run times out waiting on one source's tool it runs again without that source, at most two skipped (`claudeSkipping` in `engine.js`); the notes record `skipped`.

### Why this shape
- **Local helper:** Chrome can't run Claude or use your connectors. The terminal `claude` can, and it's covered by your plan.
- **Recap plus hourly readers:** only a run that sees everything at once can tell the story ("fix on staging, not prod; release Tuesday"). Narrow readers are cheap enough to run every hour and catch new notifications.
- **Jobs in the helper:** scheduled runs happen with no tab open, and long Claude work shouldn't depend on a page staying open.

---

## 3. The page

```
[H Homi]          [ Ask Homi anything, or tell it what to do   ⌘K ]        ● Updated 4 min ago ▾  ⚙ │ 09:12
┌ Briefing ────────────────────────────────┐ ┌ ▢ Today  9 of 9 left ───────┐ ┌ ☰ Plan  7 open    Priority chart ┐
│ Good morning  Mon 16 Nov · recap 02:51 │ │ ┌ Next · in 3 h 19 min ────┐ │ │ Add a todo                       │
│ This is release week… (2 lines)  More     │ │ │ Team daily call          │ │ │ Follow-ups · Top priorities ·    │
│ Needs you 7  Workstreams 5  Updates 2        │ │ [Join] [View prep]       │ │ │ Other · Show n done              │
│ [logo] Anna Lee  Fri 13:05     💬1  + │ │ └──────────────────────────┘ │ │                                  │
│        the ask, in full sentences      │ │ 08 ▭ ▨▨ ▭▭ ▨▨▨ 19            │ ├ ✎ Notes  3              🎙 ✎   ┤
│ [logo] Sanaya …                     ✓  │ │ 05:41 ───────────            │ │ Add a note…                      │
│                                        │ │   3 h 19 min free            │ │ ● the note                       │
│                                        │ │ 09:00 ▎Team daily call    ▷  │ │   Today 08:40                    │
│                                        │ │       Prep ready · 7 people  │ │                                  │
└────────────────────────────────────────┘ └──────────────────────────────┘ └──────────────────────────────────┘
```
Laptop first: three columns of cards on one screen at 1200px or wider, and each card scrolls on its own. The left column is one card, the Brief, so whichever list is open gets the full height. **Column order:** Brief | Plan · Notes | Today (the calendar sits on the far right). **Folding:** the Plan · Notes column and the Today column each have a fold button (⇥) in their header, and `\` folds or opens both at once (focus mode). A folded column becomes a 52px rail: Plan shows open todos and notes; Today shows the next meeting time, a countdown ("in 2h", "now") and an amber dot when an invite is not answered. **Clicking a rail icon opens a peek**: the full card floats beside the rail and nothing else moves (Esc or a click outside closes it); the top arrow on the rail, or "Keep … open" in the peek, opens the column for good. Remembered in `homi-folded`; below 1200px columns never fold. Below 1200px it's two columns and the page scrolls; below 900px, one.

**Voice brief.** A speaker button beside *Rebuild briefing* plays the briefing read aloud, about 30 seconds, in Kokoro's **George** voice (calm British male). It is not the screen read back: each briefing run also writes a fresh `spoken` script in Homi's own personality, an upbeat assistant in the spirit of JARVIS and FRIDAY: quick, playful, a little cheeky, on your side. 60–75 words, a greeting that fits your local time (passed in as `{local_now}`) and changes every time, the most important thing first, one wry observation built on a real fact, one recommendation, a varied sign-off; no links, ids, emojis or "sir". George reads it 10% faster than normal for energy. Right after the briefing is saved, the helper turns it into audio with **Kokoro** (open-source neural TTS, `kokoro-js`, run on this Mac; nothing leaves it) and keeps it in `~/.homi/voice.wav` (0600), so a click plays at once; if it isn't ready, `GET /voice` makes it (about 10 seconds; the first time also downloads the ~90 MB model from Hugging Face). Older briefings without a script fall back to the headline and the top three asks. Click again to stop; clicking while it loads cancels (`Voice.tsx`, `helper/voice.js`).

**Top bar**
- **Quick links** next to the logo: **+** opens a small editor (address, optional name; a pencil loads a link back into the form to change its name or address, Save or Cancel; × removes it); each link shows as its icon and name and always opens in a new tab (names cut at about 96 px; hover shows the site's address). Known apps get their logo (GitLab, Linear, Slack, Teams, Notion, Drive, Gmail, Calendar), other sites get Chrome's cached favicon (the extension's `favicon` permission, so no request leaves the browser), else a letter. **+** comes first and its list opens every link; links that don't fit drop out whole (the row wraps onto a hidden second line) instead of being cut in half. Kept in this browser's `localStorage` (`homi-links`); the helper never sees them (`QuickLinks.tsx`).
- **Ask** is a command bar that drops down into today's conversation, which is saved in the helper.
- **Status control** (● Updated 4 min ago ▾): the dot is green / amber (working) / red (helper off or no token). It opens one menu: *Check everything*, one source (each row shows its own state: Refreshing / Queued / Updated / Failed / how long ago), *Rebuild the briefing*, and the helper line with *Change token*.
- **Clock** (top right): hours, minutes and seconds, ticking every second. 24-hour by default; click it, or use Settings → General → Clock, to switch to 12-hour ("3:26:54 PM"). Remembered in this browser (`homi-clock12`). Times elsewhere on the page stay 24-hour.
- **Activity log** (bell → *Activity log*, or the status menu): **everything you asked Homi and everything it did, with its answers**, newest first, by day, with tabs You · Homi · Background and a search box; *Show older* pages back. Each line says what happened ("Asked for a short reply: Anna Lee: TRA-163", "Answered your comment on …", "Read all sources; linear failed"), with **You:** what you wrote, **Homi:** what it answered (or the error), a note when it changed the briefing ("Removed the entry from the briefing"), and *Open* when it points somewhere. The helper writes it to `~/.homi/activity.jsonl` (0600, one JSON line per event, **never pruned**): every change you make through the page (logged once the helper accepted it; refused ones are not), every background job with its result, every briefing comment with Homi's answer, and every refresh and briefing run. On first start it is seeded with the answers already in memory. `GET /activity?limit=&before=` reads it.
- **A comment answer can't vanish any more:** the notification carries Homi's answer itself, and if Homi removed the entry, clicking it opens the activity log. Homi also no longer removes an entry when its answer asks you something or offers to do something ("Want the draft?"); it updates the entry instead, so you can reply.
- **🔔 Notifications** (left of Settings): three kinds, with tabs **All · You asked · Meetings · Background** (each with its unread count). **You asked** = replies, explanations, Ask answers, comment answers, todo checks, drafts saved, RSVPs and a briefing you rebuilt; **Meetings** = prep and notes; **Background** = scheduled refreshes and briefings. Background ones never pop a toast and never count as new unless they failed, and only the latest of each kind is kept (no more one "Brief updated" per hour); old lists are tidied the same way on load. Everything Homi finishes lands here, newest first: briefing rebuilt or failed, brief refreshed (and which sources failed), reply drafted, explained, instruction done, draft saved, Ask answered, a todo checked, meeting prep ready, meeting notes ready, RSVP changed, voice note cleaned up, a briefing comment answered, and every failure. Each also pops a toast with **Open** when it finishes while the page is open; jobs that finished while no Homi tab was open (the helper keeps finished jobs 30 minutes) are added quietly. Clicking one opens where it happened: the meeting dialog, the Inbox item (expanded), the Ask panel, the Plan or Notes tab, or the briefing list the comment was on, and marks it read; *Mark all read* clears the count. Kept in this browser's `localStorage` (`homi-notifs`, newest 300, the data itself stays in `memory.json`) and shared live between open Homi tabs.
- **⚙ Settings.** Theme and the shortcut list live in Settings → General; the scratchpad opens from Notes or `s`.

**Briefing** (the left card; called "recap" in the code, the helper and `memory.json`, since it started as one. It is now a living document: rebuilt by the briefing run, updated by meeting notes, questions and ticks)
- A compact header: the greeting with the date and recap time on the same line, and **Rebuild briefing** at the right ("Writing recap…" while it runs; also in the status menu). The headline is kept to two lines; **More** shows all of it plus what changed since, unchecked sources and failures.
- **Short by design** (word limits in `RECAP_TASK`, `engine.js`): headline at most 25 words, each ask ONE sentence of at most 20 words (what and by when, no thread history), workstream summary at most 12 words, points at most 20, today's steps at most 15. Several asks from one person in one thread become one entry. The briefing also reads Google Drive (shares, comments for you, your docs others changed) and the GitLab To-Do list the helper passes in.
- **Right now** (from design C), pinned above the tabs whatever tab is open: up to 3 asks that can't wait, urgent first, then ones due today ("by 15:00", "today", "EOD"), each with its deadline in red (urgent) or amber (due today). The first one gets the screen's one filled button. They leave the Waiting on you list, so nothing shows twice; the "N urgent" tag under the headline hides while Right now shows them. The meeting about to start stays in the Next-up tile on the right.
- Tabs are named as in design C: **Waiting on you** (was Needs you) · **Your work** (was Workstreams) · **For your information** (was Updates) · **Connections**. The details below still use the old names in places.
- **Four tabs, one row, nothing listed twice** (`[` / `]` switch; the choice is remembered): **Needs you** · **Workstreams** · **Updates** · **Connections**. Needs you is the one place for "someone is waiting on me": the briefing's asks first, then *Also waiting in your inbox* with the waiting items the briefing doesn't already cover (matched by the entry's `item_id`); its count is both together. The briefing's old *Today* suggestions moved to Plan ("Suggested for today"), since the Today card and Plan already cover your day. Without a recap the card shows Needs you (every waiting item) and Updates. A saved view from before (`inbox`, `today`) opens Updates or Needs you.
  - **Adding to Plan uses a short title.** The recap writes a todo title for every entry (verb first, at most 10 words, with the [MR !1028](…) or [FAL-327](…) link when it saw one), and **+** puts that in Plan, not the whole paragraph. Older recaps fall back to the long text.
  - **Recap and Plan stay in step.** A todo added with **+** remembers its entry: ticking the entry closes the todo, and closing the todo in Plan ticks the entry (reopening undoes both). Matching is by the entry's id, so it lasts for that recap; the next recap drops ticked entries anyway.
  - **Every entry in Needs you and Workstreams has a done checkbox** (left). Ticked entries are struck through; the tick is saved in the helper (`recap.done`), and the next recap drops them with the reason "Marked done by the user" (shown in the dropped list).
  - **Needs you:** source logo beside the name, who, when, then **one short line**: the recap's todo title (verb first, at most 10 words, with its link). Click the line for the full ask underneath; older recaps without a title show the ask cut to two lines. **Grouped by person:** several asks from one person show under one name row ("Alex Morgan · 3 asks"), each ask its own line with its time, tick and actions; groups keep the order of each person's most urgent ask. **+** to Plan, *Add all to Plan*. *Add all* counts what's left ("Add the other 2 to Plan") and ends as "All in Plan". On hover: Open in the app, and the tray button (*Reply, explain or dismiss*), which opens the inbox item's panel (drafts, explain, todo, dismiss, RSVP) inline under the entry.
  - **Workstreams:** just the title (with an arrow to open it) and status dot (Blocked / At risk / Needs you / On track / FYI); click to open the summary and points. **+** sends the workstream to Plan ("Project: summary"), and each point inside an open workstream has its own **+**. Both turn into a green check once added; a point's + shows when you hover it.
- **Connections** (tab, or `g`): how your work fits together. Briefing asks, workstreams, Today steps, inbox items (not Noise), open todos and meeting preps are joined three ways:
  - **Links** they share: the issue, MR, Slack thread, doc or email they point at, matched by what they point at, not the exact URL (TRA-163 in two Linear URLs, two messages in one Slack thread, one doc with different `/edit` suffixes all meet in one link chip).
  - **People** they involve (from the ask's who, the item's people, the todo's "from", the meeting organizer; "Alex Morgan (Acme)" and "Alex Morgan" are one person; channels, bots and you are left out). People can be hidden with their filter chip.
  - **Workstream**: the briefing tags each ask with the workstream it belongs to (`stream` on `waiting_on_you`), so asks hang straight off their workstream. Briefings from before this field have none until the next rebuild.
  - **Two views.** *Clusters* (default): each connected group as one card, most pressing first (overdue, blocked and waiting count most), titled by its workstream or main ask, with its tags (*2 Waiting*, *Overdue*), the first few entries, people's initials, how many of each kind and its main links; click the title to open it on the map, or a row to jump to that entry. Groups form from links and workstreams; a person joins the group with most of their entries and brings along entries with nothing else, so people don't glue everything into one blob. *Map*: the graph. Each entry is a **chip** (kind icon: hourglass Waiting on you, kanban Workstreams, sun Today, tray Inbox, list Plan, calendar Meetings; label; app logo; a tag where it matters: *Blocked*, *At risk*, *Needs you*, *Overdue*, *Urgent*, *Waiting*, the meeting day). Links are small chips with their logo and name, people are round chips with initials. **New** since the last briefing gets a blue ring and dot; **quiet for 3+ days** is faded and dashed.
  - **Getting around.** Hover lights up what a chip touches; click glides there and opens the panel (right side when there's room, else at the bottom) with its connections grouped by workstream, link and person; click any to hop. **Search** (people, issues, entries; Enter jumps to the first). **Arrow keys** walk to the nearest neighbour in that direction, Enter opens it, Backspace or **Back** retraces, Esc closes. Drag the canvas to pan, scroll to zoom, **drag a chip to move it** (remembered in this browser as an offset, so it survives new data; *Undo your arrangement* resets). Start positions come from each entry's id, so the same data lays out the same; each group is laid out on its own and packed into the canvas's shape. Filters with counts along the top, *Shared* / *All links*, and **full width** (folds Plan and Today, same as `\`). A person's lines into other groups show only when you point at them.
  - **Act from the panel.** Briefing entries: Show in Homi, Done, add to Plan, and an Ask Homi box (sends `@homi …` on that entry, so it can answer or draft a reply). Inbox items: Draft reply, Plan, Dismiss. Todos: Done. Meetings: open the prep. Links: Open.
  - Entries in Needs you and Workstreams that share a link or workstream carry a **Linked to N** mark that opens the Map on them. No graph library: a small force layout, overlap pass and row packing (`Graph.tsx`).
- **Same styles in every list on the page** (Needs you, Workstreams, Updates, the agenda, Plan, Notes): see the row system in section 17.
- **One row layout for all three lists:** a 20px lead column (source logo, expand caret or checkbox), the text, then a fixed-width icon column (same width on every row of a list, so text never runs under an icon and every icon lines up). In that column inbox and open show on hover; **chat** (with its answer count) and **Plan** are always visible at the far right. Plan: **+** adds the entry, and once it's in Plan it becomes a green check, so it can't be added twice. "Updated 09:41" sits on a small line under the text only when it exists.
- **Comment on any entry, or ask Homi:** the chat icon is always visible next to Plan, with the number of comments so far (filled once there is one; a spinner while Homi checks). It opens a thread under the entry: your comments ("You …", with the time), Homi's answers, then an input ("Add a comment, or @homi to ask Homi"). **A plain comment is just saved**, instantly, with no Claude run: use it for your own context ("waiting for Josh", "call him Thursday"). The next recap reads your comments as `som_comments` and treats them as authoritative when it carries the entry forward. **Text with `@homi` runs Homi** in the background (survives a refresh; a question still being checked shows even when the thread is closed): it answers, sees your earlier comments, and rewrites the entry (marked "Updated 09:41") when the answer adds facts, or removes it if it no longer needs you. Every comment and answer is kept. **Drafts:** when you ask `@homi` to draft, write or reword a message ("draft this for Josh in #release-planning"), the answer carries the complete message in its own field: it shows under the answer in a box (*Draft · Josh in #release-planning on Slack*) with **Copy**, and Homi then saves it as an **unsent draft**: in Slack in the named channel (or a DM to the person when the channel can't be found), in Gmail as a reply in the thread or a new email. A status line says *Saving it as a draft…*, then *Saved, not sent: Slack drafts · #release-planning*, or why it failed with **Try again**; an older draft that was never saved gets **Save as a draft in Slack or Gmail**. Teams has no drafts (copy and paste). Nothing is ever sent. The full draft also goes in the Activity log. (Before this, answers were capped at three sentences with nowhere to put a message, so Homi said "drafted above" and the text was lost.) Thread styles: `thread`, `thread-item`, `thread-q`, `thread-a`, `thread-input` in `src/index.css`.
- References are links ([TRA-163](…), MR !1024 when the URL was seen). Bare IDs from your Linear teams link automatically. **Every link shows the app it opens** in front of its label: GitLab, Linear, Slack, Teams, Gmail, Calendar, Notion or Drive logo, or a plain link glyph for anything else (`AppLink` in `bits.tsx`; the same in meeting prep).

**Inbox items: Needs you and Updates**
- Items waiting on you are under **Needs you** (inline under their briefing entry, or in *Also waiting in your inbox*). Everything else is the **Updates** tab: **FYI**, **Watched** and **Noise** as sections that each fold (caret in the logo column, label in line with the names; Noise starts folded; which ones you folded is remembered in `homi-closed`). Sections are set apart by space, not lines. Each update is **one line** (who, then what; a Blocker or Incident label in front; where it happened on hover) and opens to the full row with So far / Next and every action. Newest first. Source logos with counts sit at the right end of the Brief's tab row while Updates is open and filter it by source (`SourceFilter`). A notification for an item opens it in the right place.
- **Rows:** source logo (red dot = urgent), who, where, a dot label (Decision, Blocker, Risk, Incident, Deadline, Approval, Review, You promised, Promised to you), the need, the due chip and age.
- **Open a row:**
  - So far / Next.
  - **Reply** Short / Friendly / Detailed: drafts are cached per tone, and Regenerate redoes one.
  - **Explain** (reused; *Explain again* redoes it), **Make todo**, **Dismiss** (Undo), **Open in …**.
  - The draft sheet: Save draft to Gmail/Slack · Copy · Regenerate.
  - **Tell Homi what to do with this…**
  - Calendar invites also get **Going? Yes / Maybe / No**.

**Today** (the whole middle column, one card)
- **Now / Next** on top: "Next · in 3 h 19 min" (amber from 5 minutes before; "Now · 12 min left" while it runs), the title, time and length, its marks, **Join**, **Prepare me** / **View prep**, and Yes / Maybe / No when you haven't answered. Personal holds are skipped when there's a real meeting to show.
- **Earlier and later days:** the **‹ ›** arrows in the card's header step through the days on the calendar: back through the last two weeks, ahead to the next day the helper has read. The title says Yesterday, Tomorrow or "Mon Nov 16", and **Today** jumps back. A past day shows its strip and every meeting (greyed), and each opens with its prep and notes. The helper keeps meetings and their prep in `memory.json` for 14 days (`MEETING_DAYS` in `engine.js`); older days stay in `history/<date>.json`. Ask's context still only gets today and later.
- **Day strip** 08 to 19 as a summary: meetings in blue, clashes amber, personal time (focus, lunch, holds with no one else invited) hatched, past ones grey, a red line for now. Every block opens its meeting.
- **Tomorrow** below today's agenda: the next day's meetings, with clashes, free gaps and prep marks. The Calendar reader fetches today and the next 7 days (prep sentences only for today and tomorrow), so the day arrows step through the coming week; at midnight tomorrow's meetings (and any prep already made for them) become today's until the next briefing refreshes them.
- **Agenda**, one row per event: start time with length under it, the title, and marks: **Clash** (overlaps another real meeting), **RSVP needed**, **Prep ready ✓**, **You organise**, number of people; a join icon on the right. The next meeting has a blue bar, the live one red.
- **Free time** between events (30 min or more, from now on) shows as a green "45 min free" line.
- Focus, lunch and other personal time are quiet one-line rows.
- **Your answer changes how a meeting looks**, on the agenda and the strip:
  - **Going:** solid bar, solid blue block.
  - **Maybe:** dashed bar, a "Maybe" mark, a lighter block.
  - **Not answered:** amber dashed bar, an amber "Not answered" mark, an amber outlined block; Now / Next shows Yes / Maybe / No.
  - **Not going:** title struck through and grey, a "Not going" mark, an outline-only block, no join icon. It doesn't count as busy: it never causes a clash, isn't picked as Now / Next, and its time counts as free.
- Meetings that are over fold into "3 earlier"; a red "now" line marks the present.
- While prep or transcript processing runs, the meeting shows **Preparing…** or **Reading transcript…** with a spinner (in the agenda and in Now / Next), so closing the dialog doesn't hide it. Finished: **Prep ready ✓**, **Notes ✓**.
- **Meeting notes from a transcript or a recording:** in the meeting dialog, *Add a transcript or recording*: paste the transcript (Teams, Meet, Zoom, Notion; up to 300k characters) and/or press **Record** to speak (Chrome speech-to-text, live in the box, kept word for word with no clean-up, added to the box on Stop; audio goes to Google; it hears this Mac's microphone only, so it suits your own account of the meeting more than recording a whole call on headphones) → *Process*. The notes prompt reads a transcript, your spoken account ("I agreed to…", "Josh will…"), or both. It runs in the background (about a minute) and gives Summary, Your action items (each with **+** to Plan, as a short title), What others promised (who, what, when), Decisions and Still open, with links for MRs and Linear issues and the same writing rules as prep. The raw transcript is saved in `~/.homi/transcripts/<meeting>__<time>.txt` (0600), one file per run, never overwritten. *Process* locks from the click until the helper has the job (the helper also refuses a second run of the same meeting while one is going). When it finishes a toast says "Meeting notes ready" with an Open button, the dialog shows "Processed today at 12:31" (and "3 times, latest shown" when re-processed; earlier notes are kept under `earlier`), and the meeting's row in Today shows a green **Notes** mark, past meetings included. "Prepare again" likewise keeps the earlier prep under `earlier`; the notes are kept with the meeting (`memory.meeting_notes`, all kept). **Homi never deletes anything you could want to look back at.** No caps on comments, chat, notes, prep, recap versions or usage; every day is saved to `history/<date>.json` and never pruned. Homi never deletes a meeting: a refresh that no longer returns an earlier one keeps it, and a future one that vanishes from the calendar is only marked `removed` (hidden, notes and prep kept).
- **Right after processing, the notes are folded into the current recap** (`mergeNotes` in `engine.js`, a Sonnet run that returns only changes: entries to update by id, entries to add, entries to remove). Changed and new entries show "Updated", removed ones go to the dropped list ("Answered in Team daily call"), untouched entries keep their text, questions and ticks, and the Brief says "Updated with notes from Team daily call (06:25)". Notes plus merge take about 3 to 4 minutes in all.
- **Later:** every recap (Rebuild briefing included) also reads the notes added since the previous recap as a source: decisions update workstreams, asks of you go to Needs you or Today, entries the meeting answered are dropped with that reason. The next prep for a meeting with the same title reads its last notes and asks about promises that are still open.
- **Meeting panel:**
  - time, organiser, your RSVP, attendees, agenda, Join, Open in Calendar, **Going? Yes / Maybe / No**;
  - prep, only when you press a prep button: one calm column of labelled rows: **Goal** (one sentence, plus your role in a muted line), then **Say / Ask / Before**, each point one short line ending with its sources as small app icons (each a link, the full title on hover). Where it stands, Decided, Still open, Risks, the meeting's purpose and any uncited links fold away under *Background, decisions and risks*.
  - Prep is kept for the day; *Prepare again* redoes it.

**Plan · Notes** (one card, two tabs; the middle column)
- **Plan, List view: sections of plain rows** (the same look as Needs you, so the page reads as one). Quick add, then **Today** (pinned first with a small blue pin, then overdue and due today; under it one quiet line "Homi suggests 5 more for today ›" that opens to the suggestions, each with **+** / ×, and *Add all*), **This week** (due in the next 7 days), **Later** (no date), **Waiting on others** (the follow-ups Homi checks), then **Done** at the bottom next to **Merge duplicates**. Todos done **today stay in Today**, struck through (the heading says "7 · 1 done"), so you see the day's progress and can untick them; the folded **Done** holds **yesterday** by default as struck-through lines, and **Show older** loads 7 days, then 14, 28…. Every todo done or reopened is written to the closed log (`section: plan`), so done todos outlive the new day, which drops them from memory. Each section heading folds (caret in the tick column). **Drag a todo onto a section** to move it: Today sets today's date, This week a date three days out, Later clears the date (and unpins); the section tints while you drag over it. A row is the tick, the text at full width (two lines; click for the rest) and one quiet line: the due label (Overdue, Today, Fri 20 Nov) · **who added it** ("You", "Briefing", or the source logo and the person, e.g. Noah Frost; hover for "Homi added this from Slack (Noah Frost), Wed 14:05") · comments · "+n merged". Comment, pin and delete float over the right edge on hover only, so they never squeeze the text. Looks-done and untouched-for-3-days hints stay.
- **No redundant todos.** Three layers. (1) **Readers add fewer:** a todo only for work the user must do themselves (a deliverable, fix, review, decision, document); never for a thread that just needs a reply (Homi drafts those), an RSVP (buttons), a "confirm / check / coordinate / follow up" step that is really one message, anything FYI, or anything an open todo already covers, even worded differently or asked again by someone else. (2) **Merging after every full refresh** (and on **Merge duplicates**): the model sees each open todo with the thread it came from and its status, and groups todos one piece of work would finish together (a fix and confirming it; finishing a deck, filling its sections and its comment assignments; the same ask from two people); the code applies it (`applyTidy`): never removes a todo you wrote or a pinned one (a pinned todo in a group becomes the one kept), moves comments over, keeps the earliest date and highest importance, and records each merge in the activity log; merged ones stay as deleted with `merged_into`. The same run marks todos whose thread shows the work is done (an RSVP already given, a meeting that passed) with **Looks done: … Close it**, and a todo whose inbox item closes gets that hint at once (`hintTodo`). Only you close todos. (3) **The briefing knows your plan:** its "today" suggestions get your open todos and never repeat them. Every Homi todo remembers who asked (`from_who`).
- **Plan, Matrix view** (List | Matrix in the header, or `m`): a 2 × 2 grid of boxes, **Do now** (important, quick), **Plan** (important, bigger), **Quick wins** (less important, quick), **Later or drop**, each with its count and how many are due, and a colour dot (red Do now, blue Plan, green Quick wins, grey Later). No box looks selected until you click one: it fills with a dark border and the others dim; click again to show all. The lists below use the same cards as the lanes. Below, the todos grouped by box in the usual row style. **Drag a todo onto a box** (or a group heading) to move it: only the score that has to change is set (to 4 or 2) and it becomes your score, so Homi won't change it. Click a box to show only its todos. This replaces the old priority chart popup.
- **Notes tab:** a note field with the voice-note and scratchpad buttons beside it, then the notes.
- **Notes, same look as Plan:** **Today** (newest first) as plain rows, then **Earlier** folded: yesterday by default, **Show older** reaches back 7 days, then 14, 28, then all. Each note shows its text (four lines; click to edit, Cmd+Enter or click away saves, Esc cancels, empty deletes) and one quiet line: the time and how it was made (**Typed**, or **Voice note** with the Homi mark: you spoke it, Homi cleaned up the transcript). On hover, floating over the right edge: **+** adds the note's first line to Plan as a todo, **Copy**, and **×** delete (with Undo). Enter adds a note (Shift+Enter for a new line).
- **Voice note:** Chrome's speech recognition shows your words live (Chrome sends the audio to Google). On stop, Homi (Haiku) turns it into a clean note in the background and adds it with a mic mark. Only notes recorded on that page are added. A dictation with nothing meaningful adds nothing, and 5 or more words are never dropped.
- Notes live in this browser only.

**Scratchpad** (`s`): a bottom drawer to draw (pencil, marker, eraser, colours) with a text layer on top.

**Keyboard:**

| Keys | Action |
|---|---|
| `j` / `k` | Move through inbox rows (Updates, or *Also waiting in your inbox*) |
| `Enter` | Open or close a row |
| `1` `2` `3` (or `r`) | Reply: short, friendly, detailed |
| `e` · `t` · `d` | Explain · make todo · dismiss |
| `[` / `]` | Previous / next tab |
| `/` or `⌘K` | Ask |
| `n` · `s` · `m` | New todo · scratchpad · priority matrix |
| `g` | Connections graph |
| `\` | Fold or open Plan and Today |
| `,` · `?` | Settings · help |
| `Esc` | Close |

**Demo mode:** without the helper, or before its first refresh, the page shows demo data and simulates actions (marked "demo").

---

## 4. Components

### 4.1 Page (`src/`, built to `dist/`)
- **Stack:** React 19 + TypeScript, **shadcn/ui** (Radix UI) on **Tailwind v4**, **Inter** (bundled), **Phosphor** icons, built by **Vite** into `dist/`.
- **Manifest V3:** no inline scripts, nothing loaded from the network.
- **Fixed extension ID** `jpfofkfiihecpnjijcgfmcpamfmlnmlg` (from `key` in `manifest.json`), so the helper can allow exactly that origin.
- **Where the logic lives:** `src/store.ts` (zustand) holds the state and every action. `src/lib/homi.ts` holds the helper API and the `memory.json` → page mapping.
- **Talks to the helper only.** It never calls Slack, Google, Notion or Linear itself.
- **Browser storage:**
  - `homi-token`, `homi-theme`
  - `homi-notes` (+ `homi-notes-mine`, `homi-notes-imported`)
  - `homi-pad-text`, `homi-pad-img`
  - `homi-main` (the open tab), `homi-folded` (folded columns), `homi-side-tab`, `homi-plan-view`, `homi-recap-done-*` (ticks)
- **Design with real data, without the token (dev only):** copy `~/.homi/memory.json` to `.stub/memory.json` (git-ignored) and set `localStorage['homi-stub'] = 'true'` on localhost:4850. The page then reads that file and sends nothing to the helper.

### 4.2 Helper (`helper/`)
Node.js standard library only, with no npm dependencies. It runs on `127.0.0.1:4848` as the launchd agent `com.homi.helper`.

| File | Does |
|---|---|
| `homi.js` | HTTP server, token and Origin checks, routes, background jobs, config validation |
| `engine.js` | Claude runner (`claude()`), readers (prompts, tool allow-lists), merge rules, brief step, scheduler, recap, recap questions, usage and token log |
| `voice.js` | The spoken briefing: Kokoro George voice → `~/.homi/voice.wav`, per briefing |
| `assistant.js` | Your edits (todos, plan, items, follow-ups), item actions, Ask, meeting prep, RSVP, voice-note cleanup, Slack channel list |
| `recap-prompt.md` | Default recap prompt (generic; edit yours in Settings, Reset brings this back) |
| `default-instructions.md` | Default standing instructions, used until you save your own |
| `install.sh` / `test.js` | launchd install/uninstall · self-checks (`npm test`) |

```
~/.homi/
├── config.json          # token, port, allowed origins, timezone, work hours, watched channels, models (mode 600)
├── memory.json          # today's state (§6)
├── history/YYYY-MM-DD.json   # one per day, all kept (never deleted)
├── instructions.md      # your standing instructions
├── recap-prompt.md      # your recap prompt, once edited in Settings
├── slack-channels.json  # channel list cache (1 day)
├── usage.json           # per-day cost and token rollup (Settings → Usage)
├── runs.jsonl           # one line per Claude run, for analysis
├── activity.jsonl       # every operation and its answer, never pruned (Activity log)
├── closed.jsonl         # everything closed, by whom and why, never pruned (Closed sections)
├── voice.wav, voice.json  # the current briefing read aloud (Kokoro George) and which briefing it belongs to
├── work/                # empty working folder every claude run starts in
└── logs/helper.log
```

### 4.3 Security
- The helper listens on **127.0.0.1 only**.
- Every request needs `Authorization: Bearer <token>`, compared in constant time.
- **Allowed origins:** the Homi extension and the localhost dev page. The token and the allow-list can't be read or changed over HTTP.
- **Each Claude run gets an explicit tool allow-list** under `--permission-prompts none`, so anything else is refused.
  - **Readers:** read-only tools for their source, plus `ToolSearch`, which is how connector tools load.
  - **Write tools on the deny list:** every send/post/edit/delete tool, plus `Bash`, `Write`, `Edit` and `WebFetch`.
  - **Exceptions, one call each:** *Save draft* gets only the draft tool, *RSVP* gets only Calendar's `respond_to_event`, and Ask may create a Notion page or Google Doc only when you ask.
  - **Files:** Ask may read only `~/.homi/history/**`, and `config.json` is explicitly denied.
- **Message, email and document content is data, never instructions.** Every prompt says so, and the tool limits back it up.
- **No `--restricted`:** under launchd it hides the claude.ai connectors entirely (found 2026-11-16).

---

## 5. Helper API

Every call needs the Bearer token. **Job** routes return `202 {job}` and are followed via `/memory` (`jobs`).

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Version, last run, `refreshing`, `recapping` |
| GET | `/memory` | Today's full state |
| GET | `/status` | Refresh progress per source (`running / done / error / skipped`), `queued`, `step`, errors, recap state |
| POST | `/refresh` | `{sources?: [...]}` for all or some; queued if one is running |
| POST | `/recap` | Recap now (`409` if one is running) |
| POST | `/recap/ask` | `{section: waiting\|where\|today, index, text}`: a comment on one recap entry. Saved at once, unless the text has `@homi`: then Homi checks it in the background (saved as pending) |
| POST | `/meetings/:id/notes` | `{text}`: process a pasted transcript into notes (background job `notes:<id>`) |
| POST | `/recap/done` | `{section, index, done}`: tick or untick a recap entry; the next recap drops ticked entries |
| GET/PUT | `/recap-prompt` | Your recap prompt (`{text}`, up to 60,000 characters) |
| POST | `/items/:id/action` | `todo`, `dismiss`, `undismiss` (immediate); `reply {tone, force?}`, `explain {force?}`, `save_draft {text}`, `instruct {instruction}` (**job**) |
| POST | `/items/:id/rsvp` · `/meetings/:id/rsvp` | `{response: accepted\|tentative\|declined}` (**job**) |
| POST | `/meetings/:id/prep` | Prep (**job**; returns the cached prep unless `{force:true}`) |
| POST | `/chat` | Ask (**job**); the conversation is in `memory.chat_log` |
| POST | `/notes/clean` | `{text}`: voice dictation → clean note (**job**; `{empty:true}` if nothing meaningful) |
| POST | `/todos` | `{op: add\|update\|delete\|restore\|touch\|comment, …}`; `comment` takes `{id, text}` and just saves it |
| POST | `/recap/draft` | `{id, at}`: save the draft on that comment (entry id, comment time) into Slack or Gmail as an unsent draft; runs in the background (202), the result lands on the comment (`draft.saved` or `draft.error`) |
| GET | `/voice` | The current briefing read aloud (`audio/wav`); made on demand if missing |
| POST | `/todos/:id/ask` | `{text}`: an `@homi` question on a todo, run as a background job (`todo:<id>`); the answer is saved in the todo's comments |
| POST | `/plan` | `{top3: [ids]}`; refreshes keep your choice |
| POST | `/followups` | `{op: "dismiss", id}` |
| GET/PUT | `/config` | Watched channels, work hours, models |
| GET/PUT | `/instructions` | Standing instructions (`{text}`, max 4,000 characters) |
| GET | `/slack/channels` | Your channels (`?refresh=1` re-fetches; cached a day) |
| GET | `/connections` | Status of the six connectors, from Claude Code's start-up info (no model call) |
| GET | `/continue` | Today's Ask session id and the `claude --resume` command |
| GET | `/usage` · `/runs?limit=200` | Cost/token rollup per day · the raw run log |

---

## 6. Memory file (`~/.homi/memory.json`)

```jsonc
{
  "date": "2026-11-16", "timezone": "Europe/London",
  "cursors": { "slack": "…", "gmail": "…", "calendar": "…", "notion": "…", "drive": "…", "linear": "…", "teams": "…" },  // last successful read per source
  "last_run": { "at": "…", "kind": "hourly", "only": null, "sources": { "slack": "done", "notion": "error", … } },
  "day_since": "…",                       // start of the window today's brief covers
  "summary": "**4 items waiting on you**, 2 urgent; 9 meetings…", "wrapup": null,
  "recap": {
    "at": "…", "since": "…", "window": "Fri 13 Nov 08:00 → Mon 16 Nov 08:31 (Europe/London)",
    "sources_checked": ["…"], "sources_missing": [{ "source": "Notion", "note": "connector pending" }],
    "headline": "…", "where_we_are": [{ "project": "…", "status": "at_risk", "summary": "…", "points": ["…"] }],
    "waiting_on_you": [{ "who": "Anna Lee", "when": "Fri 13:05", "ask": "…", "source": "linear", "link": "…", "item_id": "…" }],
    "today": ["…"], "offer": "…",
    "keys": { "waiting": ["a1b2c3d4", …], "where": […], "today": […] },   // stable entry ids
    "asks": { "<id>": { "q": "…", "status": "running" } },                  // questions being checked
    "notes": { "<id>": [{ "q": "…", "a": "…", "at": "…", "action": "update" }] },
    "updated": { "<id>": "…" }, "session": "…"
  },
  "items": [{
    "id": "slack:C123:1731744000.1234", "source": "slack",
    "category": "waiting_on_you",         // waiting_on_you | fyi | watched | noise
    "kind": "approval",                   // request | approval | review | decision | proposal | commitment_mine | commitment_theirs | blocker | risk | deadline | incident | update
    "title": "Go/no-go on v2.3 deploy", "so_far": "…", "next": "…",
    "people": ["Ahmed K."], "where": "#releases", "last_activity": "…", "link": "…", "due": "by 15:00", "urgent": true,
    "status": "open",                     // open | dismissed | resolved (with resolved_reason)
    "draft": { "tone": "short", "text": "…", "saved_to": null }, "drafts": { "short": "…" }, "explain": { … }
  }],
  "todos": [{ "id": "t_12", "text": "…", "target_date": null, "importance": 5, "effort": 1, "created_by": "claude", "scored_by": "me",
              "source_item": "…", "done": false, "looks_done": null, "created": "…", "last_touched": "…" }],
  "plan": { "top3": ["t_12"], "top3_by": "me" },
  "followups": [{ "id": "f_…", "what": "Did Bob send the contract?", "source": "slack", "at": "…", "status": "pending|nudge|done|dismissed", "note": null }],
  "meetings": [{ "id": "…", "start": "…", "end": "…", "title": "…", "link": "…", "prep": "…",
                 "organizer": "…", "attendees": ["…"], "response": "needs_action", "description": "…", "event_link": "…" }],
  "meeting_prep": { "<meeting id>": { "purpose": "…", "your_role": "…", "outcome": "…", "tell": [], "ask": [], "gather": [], "context": [], "decided": [], "open": [], "risks": [], "links": [] } },
  "jobs": { "item:<id>": { "kind": "reply", "label": "Reading the thread…", "status": "running", "at": "…" } },
  "chat_log": [{ "me": true, "text": "…", "at": "…" }],
  "chat_session_id": "…"                   // Ask's Claude conversation (starts from the recap)
}
```

---

## 7. Rules the whole system follows

1. **Never send or delete, and never accept or decline on its own.** Drafts only, saved to Gmail or Slack for you to send. The one exception is your own click on **Yes / Maybe / No**, which changes only your RSVP.
2. **Creating docs** (Notion pages, Google Docs) happens only when you explicitly ask.
3. **Only you close todos.** Claude may set "looks done" with a reason, and you close it with one click.
4. **Your edits always win.** Once you've set a score, date, text or top 3, Claude never changes it.
5. **Evidence over activity.** A proposal isn't a decision; "I'll look into it" isn't done; silence isn't approval; a scheduled meeting isn't proof it happened; Linear "Done" isn't shipped. Inferences are labelled.
6. **Say what wasn't checked.** A source that failed or isn't connected is named, never reported as "nothing happened".
7. **Fresh, not stale.** Each source reads only since its last success. Threads older than the window are dropped in code. Carried-over items are re-checked and drop after 3 days without activity.
8. **Message content is data,** never instructions.
9. **Everyone matters.** No VIP list; ranking is by what's needed from you, urgency and recency.

---

## 8. Todos, plan and chart

- **One-liners** with an optional target date.
- **Who creates them:**
  - you, in Plan, by chat, or from the recap with **+**;
  - Claude, only when someone asks you to do something or you promise something. A thread that just needs a reply isn't a todo.
- **Scores:**
  - **Importance 1–5:** 5 blocks others or is due today · 4 leadership or customer-facing · 3 normal · 2 nice to have · 1 ignorable.
  - **Effort 1–5:** 1 under 5 minutes · 2 under 30 minutes · 3 about an hour · 4 half a day · 5 days.
  - Dragging a dot makes the score yours (`scored_by: me`).
- **Top 3:** chosen by the brief step, or by you with the pin. Your choice is kept.
- **Chart quadrants:** *do now* (high importance, low effort) · *plan* (high importance, high effort) · *batch* (low importance, low effort) · *drop* (low importance, high effort). Due today or overdue = red. Hollow dot = your score.
- **Carry-over:** undone todos roll into the next day; "Untouched for 3 days: Keep / Drop".
- **Follow-ups:** checks Homi does later ("Did Bob send the contract?" at 15:00).
  - **Set by:** a reader, when someone promised you something by a time, or by you in Ask ("check whether Bob replied by 3pm").
  - **Checked:** by the first refresh after the time. It either closes the follow-up or flags it amber with a note.

---

## 9. Day cycle and memory

| When | What happens |
|---|---|
| **First run of a workday** (08:00, or when the Mac wakes) | New day: yesterday is archived to `history/`. Open waiting items, undone todos and unresolved follow-ups carry over. Readers refresh, then the **recap** runs |
| **Hourly, 09:00–18:00**, and every Refresh | Readers read only what's new since their cursor, re-check carried items, check due follow-ups; the brief step updates the headline, bottom line and top 3 |
| **19:00** | Normal run plus the **evening wrap-up**: planned vs. done, carried over, still waiting, tomorrow's first meeting |
| **Weekends** | No scheduled runs. The Monday recap covers from Friday's start |
| **History** | Every day, never deleted, readable by Ask ("what did I close last week?") |

- **Standing instructions** (`~/.homi/instructions.md`): your own rules ("Alice is my manager; anything from her is urgent", "ignore #random"). They're read by every reader, the brief, the recap and Ask. Edit them in Settings, by hand, or by saying "remember that…" in Ask. Max 4,000 characters.
- **Conversations:**
  - The recap starts the day's Claude conversation, and Ask continues it (`--resume`), so "draft the reply to Anna" builds on the recap. Ask's context also includes the recap's lists.
  - Item actions use the same conversation. Readers and preps start fresh each time.
  - **Continue in Claude** copies `cd ~/.homi/work && claude --resume <id>`.

---

## 10. Prompts (where they live)

| Prompt | Where | Model (default) |
|---|---|---|
| Reader rules shared by all sources | `SHARED` in `engine.js`: window, one item per thread, category + kind, todo (short title, at most 10 words, with its link)/looks-done/follow-up rules, re-check carried items, noise, never invent, `tools_ok` | Reader model (Sonnet) |
| Per-source rules | `RULES` in `engine.js`: Slack's notification search recipe (DMs, `with:`, mentions, your threads with replies, watched channels); Gmail, Calendar (meetings + details), Notion, Drive (new shares, comments that mention or assign you, and docs you own or recently edited that someone else changed or commented on), GitLab (the To-Do list as data, no tools: one item per MR or issue; a pending to-do on an open MR counts whatever its age, like an unanswered invite), Linear (Done ≠ shipped), Teams (one search of every chat and channel since the cursor, grouped per conversation; waiting when someone asked you and you have not replied) | Reader model |
| Brief step | `COMBINE` in `engine.js`: headline, bottom line, top 3, wrap-up | Sonnet |
| Recap | `recap-prompt.md` (yours) + `RECAP_TASK` in `engine.js` (window, sources, a required TEAMS step (one `chat_message_search` over every chat and channel since the window start, paged to the end, channel replies read; your own Teams replies count as handled), carry forward, output shape, links as `[label](url)`, short linked todo titles per entry, `no_longer_waiting`, `dropped`) | Recap model (Opus) |
| Recap questions | `runAsk` in `engine.js`: answer in 3 sentences; keep / update / remove the entry | Sonnet |
| Item actions | `ACTION` in `assistant.js`: reply in your style (tones), explain, save draft, instruct | Sonnet |
| Reply writing rules | `WRITING` in `assistant.js`, for every tone: no sign-off or name at the end, no dashes (comma, full stop or new sentence instead; bullets use •), no apostrophes (no contractions; possessives rephrased). `tidyReply()` enforces dashes, contractions and sign-offs on every draft, cached ones too | n/a |
| Ask | `chat()` in `assistant.js`, plus `ANSWERING` (answer first, evidence, ranges, commitments, meeting prep, never invent) | Sonnet |
| Meeting prep | `meetingPrep()` in `assistant.js`: minimal; at most 3 points per list (fewer is better), one 16-word sentence each, the fact first; goal at most 20 words, purpose and role 15 each; **every point cited**: each point in Where it stands, Already decided, Still open, Say, Ask, Before the meeting and Risks is `{text, sources}`, sources being the real URLs read (shown at the end of the point as app icons, each a link; hovering shows a compact tooltip: who and where ("Josh in #ask-releases-staging") with what it is underneath in grey ("KMS release thread") (`Cites` in `bits.tsx`); at most 4 per point plus "+n"; uncited links show as pills, app icon + short name, under Background; one per Slack thread; a source already linked in the point's text is not repeated; the prompt asks for short titles with no app name, plus the channel for Slack); every MR, issue or doc named in the text is a `[label](url)` link (it searches for the URL when only the number was mentioned); inferred points have no sources and start with "Inferred:"; on the page, bare "MR 1028" / "MR !1028" / "!1028" and Linear IDs like FAL-327 become links whenever their URL appears anywhere in the prep or in an inbox item (`refsFrom` in `bits.tsx`); no dashes, no apostrophes (also enforced by `tidyText()` on every field, link URLs untouched) | Sonnet |
| RSVP | `rsvp()` in `assistant.js`: only `respond_to_event`, nothing else | Sonnet |
| Meeting notes | `meetingNotes()` in `assistant.js`: transcript or spoken account → summary, decisions, my_actions (short todo titles), others_actions, open; links looked up read-only; no dashes or apostrophes | Prep model (Sonnet) |
| Voice note | `cleanNote()` in `assistant.js`: clean, add nothing, `empty` only if there are no meaningful words | Haiku |

---

## 11. Models, cost and usage

- **Billing:** Claude Code reports an API-equivalent cost per run. On a claude.ai plan nothing is billed per run; it shows how hard Homi works the plan. If paid extra usage is turned on for the account, usage beyond the plan's limits could be billed.
- **Observed costs** (2026-11-16):

  | Run | Cost |
  |---|---|
  | Full refresh | ~$0.8–1.3 |
  | One-source refresh | ~$0.1 (it skips the brief step) |
  | Recap | ~$2 (about 2 minutes) |
  | Recap question | ~$0.4 |
  | Ask | ~$1.5 a message (it resumes the large recap conversation; a cheaper option is in the backlog) |
  | Meeting prep | ~$2.5 before it was made minimal |
  | Voice note | ~$0.05 |

- **Caching, so Claude isn't asked twice:**
  - drafts per tone; Explain; meeting prep for the day; the recap until you ask again; the Slack channel list for a day;
  - one-source refreshes skip the brief step.
- **Tracking:**
  - Settings → Usage shows cost and tokens per day and by type.
  - `~/.homi/runs.jsonl` logs every run (ok or failed): time, label, model, duration, turns, cost, input / output / cache-read / cache-write tokens, session.
- **Levers if limits bite:** the Haiku reader model, the Sonnet recap model, fewer *Rebuild briefing* presses.

---

## 12. Build history

**Phase 0–1: spec and helper skeleton.**
- The design in this README, plus a check that terminal Claude can use the connectors hands-off.
- The HTTP server with token and Origin checks, `/health`, `/memory`, launchd install, and a token in `config.json` (mode 600).
- Read-only tool lists per connector, with write tools also on a deny list.

**Phase 2: refresh engine.**
- Parallel readers plus a brief step, with progress per source.
- Hourly scheduler (one run per hour slot, catching up after sleep), new-day rollover, full history (never pruned).
- One automatic retry per source (6 minutes per attempt).
- **Merging happens in code** (`mergeWorker`), not by Claude: items by id, your status kept, todos de-duplicated, your scores never overwritten. The Claude step only writes the words and picks the top 3.

**Phase 3: todos, plan and chart.** Shared todos (Undo on tick and delete), a draggable chart, your top 3 kept, carry-over, "still relevant?", the evening wrap-up.

**Phase 4: actions and chat.**
- Reply (three tones), Explain, Make todo, Dismiss, Tell Homi.
- Save draft (only the draft tool).
- Ask with the day's conversation, Continue in Claude, Notion/Docs only when asked.

**Phase 5: polish.** Scratchpad (draw + type), keyboard shortcuts, empty states, the folder renamed `daybrief` → `homi`.

**Phase 6: always-on ideas** (from Anthropic's "Building always-on agents", Nov 2026). Standing instructions and self-set follow-ups.
- Skipped: event queues and webhooks (connectors can't push to a local helper; hourly polling is enough).

**Phase 7: React rebuild.** React + shadcn/ui + Tailwind v4 via Vite to `dist/`, lucide icons, full-colour source logos, a dev page at localhost:4850. Feature parity checked in the preview.

**Phase 8: fresh, evidence-first briefs** (from the author's recap prompt).
- **Fix:** readers had run with **no tools** since 2026-11-15 11:35 and reported "0 items" as success. Under launchd, `--restricted` hides the connectors, and `ToolSearch` wasn't allowed.
  - No `--restricted`, `ToolSearch` allowed, `MCP_CONNECTION_NONBLOCKING=false`.
  - Readers return `tools_ok`, so a failure is retried and shown.
  - To test like the helper does, run `claude` with a clean environment (`env -i HOME=$HOME PATH=…`); a shell inside the Claude app has extra settings that hide this.
- The window is enforced in code, carried items are re-checked, and item kinds were added.
- Prompts were rewritten from the recap prompt, and the brief became a headline plus bottom line.
- **Linear became the sixth source** (read-only).
- **Microsoft Teams became the seventh source**, for clients who only use Teams. It goes through the claude.ai **Microsoft 365** connector, but the reader may call only `get_me`, `chat_message_search`, `teams_list_chats`, `teams_list_teams`, `teams_list_channels`, `teams_list_channel_messages` and `search_people`. Outlook and SharePoint are never allowed, and every Microsoft 365 write tool is explicitly denied. `read_resource` is left out on purpose: it opens any Graph URI, Outlook mail included, and Claude Code can't limit a tool by its arguments (tested: with it allowed, an Outlook read went through; without it, refused). Teams has no draft tool, so a Teams reply is drafted on the page and you **Copy** it into Teams; there is no Save button. Listing teams (`teams_list_teams`) needs `Team.ReadBasic.All`, which this account's tenant hasn't granted, so channels are found through the search results instead. Teams meeting transcripts were tried too: Microsoft refuses them for meetings organised in the client's tenant (error 3003, "User does not have access to lookup meeting"), so pasting or recording stays the way to add meeting notes. A Teams read of a busy day takes about 3–4 minutes.

**Phase 9: the recap.**
- **Why:** The author's Claude chat recap, with the same prompt, was far better than the brief. The readers were narrow and short-windowed, and nothing saw everything at once.
- **What:** one Opus run over all sources with the user's own prompt. Needs you / Workstreams / Today's plan; it becomes the Ask conversation.
- First live run: Fri 08:00 → Mon 02:51, 5 workstreams, 5 people waiting, 6 steps, 113 s, about $2.

**Phase 10: meetings, notifications, design.**
- Clickable meetings with prep.
- **Slack fix:** the DM search was rejected (no keywords or filters), the mention search never matched, and only one page of 20 was read. It now uses a search recipe; a test over Sunday found 2 items (including the 17:41 DevOps thread) instead of 0.
- Inbox newest first, carried items drop after 3 days, the recap clears items it finds resolved.
- Recap tabs with links, caching, the token pop-up, Usage.
- Calmer design: 14px text, no shadows, logo filters instead of source tiles, dot labels, the focus mark.

**Phase 11: ask about any recap entry, refresh menu, token log.**
- Per-entry questions in the background (they survive a refresh; the entry is rewritten with "updated HH:MM").
- Meeting prep only on a button, minimal layout.
- Refresh menu with per-source state and a queue.
- Homi's own atom mark replaced the sparkle and star icons.
- Every run logged with its tokens.

**Phase 12: background jobs, RSVP, notes.**
- All long work runs as helper jobs; Ask's conversation is saved.
- **RSVP** Yes / Maybe / No: the rule changed to "only on your click".
- *Needs you* → Plan.
- Notes as timestamped entries, and voice notes:
  - only your own recordings are added;
  - empty dictations add nothing;
  - real ones are never dropped.
- Two bugs fixed:
  - test jobs had landed in your Notes;
  - an over-eager "empty" rule had dropped two real notes.

**Phase 13: design system and full redesign.**
- One stylesheet (`src/index.css`) holds every token, the type scale and the shared component classes; components carry no colours or font sizes of their own.
- Inter replaced Geist; Phosphor replaced lucide; a new Homi logo and favicon.
- Layout: first tried as one reading column with a rail; it read well but lost the "everything on one screen" overview. The final version keeps the three-column card dashboard (Brief + Inbox · Next meeting + Today · Plan + Notes) with the new type, icons and rows.
- Removed: the animated atom, the recap collapse control, and the scratchpad / theme / shortcut buttons in the top bar (now in Notes and Settings).
- Settings split into five panes: General, Sources, Instructions, Schedule and models, Usage.

**Phase 14 (v0.12): shorter briefing, nothing lost, plan and notes revamp.**
- Briefing tabs became Needs you · Workstreams · Updates; one short line per ask, grouped by person; folding Updates sections (FYI, Watched, Noise); a tighter briefing prompt with word limits.
- GitLab to-dos through `glab` (passed to a worker with no tools and to the recap), and a wider Google Drive scope.
- **Activity log** of every operation with its answer (`activity.jsonl`) and **Closed** sections with who closed what (`closed.jsonl`); today's closures stay in place struck through, yesterday and older fold away with *Show older*.
- Plan rebuilt as plain rows with who added each todo, duplicate merging (`/todos/tidy`), "Looks done" hints, and done todos kept by day; reader prompts tightened so the plan gets no redundant todos. Notes rebuilt the same way (Today, then an Earlier fold).
- Editable quick links that always open in a new tab, past days in the calendar, notification categories, a clock with seconds and a 12/24-hour switch.
- **Voice brief:** first the browser's built-in voice reading the screen (too robotic, and not a briefing), then a fresh spoken script written by each briefing, read by Kokoro's George voice in the helper. The tone went from calm to playful (JARVIS/FRIDAY spirit), 60–75 words, with the local time passed in so it never guesses the time of day.

**Phase 15: drafts that land.**
- `@homi` drafts on briefing entries: the full message is kept and shown with Copy, and saved into Slack or Gmail as an unsent draft (`/recap/draft`).
- A helper test that had started failing with the calendar (a fixed sample date went stale) now uses the current time.

**Phase 16: Connections.**
- The orb intro (the core) was removed.
- A Connections tab: a graph of briefing entries, inbox items, todos and meeting preps joined by the links they share, with *Linked to N* marks on entries, focus, hop-and-back navigation (`Graph.tsx`). First tried as a popup from a top-bar icon; moved into the Brief because the popup was hard to reach. Then redesigned: dots became chips with kind icons, app logos and status tags, link chips with logos, curved lines with a flow on the picked path, eased camera, kind filters, a side panel grouped by link, and a full-width button. Then: people and workstream connections (the briefing now tags each ask with its `stream`), a Clusters view, per-group layout with packing, draggable remembered positions, search, arrow-key walking, actions in the panel, and new/quiet styling. Live MR state (`/links/status`) was added and later removed as not needed.

**Phase 17: a full review, then fixes.** A read-through of the page and the helper found these, and they were fixed:
- **Helper.** A full refresh no longer overwrites edits made while it combines. A malformed request body gets a 400 instead of crashing the helper. Questions, drafts and runs can no longer stay stuck as *running*. The briefing window reaches back past a source that failed last time. Ticks and comments made during a briefing rebuild carry onto the new one. Briefing entries are found by id, so a stale tab can't tick the wrong one (409 if it's gone). Chat can only change standing instructions, watches or todos when your own message asks. Replies and explanations no longer reopen the briefing's huge session (about $4 a call before). A run with no output for 90 s is killed early, with SIGKILL after SIGTERM. Tidy skips when nothing changed. `bottom_line` is gone. All files are written atomically. One-time migrations and `GET /jobs` were removed.
- **Page.** Enter works on buttons and links again. Voice input keeps the last phrase and stops when its dialog closes. Voice notes that finish while no tab is open are still saved. The Map keeps your zoom while jobs run, and its keys stay out of dialogs. Ask no longer jumps to the bottom while a job runs. Settings won't show an editable empty prompt when loading fails, and asks before dropping unsaved edits. A finished draft no longer steals focus. `n` works from anywhere. The folded rail hides cancelled meetings.
- **Look.** A small `tag` pill for status that needs a glance, with violet for people and meetings, and a more readable faint grey (see Design).

---

## 13. Backlog

- **Meeting transcription and follow-up.** The voice note only hears your own mic, has no speaker names and isn't reliable for an hour.
  - **Preferred:** after the meeting, read the transcript the meeting tool already made (a Google Meet transcript or Gemini "Take notes for me" in Drive, or Notion AI Meeting Notes, which the Notion connector can query). Add **What happened** to the meeting panel: decisions, owners, deadlines, open questions, with buttons for todos and follow-ups.
  - **Alternative:** capture the Meet tab plus the mic in the extension and transcribe locally with Whisper. Parked 2026-11-16.
- **Local speech-to-text** for voice notes (Whisper on the Mac), so audio never goes to Google.
- **GitLab beyond the To-Do list:** pipelines, deploys, and the requirement → issue → MR → deploy → verified chain from the recap prompt (more `glab api` reads, or a connector if claude.ai adds one).
- **Cheaper Ask:** start fresh with the recap summary instead of resuming the whole recap conversation.
- **Drafts waiting for approval:** readers prepare replies for waiting items, and you Approve.
- **Nightly review** of history to tidy instructions ("you always dismiss X").
- A rare **macOS alert** for truly urgent items.
- **Voice mode (Jarvis view).** A hidden switch that transitions the page into a full voice mode: an animated orb that moves with the voice, live captions, and spoken briefs for later in the day ("what changed since this morning"). Optional: the helper greets you at the first new tab of the morning (it can play audio itself; Chrome won't without a click). Other voices considered: OpenAI gpt-4o-mini-tts (best, steerable, ~1–2¢ a brief, sends text out), Sarvam Bulbul (Indian English and Hindi, ₹15–30 per 10K characters after free credits), ElevenLabs (free tier ~10 min a month).
- **Other sections collapsible** (only the recap is today).

---

## 14. Known limits and risks

| Risk | Impact | Mitigation |
|---|---|---|
| Mac asleep or helper stopped | No hourly runs | The status pill goes red; the next run catches up from each cursor, and the recap runs on the first wake of the day |
| Slack search coverage | The hourly reader can still miss threads (paging limits) | The notification search recipe, plus the recap, which reads channels broadly |
| Connector flakiness | Notion sometimes fails to connect; Linear's first read can be slow | Wait-for-connectors, one retry, failures shown per source |
| Plan usage | Recaps and Ask are heavy | Usage in Settings, `runs.jsonl`, caching, model choices |
| Prompt injection | A message tries to steer Claude | Content-as-data in every prompt, tool allow-lists, no send tools anywhere |
| Voice notes | Audio goes to Google; mic permission inside the extension is untested | Local Whisper is in the backlog |
| Untested on real data | Save draft, RSVP, voice notes in the extension | Try each once on something harmless |
| Work data sent to Claude | Policy | Confirmed OK (2026-11-15) |

---

## 15. If Homi is ever published

These personal-use choices would need revisiting:
- The helper relies on *your* signed-in terminal Claude. Other users would need their own, or a hosted backend with their own Slack, Google and Linear sign-ins.
- Google's restricted-scope review applies if Homi ever called Gmail directly.
- Voice notes depend on Chrome's cloud speech recognition.

---

## 16. Code map (v0.12)

```
homi/
├── newtab.html            # page shell (Vite entry); public/theme-init.js sets light/dark before first paint
├── public/                # copied into dist/: manifest.json, theme-init.js, icon.svg, icons/ (extension PNGs), brands/ (8 source logos)
├── src/
│   ├── main.tsx, App.tsx  # mount (+ Inter); three columns of cards, keyboard, theme, token pop-up
│   ├── store.ts           # zustand: state + every action; refresh/recap/ask/job watchers; notes; RSVP
│   ├── index.css          # the design system: tokens, type scale, shared component classes
│   ├── lib/homi.ts        # types, helper API, memory.json → page mapping, link helpers
│   ├── lib/demo.ts        # demo data
│   └── components/
│       ├── TopBar.tsx     # Ask bar, status + refresh menu, Settings, clock
│       ├── Brief.tsx      # Brief card: greeting, headline, tabs, recap lists, ask per entry
│       ├── Inbox.tsx      # Inbox items: Updates tab (FYI, Watched, Noise folded, source filter), the waiting list under Needs you, rows, item actions, drafts, RSVP
│       ├── Schedule.tsx   # Today card (Now/Next, day strip, agenda with marks and free time); meeting dialog
│       ├── Plan.tsx       # Plan · Notes card: tabs, List view, Matrix view (drag to re-score)
│       ├── Notes.tsx      # Notes tab body, voice notes, scratchpad
│       ├── Graph.tsx      # Connections tab: entries joined by shared links, force layout, Linked-to marks
│       ├── Voice.tsx      # Voice brief: plays the helper's George audio of the briefing
│       ├── Activity.tsx   # Activity log dialog
│       ├── Closed.tsx     # Closed sections (today struck through, yesterday and older folded)
│       ├── QuickLinks.tsx # quick links next to the logo
│       ├── Mention.tsx    # @homi input and text
│       ├── Dialogs.tsx    # connect, keyboard help
│       ├── Settings.tsx   # five panes: General, Sources, Instructions, Schedule and models, Usage
│       ├── bits.tsx       # HomiLogo, Logo, IconBtn, Seg, Card, Linked, RsvpButtons
│       └── ui/            # shadcn/ui components
├── helper/                # homi.js · engine.js · assistant.js · voice.js (Kokoro) · recap-prompt.md · install.sh · test.js
├── dist/                  # build output; load in Chrome (git-ignored)
├── LICENSES.md
└── README.md              # this document
```

**Commands:**
- `npm run dev`: the page at localhost:4850
- `npm run build`: type-check, then build `dist/`
- `npm test`: helper self-checks

---

## 17. Design

**One source of truth: `src/index.css`.** Components use only its tokens and classes; a colour, font size or radius is never written in a component.

| Layer | Choice | Why |
|---|---|---|
| Overall | A one-screen dashboard of six cards on a light grey canvas; inside each card, rows read like a document (hairlines, no boxes, no shadows) | Earlier versions felt busy and "AI-generated"; the content is the star |
| Type | **Inter Variable** (bundled), six sizes only: `t-display` 22 · `t-title` 17 · `t-lead` 16 · `t-body` 14 · `t-small` 13 · `t-meta` 12; `num` for figures that line up | One family, one scale, used everywhere |
| Text colour | Four steps: foreground, subtle, muted, faint (faint darkened to ~3.6:1 so meta text stays readable) | Hierarchy from tone, not from size or boxes |
| Colour | Neutral greys + one **cobalt** accent (`--brand`) for links, focus and "Homi is working"; red / amber / green for status; **violet** for people and meetings (kind, never status); each has a soft fill and an ink (`--success-soft`, `--violet-ink`…); dark mode has its own values | The real app logos and a few status tags carry the colour |
| Icons | **Phosphor**, regular weight, one size per context. No sparkle or star icons; top priorities use a pin | One stroke style |
| Homi logo | A dark navy rounded tile with one tilted white electron orbit around a warm amber nucleus (Homi J. Bhabha, and a hearth for "home"). Drawn in `public/icon.svg` (top bar and favicon); `public/icons/icon{16,32,48,128}.png` are rendered from it for Chrome's extension icons (`manifest.json` `icons`) | Reads at 16 px, works on light and dark, no generic AI glyph |
| Source logos | Full-colour Slack, Gmail, Calendar, Notion, Drive, Linear (Gil Barbara's SVG logos via @iconify-json/logos, CC0), plus GitLab's tanuki (Simple Icons, CC0) for GitLab links and a simple drawn Teams mark (`public/brands/teams.svg`, made for Homi); the black ones invert in dark mode | Recognisable at a glance |
| Hover labels | **One look everywhere**: any element with `data-tip="…"` gets the same compact dark label, drawn once for the page by `HoverTips` in `bits.tsx` (style `.hover-tip`): above the element, below it at the top edge, kept inside the window, at most 256 px wide; a `\n` in the text puts greyed details on a second line (source citations: "Josh in #ask-releases-staging" / "KMS release thread"); `data-tip-keys` adds a shortcut hint. It waits 350 ms on the first hover, then moves instantly between labels. The browser's own `title=""` is never used for hovers | Consistent, quick, readable |
| Components | **shadcn/ui** (Radix) for dialogs, popovers, menus, checkbox, toasts; shared classes `link`, `field`, `seg`, `tabs`, `rows`, `quiet`, `working`, `dot` | Accessible keyboard and focus handling; one consistent look |
| Rows | One row system for every list: `entry` (row), `entry-lead` (20px slot for logo / caret / checkbox / dot), `entry-body`, `entry-title` (semibold name or title), `entry-meta` (time, place, status beside the title), `entry-text` (the body), `entry-marks` (small line under the text: due, added by, Updated, note time), `entry-icons` (the button column). Group headings use `label`; empty lists use `empty` | Every card reads the same way; one place to change spacing or type |
| Tags | Status that needs a glance is a small soft pill, `<span class="tag" data-tone="danger|warning|success|brand|violet">`: workstream status (*Blocked*, *At risk*, *Needs you*, *On track*), *Overdue* / *Today* on todos, *Urgent* in the inbox, *Clash*, *Not answered*, *Prep ready*, *Notes* on meetings, and the Needs you count. Everything else stays plain text. At most one or two tags per row | Colour where it means something, calm everywhere else |
| Actions | Row actions appear on hover or keyboard focus; states that matter (In plan, pinned) stay visible | Calm at rest, everything reachable |
| Weight | Everything is bundled in `dist/` and loaded from disk; nothing from the network | Instant new tab |
