#!/bin/bash
# VERIFY1: live-site checks that need no app run: the Notes editor page is served and the CSP has no eval.
#   scripts/verify-live.sh <site url>     prints the first-hour screenshot list afterwards (390x844, 844x390, 1280x800) for the browser pass
set -eu
u=${1:?usage: verify-live.sh <site url>}; u=${u%/}
fail() { echo "FAIL: $*"; exit 1; }
h=$(curl -fsSI --max-time 20 "$u/editor/index.html") || fail "$u/editor/index.html did not answer 2xx (Notes body edit needs it)"
echo "$h" | grep -qi '^content-type:.*text/html' || fail "$u/editor/index.html is not text/html (SPA fallback?)"
csp=$( (echo "$h"; curl -fsS --max-time 20 "$u/") | grep -i 'content-security-policy' || true)
case "$csp" in *unsafe-eval*) fail "CSP allows unsafe-eval: $csp" ;; esac
echo "OK: editor page served, CSP has no unsafe-eval ${csp:+(CSP seen)}${csp:-(no CSP found: unverified)}"
echo "SHOTS (no console errors): home, open an app, Notes edit, Settings, Share; at 390x844, 844x390, 1280x800 on $u"
