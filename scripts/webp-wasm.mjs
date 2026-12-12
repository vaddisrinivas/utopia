// Rebuilds packages/tools/image-webp-wasm.json after upgrading @jsquash/webp: node scripts/webp-wasm.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";

const require = createRequire(import.meta.url);
const pack = (p) => gzipSync(readFileSync(require.resolve(`@jsquash/webp/codec/${p}`)), { level: 9 }).toString("base64");
const { version } = require("@jsquash/webp/package.json");
const out = { source: `@jsquash/webp ${version} (Apache-2.0, libwebp BSD-3-Clause) wasm, gzip+base64: scripts/webp-wasm.mjs`, dec: pack("dec/webp_dec.wasm"), enc: pack("enc/webp_enc.wasm") };
writeFileSync(new URL("../packages/tools/image-webp-wasm.json", import.meta.url), JSON.stringify(out) + "\n");
