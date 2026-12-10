#!/bin/sh
# Install (or remove) the Homi helper as a launchd agent that starts at login.
#   sh helper/install.sh            install + start, prints the token to paste into Homi
#   sh helper/install.sh uninstall  stop + remove (keeps ~/.homi data)
set -e
LABEL=com.homi.helper
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
SCRIPT="$(cd "$(dirname "$0")" && pwd)/homi.js"
NODE="$(command -v node)"

if [ "$1" = "uninstall" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "Homi helper removed. Data left in ~/.homi"
  exit 0
fi

[ -n "$NODE" ] || { echo "node not found on PATH"; exit 1; }
# launchd starts with a bare PATH: carry over where claude and glab live, wherever they were installed.
EXTRA=""
for t in claude glab; do d="$(dirname "$(command -v $t 2>/dev/null)" 2>/dev/null)"; [ -n "$d" ] && [ "$d" != "." ] && EXTRA="$EXTRA$d:"; done
mkdir -p "$HOME/.homi/logs" "$HOME/Library/LaunchAgents"
"$NODE" "$SCRIPT" token >/dev/null   # create config + token before the agent starts
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$SCRIPT</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>$EXTRA$(dirname "$NODE"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$HOME/.local/bin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$HOME/.homi/logs/helper.log</string>
  <key>StandardErrorPath</key><string>$HOME/.homi/logs/helper.log</string>
</dict></plist>
EOF
# Replace a running copy: bootout returns before launchd has let go, and an early bootstrap fails with "5: Input/output error".
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
i=0; while launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 && [ $i -lt 50 ]; do sleep 0.1; i=$((i+1)); done
launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null || { sleep 1; launchctl bootstrap "gui/$(id -u)" "$PLIST"; }
echo "Homi helper running on http://127.0.0.1:4848"
echo "Token (paste into Homi when it asks):"
"$NODE" "$SCRIPT" token
