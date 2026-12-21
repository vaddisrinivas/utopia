#!/usr/bin/env bash
# One monitoring check, local only; run it from cron/launchd: `scripts/monitor.sh <health-url>...` (relay: http://127.0.0.1:8787/health, runner: http://127.0.0.1:$UTOPIA_HEALTH_PORT/health).
# Silent and exit 0 when every URL answers 2xx within 5 s; otherwise prints each failing URL, exits 1 and (macOS) posts a notification.
set -u
(( $# )) || { echo "usage: scripts/monitor.sh <health-url>..." >&2; exit 2; }
bad=()
for u in "$@"; do curl -fsS -m 5 -o /dev/null "$u" 2>/dev/null || bad+=("$u"); done
(( ${#bad[@]} )) || exit 0
printf 'monitor: down %s\n' "${bad[@]}" >&2
command -v osascript >/dev/null && osascript -e "display notification \"${#bad[@]} down\" with title \"Utopia monitor\"" >/dev/null 2>&1
exit 1
