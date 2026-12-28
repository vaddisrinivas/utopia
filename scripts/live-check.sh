#!/usr/bin/env bash
# What the live site must have (ADR 0203): the tool pack, the catalog, the relay when RELAY_URL is set, and what a new install can't open without: the phones' signed
# updates, with at least 90 days left on their yearly certificate, and the Mac app's signed list. Prints what is wrong and exits 1; it posts nothing.
# Run every night by nightly-quality.yml and by hand by synthetic.yml. Signatures are checked by the app itself (packages/runtime/toolload.ts).
set +e; fail=0; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
DOMAIN=$(jq -r .domain brand.json); OWNER=${GITHUB_REPOSITORY%%/*}; REPO=${GITHUB_REPOSITORY#*/}
SITE=$([ -n "$DOMAIN" ] && echo "https://$DOMAIN" || echo "https://$(tr A-Z a-z <<<"$OWNER").github.io/$REPO")
bad() { echo "- $1"; fail=1; }
curl -fsS --max-time 30 "$SITE/toolpack/index.json" -o "$T/index.json" || bad "$SITE/toolpack/index.json is unreachable"
if [ -s "$T/index.json" ]; then
  jq -e '.families and .signature' "$T/index.json" >/dev/null || bad "the tool pack index has no families or no signature"
  for f in $(jq -r '[.families[].file] | .[0:3] | .[]' "$T/index.json"); do
    curl -fsSI --max-time 30 "$SITE/toolpack/$f" >/dev/null || bad "the tool pack file $f is unreachable"
  done
fi
curl -fsSI --max-time 30 "$SITE/" >/dev/null || bad "$SITE/ is unreachable"
curl -fsS --max-time 30 "$SITE/catalog/index.json" -o /dev/null || bad "the apps catalog $SITE/catalog/index.json is unreachable"
for p in ios-1 android-1; do
  if ! curl -fsS --max-time 30 "$SITE/updates/$p" -o "$T/manifest"; then bad "the phones' updates $SITE/updates/$p are unreachable: a new install can't open"; continue; fi
  sed -n '/-----BEGIN CERTIFICATE-----/,/-----END CERTIFICATE-----/p' "$T/manifest" > "$T/year.pem"
  openssl x509 -in "$T/year.pem" -noout -checkend $((90 * 86400)) >/dev/null 2>&1 || bad "the certificate of $SITE/updates/$p has less than 90 days left ($(openssl x509 -in "$T/year.pem" -noout -enddate 2>&1 | head -1)): after that no phone takes an update and a new install can't open. Renew it: docs/maintainer/without-a-release.md"
done
curl -fsSI --max-time 30 "$SITE/site.json" >/dev/null || bad "the Mac app's signed list $SITE/site.json is missing: a new Mac install can't open"
if [ -n "$RELAY_URL" ]; then curl -fsS --max-time 20 "${RELAY_URL%/}/health" | jq -e .ok >/dev/null || bad "the relay's /health did not answer ok"; fi
exit $fail
