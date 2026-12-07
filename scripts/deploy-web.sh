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
npx -y wrangler@4 pages project create "$PROJECT" --production-branch main >/dev/null 2>&1 || true # already there: fine
npx -y wrangler@4 pages deploy dist --project-name "$PROJECT" --branch main --commit-dirty=true
if [ -n "${CLOUDFLARE_API_TOKEN:-}" ]; then # attach the domain once (Cloudflare adds the DNS record for a zone in this account)
  curl -fsS -X POST "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/pages/projects/$PROJECT/domains" \
    -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H "content-type: application/json" --data "{\"name\":\"$DOMAIN\"}" >/dev/null 2>&1 || true
fi
echo "Live at https://$DOMAIN (and https://$PROJECT.pages.dev)"
