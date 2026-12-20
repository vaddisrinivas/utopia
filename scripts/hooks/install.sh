#!/usr/bin/env bash
# Point git at scripts/hooks (idempotent): commit-msg, pre-commit, post-merge. Run once per clone, in the main checkout.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
chmod +x scripts/hooks/commit-msg scripts/hooks/pre-commit scripts/hooks/post-merge
[[ $(git config --get core.hooksPath || true) == scripts/hooks ]] || git config core.hooksPath scripts/hooks
echo "hooks installed: core.hooksPath=$(git config --get core.hooksPath)"
