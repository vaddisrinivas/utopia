import { KEPT } from "../../scripts/lib/catalog";
/** The apps one shard of test/apps-run.tsx draws: every kept app falls in one shard (test/kept.test.ts holds that), or the apps a run names with APPS. */
export const drawn = (ids: string[], shard: string, only?: string[]): string[] => {
  const [n, of] = shard.split("/").map(Number);
  return ids.filter((id) => (only ? only.some((o) => id.startsWith(o)) : KEPT.has(id))).filter((_, i) => i % of === n);
};
