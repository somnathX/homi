# Third-party software and assets

Homi is MIT-licensed (see [LICENSE](LICENSE)). It is built on these open-source projects, each under its own licence.

## Libraries (installed by npm, not copied into this repo)

| Package | Used for | Licence |
|---|---|---|
| [React](https://react.dev) | The page | MIT |
| [Vite](https://vite.dev) | Build and dev server | MIT |
| [Tailwind CSS](https://tailwindcss.com), `tw-animate-css` | Styling | MIT |
| [Radix UI](https://www.radix-ui.com) (`radix-ui`) | Accessible dialogs, popovers, selects | MIT |
| [zustand](https://github.com/pmndrs/zustand) | Page state | MIT |
| [sonner](https://sonner.emilkowal.ski) | Toasts | MIT |
| [cmdk](https://cmdk.paco.me) | Command menu | MIT |
| [Phosphor Icons](https://phosphoricons.com) (`@phosphor-icons/react`) | Icons | MIT |
| `clsx`, `tailwind-merge` | Class names | MIT |
| `class-variance-authority` | Component variants | Apache-2.0 |
| [Inter](https://rsms.me/inter/) (`@fontsource-variable/inter`) | Font | SIL OFL 1.1 |
| [kokoro-js](https://github.com/hexgrad/kokoro) | Spoken briefing, on your Mac | Apache-2.0 |
| [Kokoro-82M ONNX](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) | Voice model, downloaded on first use | Apache-2.0 |

## Code and assets in this repo

| What | Where | Source | Licence |
|---|---|---|---|
| UI components | `src/components/ui/` | [shadcn/ui](https://ui.shadcn.com), copied in by its CLI and adapted | MIT |
| App logos | `public/brands/` | [Gil Barbara's SVG logos](https://github.com/gilbarbara/logos) via `@iconify-json/logos`, and [Simple Icons](https://simpleicons.org) (GitLab) | CC0-1.0 |
| Teams mark | `public/brands/teams.svg` | Drawn for Homi, not Microsoft's artwork | MIT (this repo) |
| Homi icon | `public/icon.svg`, `public/icons/` | Drawn for Homi | MIT (this repo) |

Colours follow Tailwind CSS's palette (MIT).

## Trademarks

Slack, Gmail, Google Calendar, Google Drive, Notion, Linear, GitLab, Microsoft Teams, Claude and Claude Code are trademarks of their owners. Their logos appear only to show where an item came from. Homi is not affiliated with or endorsed by any of them.
