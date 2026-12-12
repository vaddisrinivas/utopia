const { defineConfig, globalIgnores } = require('eslint/config');
const expo = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expo,
  { settings: { react: { version: '19.3' } } },
  globalIgnores(['dist/*', 'dist-mac/*', 'android/*', 'ios/*', 'public/catalog/*', 'graphify-out/*', 'review/*', '.expo/*', '.claude/*']),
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
      'import/no-unresolved': ['error', { ignore: ['^@modelcontextprotocol/sdk/'] }], // the SDK maps subpaths with an exports wildcard the resolver can't read; tsc checks them
    },
  },
]);
