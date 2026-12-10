# Homi

**A chief of staff on every new tab.** Homi reads your Slack, Microsoft Teams, Gmail, Google Calendar, Notion, Google Drive, Linear and GitLab, and turns them into one calm page: who is waiting on you, how each piece of work is going, what to do today, and what your next meeting is about.

It runs on your own Mac, through your own [Claude Code](https://docs.claude.com/en/docs/claude-code) login. Homi reads and prepares; **you** decide, send and close.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/homi-dark.png">
  <img alt="Homi's new tab: the morning headline, who is waiting on you, and today's meetings and todos" src="docs/screenshots/homi-light.png">
</picture>

<sub>Screenshots show the built-in demo data; every name and message in them is made up.</sub>

> Named after Homi J. Bhabha, who turned a lot of scattered energy into focused institutions. Homi tries to do the same for your workday.

## What you get

- **Briefing.** A short headline every morning, then:
  - **Waiting on you:** people waiting for your reply, review or decision, plus things you promised. Grouped by person, most pressing first.
  - **Your work:** each workstream with its status (blocked, at risk, on track).
  - **For your information:** updates worth knowing, from channels and threads you follow.
- **Open any ask** to see what happened so far, what to do next, and where it came from (the Slack channel, email subject or doc). From there you can open it in its app, have Homi draft a reply, explain it, or turn it into a todo.
- **Your day.** Meetings on a timeline, one-click meeting prep and RSVP, and your todos fitted into the free gaps.
- **Plan and notes.** Todos with top priorities, an importance × effort matrix and follow-ups, plus notes you can type or dictate.
- **Related.** Asks, workstreams, inbox items and todos grouped by the people, tickets and threads they share.
- **Ask.** A chat with Claude that knows everything above (`⌘K`).
- **Spoken briefing** with captions, generated on your Mac with an open-source voice model.

<img alt="An ask opened in Homi: the next step, what happened so far, and reply, explain, todo and dismiss actions" src="docs/screenshots/homi-detail.png">

Without a helper connected, the page shows demo data, so you can look around first.

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/architecture-dark.svg">
  <img alt="How Homi works: the new tab talks to the Homi helper on your Mac, which runs Claude Code with read-only tools against your claude.ai connectors, and reads GitLab with glab." src="docs/diagrams/architecture-light.svg">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/day-dark.svg">
  <img alt="A day with Homi: eight readers every hour merged into memory, and one briefing run each morning that sees every source, the previous briefing and what you closed." src="docs/diagrams/day-light.svg">
</picture>

- The **extension** is a static React page. It talks only to the helper on `127.0.0.1`.
- The **helper** starts at login (a launchd agent) and refreshes every hour during your work hours. It runs Claude Code in non-interactive mode with an allow-list of **read-only** tools, then saves what it found in `~/.homi`.
- Writing actions (saving a reply as a draft, RSVPing) only happen when you click them, and replies are saved as **drafts**, never sent.

## Requirements

- **macOS** (the helper uses launchd)
- **Google Chrome** (or another Chromium browser that can load unpacked extensions)
- **Node.js 20.19 or newer**
- **Claude Code**, signed in with a claude.ai account. Homi uses your plan; there is no separate API key.
- The tools you want Homi to read, connected at **claude.ai → Settings → Connectors**
- Optional: **[glab](https://gitlab.com/gitlab-org/cli)**, signed in with `glab auth login`, for GitLab

## Install

```bash
git clone https://github.com/somnathX/homi.git
```
```bash
cd homi && ./install.sh
```

The installer checks the requirements, builds the extension into `dist/`, starts the helper and copies its token to your clipboard. Then:

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `dist` folder.
2. Open a new tab and paste the token when Homi asks for it.
3. Open **Settings** (`,`): set your name, role and time zone under **Profile**, your work hours, and which Slack channels to watch. Under **Instructions**, adjust the default instructions and briefing prompt to fit how you work; **Reset to default** brings them back.

The first briefing takes a few minutes. Press **Rebuild briefing** to run it right away.

### Update

```bash
git pull && ./install.sh
```
Then press ↻ on the Homi card in `chrome://extensions`.

### Uninstall

```bash
./install.sh uninstall
```
This stops the helper and keeps your data. Remove the card in `chrome://extensions`, and delete `~/.homi` to remove your data too.

## Privacy

- Everything Homi stores stays on your Mac, in `~/.homi`, readable only by you.
- The helper only listens on `127.0.0.1`. It answers only requests that carry its token and come from the extension (developers can also allow the local dev page, see CONTRIBUTING).
- Your sources are read by Claude Code, under your claude.ai account and its connectors, with the same data handling as your own Claude chats. Homi has no server and sends nothing anywhere else.
- Homi never sends a message for you. Replies are saved as drafts in Slack or Gmail, where you send them yourself.

## Everyday commands

| Command | What it does |
|---|---|
| `npm run --silent token` | Print the helper token |
| `npm run restart` | Restart the helper (after changing helper code) |
| `npm run dev` | Dev server at <http://localhost:4850/newtab.html>, with live reload |
| `npm run build` | Typecheck and build the extension into `dist/` |
| `npm test` | Run the helper's tests |

Logs are in `~/.homi/logs/helper.log`, and every Claude run is recorded in `~/.homi/runs.jsonl`. Settings also shows how much of your plan Homi uses.

## Troubleshooting

- **"Can't reach the helper".** Check it is running: `launchctl print gui/$(id -u)/com.homi.helper | grep state`. Then look at `~/.homi/logs/helper.log`.
- **A source shows as failed.** Reconnect it at claude.ai → Settings → Connectors. For GitLab, run `glab auth login`.
- **The token stopped working.** Get it again with `npm run --silent token` and paste it in Settings → Helper.
- **Voice briefing is silent the first time.** The voice model (about 90 MB) downloads on first use. Try again after a minute.

## Project layout

| Path | What's there |
|---|---|
| `src/` | The new-tab page (React, Tailwind, shadcn/ui, zustand) |
| `src/lib/demo.ts` | Demo data shown when no helper is connected |
| `helper/homi.js` | Helper: HTTP API, token and origin checks |
| `helper/engine.js` | Hourly readers, the briefing, merging and memory |
| `helper/assistant.js` | Chat, meeting prep, notes, drafts and RSVP |
| `helper/recap-prompt.md` | Default briefing prompt (edit yours in Settings → Instructions) |
| `helper/default-instructions.md` | Default standing instructions (same place) |
| `docs/prompts/` | Example briefing prompts to start from |
| `helper/test.js` | Tests for the helper's merge rules |
| `docs/DESIGN.md` | Detailed design notes and decisions |

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Homi builds on many open-source projects; see [THIRD_PARTY.md](THIRD_PARTY.md).
