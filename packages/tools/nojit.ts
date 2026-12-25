// ADR 0048: where the page has a Content-Security-Policy (the web build), zod must not probe `new Function` to decide whether to JIT: the browser logs that refusal as a CSP violation.
// Turn the JIT off there before the first parse; elsewhere (native, tests) nothing changes.
import { z } from "zod";

if (typeof document !== "undefined" && document.querySelector('meta[http-equiv="Content-Security-Policy"]')) z.config({ jitless: true });
