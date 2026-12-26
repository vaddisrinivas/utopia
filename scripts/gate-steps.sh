# Steps shared by scripts/mirror.sh (release gate) and `scripts/lane.sh verify` (batch gate): source this, then call them from the repo root.
# gate_tools_overlay <ref>: the tools branch laid over this checkout at <ref>, plus its toolpack (the tests and the web build run against it).
gate_tools_overlay() { TOOLS_REF=$1 npm run -s tools:dev && rm -rf public/toolpack && mkdir -p public/toolpack && git archive "$1" dist | tar -x -C public/toolpack --strip-components=1; }
# gate_tools_clean <ref>: takes away what an earlier overlay left. Only untracked files under packages, scripts and test whose bytes the tools
# branch at <ref> once had at that very path: anything else is not ours, and nothing removed here is lost.
gate_tools_clean() {
  local had p
  had=$(git log --format= --raw --no-abbrev --no-renames "$1" -- packages scripts test | awk -F'\t' '/^:/ { split($1, m, " "); print m[4] " " $2 }')
  while IFS= read -r p; do
    [ -f "$p" ] && [ ! -L "$p" ] && [ -z "$(git ls-files -- ":(literal)$p")" ] && grep -qxF -- "$(git hash-object -- "$p") $p" <<<"$had" || continue
    rm -f -- "$p"; rmdir -p "$(dirname "$p")" 2>/dev/null || true
  done < <(cut -d' ' -f2- <<<"$had" | sort -u)
}
# gate_web_build: the production web build, its release scans, and the debug build the browser checks use.
gate_web_build() { npm run -s build:web && cp dist/index.html dist/404.html && scripts/scan-release.sh dist && node scripts/budget.mjs dist public/toolpack && npm run -s bundle:check && gate_web_debug_build; }
# gate_web_debug_build: the debug web build parity/e2e replay against (pregate calls this too).
gate_web_debug_build() { rm -rf review/web-debug && EXPO_PUBLIC_UTOPIA_DEBUG=1 npx expo export -p web --output-dir review/web-debug >/dev/null && node scripts/pwa.mjs review/web-debug; }
# gate_with_tools <ref> <cmd...>: the tools laid over this checkout for one command, then taken away again (a lane must not keep them: its merge refuses
# ignored files). Only files that were not here are written and removed, so a checkout that already has the tools keeps its own.
gate_with_tools() (
  ref=$1; shift; new=()
  git rev-parse -q --verify "$ref^{commit}" >/dev/null || { echo "no tools at $ref: git fetch origin tools, or set TOOLS_REF"; exit 1; }
  while IFS= read -r f; do [ -e "$f" ] || new+=("$f"); done < <(git ls-tree -r --name-only "$ref" packages scripts test)
  [ ${#new[@]} -gt 0 ] || exec "$@"
  from=("${new[@]}"); cat=packages/tools/catalog.json; [ -e $cat ] || { echo '{"key":"","fam":{}}' > $cat; new+=($cat); }
  trap 'rm -f "${new[@]}"; for f in "${new[@]}"; do rmdir -p "$(dirname "$f")" 2>/dev/null; done' EXIT
  git archive "$ref" -- "${from[@]}" | tar -x && "$@"
)
# git_add_present <repo> <path>...: stages those that exist. `git add` with one path that is not there adds nothing at all.
git_add_present() {
  local r=$1 p have=(); shift
  for p; do if [ -n "$(git -C "$r" ls-files -- "$p")" ] || { [ -e "$r/$p" ] && ! git -C "$r" check-ignore -q "$p"; }; then have+=("$p"); fi; done
  [ ${#have[@]} -eq 0 ] || git -C "$r" add -A -- "${have[@]}"
}
