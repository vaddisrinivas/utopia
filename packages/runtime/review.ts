import { check, lint, neededPerms, type UtopiaPackage } from "./package";
import { rev } from "../sync/sign";
import { v2to1 } from "../../packages/spec/src/v1to2";

// Automated catalog review (H087): what a catalog pull request must pass before a human signs it off. Pure; scripts/review-catalog.mts runs it in CI.
export type Review = { errors: string[]; warnings: string[] };
export const MAX_BYTES = 640 * 1024; // a flagship that folds several apps into one (Fitness: strength, HIIT, running, yoga) is ~600 KB on disk
const ID = /^[a-z0-9][a-z0-9_-]*$/i;

/** Errors block the merge; warnings go to the reviewer. `file` is the app file (spec 2); `bytes` is its size on disk. */
export function reviewApp(file: unknown, bytes: number): Review {
  const errors = check(file).map((e) => `check: ${e}`), warnings: string[] = [];
  if (errors.length) return { errors, warnings };
  const pkg = v2to1(file as Record<string, unknown>) as unknown as UtopiaPackage;
  const m = pkg.utopia, have = m.permissions ?? [], need = neededPerms(pkg);
  if (!ID.test(m.id)) errors.push(`id "${m.id}" must be letters, digits, - and _ (it becomes a file name)`);
  if (bytes > MAX_BYTES) errors.push(`${Math.round(bytes / 1024)} KB is over the ${MAX_BYTES / 1024} KB limit`);
  for (const p of have) if (p !== "flows" && !need.has(p)) warnings.push(`permission "${p}" is declared but no op uses it (npx tsx scripts/trim-perms.mts)`);
  for (const w of lint(pkg)) warnings.push(`lint: ${w}`);
  return { errors, warnings };
}

/** A maintainer's sign-off on one app at one revision: {reviewer, at}. A changed app has a new rev, so it needs a new sign-off. */
export type Signoffs = Record<string, { rev: string; by: string; at: string }>;
export const signedOff = (pkg: UtopiaPackage, s: Signoffs) => s[pkg.utopia.id]?.rev === (pkg.utopia.rev ?? rev(pkg)) ? s[pkg.utopia.id] : undefined;
