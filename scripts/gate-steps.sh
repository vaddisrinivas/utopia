# Steps shared by scripts/mirror.sh (release gate) and `scripts/lane.sh verify` (batch gate): source this, then call them from the repo root.
# gate_tools_overlay <ref>: the tools branch laid over this checkout at <ref>, plus its toolpack (the tests and the web build run against it).
gate_tools_overlay() { TOOLS_REF=$1 npm run -s tools:dev && rm -rf public/toolpack && mkdir -p public/toolpack && git archive "$1" dist | tar -x -C public/toolpack --strip-components=1; }
# gate_web_build: the production web build, its release scans, and the debug build the browser checks use.
gate_web_build() { npm run -s build:web && cp dist/index.html dist/404.html && scripts/scan-release.sh dist && node scripts/budget.mjs dist public/toolpack && npm run -s bundle:check && gate_web_debug_build; }
# gate_web_debug_build: the debug web build parity/e2e replay against (pregate calls this too).
gate_web_debug_build() { rm -rf review/web-debug && EXPO_PUBLIC_UTOPIA_DEBUG=1 npx expo export -p web --output-dir review/web-debug >/dev/null && node scripts/pwa.mjs review/web-debug; }
