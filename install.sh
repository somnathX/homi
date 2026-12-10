#!/bin/sh
# Homi installer for macOS.
#   ./install.sh             check requirements, build the extension, start the helper, print next steps
#   ./install.sh uninstall   stop and remove the helper (your data in ~/.homi is kept)
set -e
cd "$(dirname "$0")"

bold() { printf '\033[1m%s\033[0m\n' "$1"; }
ok()   { printf '  \033[32m✓\033[0m %s\n' "$1"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$1"; }
fail() { printf '  \033[31m✗\033[0m %s\n' "$1"; exit 1; }

if [ "$1" = "uninstall" ]; then
  sh helper/install.sh uninstall
  echo "Remove the Homi card in chrome://extensions too. To delete your data as well: rm -rf ~/.homi"
  exit 0
fi

bold "Checking requirements"
[ "$(uname)" = "Darwin" ] || fail "Homi's helper runs on macOS (it uses launchd). Linux and Windows aren't supported yet."
ok "macOS"

command -v node >/dev/null || fail "Node.js not found. Install Node 20.19+ (https://nodejs.org or: brew install node)."
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
NODE_MINOR=$(node -p 'process.versions.node.split(".")[1]')
if [ "$NODE_MAJOR" -lt 20 ] || { [ "$NODE_MAJOR" -eq 20 ] && [ "$NODE_MINOR" -lt 19 ]; }; then
  fail "Node $(node -v) is too old. Homi needs Node 20.19 or newer."
fi
ok "Node $(node -v)"

if command -v claude >/dev/null; then
  ok "Claude Code $(claude --version 2>/dev/null | head -1)"
else
  fail "Claude Code not found. Install it (https://docs.claude.com/en/docs/claude-code), run 'claude' once to sign in, then run this again."
fi

if command -v glab >/dev/null; then ok "glab (GitLab is read from your To-Do list)"
else warn "glab not found: GitLab will be skipped. Optional: brew install glab && glab auth login"; fi

bold "Building the extension"
npm ci --no-audit --no-fund --loglevel=error
npm run build --silent >/tmp/homi-build.log 2>&1 || { cat /tmp/homi-build.log; fail "Build failed (output above)."; }
ok "Built into $(pwd)/dist"

bold "Starting the helper"
sh helper/install.sh >/dev/null
ok "Running on http://127.0.0.1:4848 (starts at every login)"

TOKEN=$(node helper/homi.js token)
printf '%s' "$TOKEN" | pbcopy 2>/dev/null && COPIED=" (copied to your clipboard)" || COPIED=""

bold "Almost done"
cat <<EOF
  1. In Chrome, open chrome://extensions and turn on Developer mode (top right).
  2. Click "Load unpacked" and pick: $(pwd)/dist
  3. Open a new tab. When Homi asks for the helper token, paste it$COPIED:
       $TOKEN
  4. Connect your tools once at claude.ai → Settings → Connectors (Slack, Gmail, Calendar, Notion,
     Drive, Linear, Teams). Homi reads them through your own Claude Code login.

  Get the token again any time:  npm run --silent token
  Remove Homi:                   ./install.sh uninstall
EOF
