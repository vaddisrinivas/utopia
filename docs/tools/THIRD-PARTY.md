# Third-party code with special terms

The tools bundle (packages/tools) uses permissive (MIT, BSD, Apache, ISC) and MPL-2.0 packages. `npx tsx scripts/tools-licences.mts` lists every bundled package with its licence and fails on anything else.

## LGPL, shipped as a separate file

| Package | Licence | File | Source |
|---|---|---|---|
| openpgp 6.3.3 | LGPL-3.0-or-later | `public/tools/openpgp.min.mjs` (licence: `public/tools/openpgp.LICENSE`) | https://github.com/openpgpjs/openpgpjs, https://www.npmjs.com/package/openpgp |

The file is the library's unmodified `dist/openpgp.min.mjs`. It is not part of our JavaScript bundle: `packages/tools/chef-g-p-pgp.ts` loads it on first use through `public/tools/openpgp-load.mjs`, a same-origin module script (no eval or blob URL, so the CSP allows it; Node tests import the npm package). Replace it by copying `node_modules/openpgp/dist/openpgp.min.mjs` over the file after an upgrade. The licence script allows LGPL for this package only (`LGPL_AS_ASSET`) and fails if it ever reaches the bundle.
