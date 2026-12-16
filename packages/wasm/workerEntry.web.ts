// The Worker script (web). Bundlers pick it up through new URL(..., import.meta.url) in spawn.web.ts.
import { serve } from "./worker";
serve(self as unknown as Parameters<typeof serve>[0]);
