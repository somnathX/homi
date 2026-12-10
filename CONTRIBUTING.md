# Contributing to Homi

Thanks for helping. Homi is small on purpose: one page, one local helper, no server. Changes that keep it simple are the easiest to accept.

## Set up

```bash
./install.sh
```

That builds the extension and starts the helper. For page work, run the dev server:

```bash
npm run dev
```

Open <http://localhost:4850/newtab.html>. Without a helper it shows demo data (`src/lib/demo.ts`). To use your real helper from the dev page, add the dev origins to `allowed_origins` in `~/.homi/config.json`, then run `npm run restart`:

```json
"allowed_origins": ["chrome-extension://jpfofkfiihecpnjijcgfmcpamfmlnmlg", "http://localhost:4850", "http://127.0.0.1:4850"]
```

After changing helper code (`helper/`), run `npm run restart`. After changing the page, run `npm run build` and press ↻ on the Homi card in `chrome://extensions`.

## Before you open a pull request

```bash
npm run build && npm test
```

- `npm run build` typechecks and builds the page.
- `npm test` runs the helper tests (merge rules, ordering, memory repair). Add a test for helper logic you change.
- Never commit anything from `~/.homi`, real messages, names or links from your own workspace. Use made-up examples (Alex, Priya, `ENG-412`, `#release-planning`).
- Keep the helper read-only by default. Any new tool that writes (sends, posts, edits) must run only after an explicit click, and should save a draft rather than send.

## Code style

- TypeScript and React function components; Tailwind classes and the tokens in `src/index.css`.
- Short comments that say *why*, at the top of a function or block.
- Prefer the platform, the standard library and what's already in the repo over a new dependency.

## Reporting bugs and ideas

Open an issue with what you did, what you expected and what happened. Include the relevant lines from `~/.homi/logs/helper.log` with private details removed.
