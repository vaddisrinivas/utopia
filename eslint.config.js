const { defineConfig, globalIgnores } = require('eslint/config');
const expo = require('eslint-config-expo/flat');
const tsParser = require('@typescript-eslint/parser');
const complexity = require('./scripts/lint-complexity.cjs');

module.exports = defineConfig([
  expo,
  { settings: { react: { version: '19.3' } } },
  globalIgnores(['dist/*', 'dist-*/*', 'public/toolpack/*', 'public/catalog-games/*', 'public/editor/*', 'public/embed.js', 'targets/watch/Resources/*', 'dist-mac/*', 'android/*', 'ios/*', 'public/catalog/*', 'graphify-out/*', 'review/*', '.expo/*', '.claude/*', 'public/tools/*', 'games/*/files/**', 'test/fixtures/v287/*']),
  {
    // Rules that fired on existing code when lint was added (E1). Downgraded to
    // warnings so `npm run lint` exits 0; hit counts are the tightening backlog.
    rules: {
      'react/no-unescaped-entities': 'warn', // 6 hits
      'react-hooks/rules-of-hooks': 'warn', // 3 hits
      'react-hooks/preserve-manual-memoization': 'warn', // 1 hit
      'react-hooks/purity': 'warn', // 2 hits
      'react-hooks/set-state-in-effect': 'warn', // 1 hit
      'react/display-name': 'warn', // 1 hit
      'import/namespace': 'warn', // 3 hits
      'import/no-unresolved': ['error', { ignore: ['^@modelcontextprotocol/sdk/', '^engine:'] }], // the SDK maps subpaths with an exports wildcard the resolver can't read; tsc checks them
    },
  },
  { files: ['public/*.js'], rules: { 'no-var': 'off' } }, // plain scripts for old browsers, shipped as written
  { files: ['targets/**/*.config.js'], languageOptions: { globals: { __dirname: 'readonly' } } },
  {
    // ADR 0047: one wrapped fetch (packages/net/fetch.ts) logs and gates every request; `const fetch = netFetch("who")` in a file is that wrapper, not the global.
    files: ['src/**/*.{ts,tsx}', 'packages/{native,runner,drime,runtime,sync,device,ai,blocks,capabilities,net}/**/*.{ts,tsx}'],
    ignores: ['packages/net/fetch.ts', '**/*.test.*'],
    rules: { 'no-restricted-globals': ['error', { name: 'fetch', message: 'Use netFetch from packages/net/fetch.ts (ADR 0047): it enforces host rules and writes the egress log.' }] },
  },
  {
    // expo's config never read .mts, so lint skipped every script: read them for the complexity rule below and for nothing else.
    files: ['**/*.mts'],
    languageOptions: { parser: tsParser, sourceType: 'module' },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    plugins: { '@typescript-eslint': expo.find((c) => c.plugins?.['@typescript-eslint']).plugins['@typescript-eslint'] }, // so their disable comments still name a known rule
    rules: Object.fromEntries(expo.flatMap((c) => Object.keys(c.rules ?? {})).map((r) => [r, 'off'])),
  },
  {
    // No product function above 15 paths; the leftovers stand in one list that can only shrink. The frozen core and tests are not covered.
    files: ['{packages,src,scripts,games}/**/*.{ts,tsx,mts,js,jsx,mjs,cjs}'],
    ignores: ['packages/core/**', 'src/app/**', '**/*.test.*', '**/test/**', '**/*.gen.*', '**/vendor/**', '**/*.min.js'],
    plugins: { utopia: complexity },
    rules: { 'utopia/max': ['error', { allow: require('./scripts/complexity-allow.json') }] },
  },
]);
