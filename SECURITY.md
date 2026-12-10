# Security

Homi reads your work messages, so its security matters.

## Design

- The helper listens only on `127.0.0.1:4848`.
- Every request needs a random token (`~/.homi/config.json`), compared in constant time, and browser requests must come from an allowed origin (the extension by default).
- Claude Code runs with an allow-list of read-only connector tools. Writing actions (saving a draft, RSVP) run only after you click them, and replies are saved as drafts, never sent.
- Data in `~/.homi` is created readable by your user only.

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's **Report a vulnerability** button on the Security tab of this repository (private vulnerability reporting), with steps to reproduce. You'll get a reply within a few days.
