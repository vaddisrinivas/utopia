// The one runtime -> native edge (ADR 0097, listed in scripts/pkg-graph.mjs BLOCKED): permissions are derived from the natives table, whose home is
// packages/native/registry.ts (core, read-only) and whose entries register as catalog.ts is loaded, so package.ts must load both before anything runs.
import "@utopia/native/catalog";
export { NATIVE } from "@utopia/native/registry";
