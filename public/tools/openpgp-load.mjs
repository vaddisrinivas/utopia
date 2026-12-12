// Loads the separate openpgp file (LGPL-3.0+, not bundled) as a same-origin module script: no eval, no blob URL, so the page's CSP allows it.
import * as openpgp from "./openpgp.min.mjs";
globalThis.__utopiaOpenpgp = openpgp;
dispatchEvent(new Event("utopia-openpgp"));
