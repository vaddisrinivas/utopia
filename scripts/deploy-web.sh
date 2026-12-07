#!/usr/bin/env bash
# Builds the web app (with the signed catalog) and publishes it to Cloudflare Pages, served at apps.thetechcruise.com.
# Needs CLOUDFLARE_PAGES_TOKEN or CLOUDFLARE_API_TOKEN (Account › Cloudflare Pages: Edit) and CLOUDFLARE_ACCOUNT_ID in the
# environment, or a `npx wrangler login`. Signing stays on this machine: .utopia-key never leaves it.
set -euo pipefail
cd "$(dirname "$0")/.."
PROJECT=${PROJECT:-utopia} DOMAIN=${DOMAIN:-apps.thetechcruise.com}
export CLOUDFLARE_API_TOKEN=${CLOUDFLARE_PAGES_TOKEN:-${CLOUDFLARE_API_TOKEN:-}}
[ "${SKIP_BUILD:-}" = 1 ] || npm run -s build:web
rm -f dist/404.html # Cloudflare Pages serves index.html for unknown paths when there's no 404 page
api() { curl -sS -X "$1" "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/pages/projects$2" \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H "content-type: application/json" ${3:+--data "$3"}; }
api POST "" "{\"name\":\"$PROJECT\",\"production_branch\":\"main\"}" >/dev/null # already there: fine
dist=$PWD/dist
(cd "$(mktemp -d)" && npx -y wrangler@4 pages deploy "$dist" --project-name "$PROJECT" --branch main --commit-dirty=true) # outside the repo: wrangler sets itself up in any project it runs in
api POST "/$PROJECT/domains" "{\"name\":\"$DOMAIN\"}" >/dev/null # attach the domain once
echo "Live at https://$DOMAIN once its DNS record points at $PROJECT (see the Pages project's Custom domains)"
