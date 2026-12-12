#!/bin/sh
# Creates (or updates) the repository's issue labels: scripts/labels.sh [owner/repo]. Needs `gh` signed in with write access; safe to run again.
# The labels are explained in docs/maintainer/labels.md.
R=${1:-$(jq -r .repo "$(dirname "$0")/../brand.json")}
while IFS='|' read -r name color desc; do
  gh label create "$name" --repo "$R" --color "$color" --description "$desc" --force
done <<'L'
bug|d73a4a|Something in Utopia or an app does not work
app|0e8a16|A new app or a change to an app
good first issue|7057ff|Small, self-contained, with a pointer to the files; fine for a first contribution
help wanted|008672|The maintainers would welcome a pull request
area:sync|1d76db|Sync, relay, device keys
area:apps|1d76db|App files, the checker, the catalog
area:shell|1d76db|The shell: screens, navigation, settings
area:tools|1d76db|The tool pack (the tools branch)
area:docs|1d76db|Docs, the in-app Help, translations
area:ci|1d76db|Workflows, release, supply chain
security|b60205|Not for vulnerabilities: those go through SECURITY.md
synthetic|b60205|Opened by the synthetic check
no-test-needed|ededed|A fix PR that a test cannot show; say why in the PR
needs-info|fbca04|Waiting for the reporter
L
