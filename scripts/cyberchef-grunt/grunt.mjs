#!/usr/bin/env node
// cyberchef's postinstall runs `npx grunt exec:fixCryptoApiImports`. Without this bin,
// npx fetches grunt-cli, which fails with "Unable to find local grunt" and breaks npm install.
// The patch only adds ".mjs" to crypto-api's imports for Node's ESM loader; Metro, Vite and vitest don't need it.
if (process.argv.slice(2).join(" ") === "exec:fixCryptoApiImports") process.exit(0);
console.error(`cyberchef-grunt: only exec:fixCryptoApiImports is handled, got: ${process.argv.slice(2).join(" ")}`);
process.exit(1);
