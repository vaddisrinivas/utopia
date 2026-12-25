// Deterministic repairs before check(): what a model gets wrong in the same few ways, fixed by code instead of another model call.
// Each fix is logged in `fixes` (shown in the eval rows and the repair prompt). Pure; works on the runtime shape generate() keeps.
import { lint, neededPerms, PERMISSIONS, upgrade, type UtopiaPackage } from "@utopia/runtime/package";
import { HHMM } from "@utopia/spec/src/format";
import { listNeeds } from "@utopia/spec/src/needs";
import { isObj } from "@utopia/util/obj";

type Obj = Record<string, unknown>;

/** "7:5" -> "07:05", "25:99" -> "23:59", "7pm" -> "19:00"; anything unreadable -> undefined. */
export function clampTime(v: unknown): string | undefined {
  const m = /^\s*(\d{1,2})(?::(\d{1,2}))?(?::\d{2})?\s*(am|pm)?\s*$/i.exec(String(v));
  if (!m) return undefined;
  let h = Number(m[1]);
  const min = Math.min(59, Number(m[2] ?? 0));
  if (m[3]) h = (h % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0);
  return `${String(Math.min(23, h)).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** Returns a repaired copy and the log of what changed (empty when nothing needed fixing). A value that is not an app is returned as is. */
export function autofix<T>(pkg: T): { pkg: T; fixes: string[] } {
  const fixes: string[] = [];
  if (!isObj(pkg) || !isObj((pkg as Obj).utopia)) return { pkg, fixes };
  const p = upgrade(structuredClone(pkg)) as unknown as UtopiaPackage, u = p.utopia as Obj; // a spec 2 reply is read in the runtime shape; a fixed copy comes back in it
  // 1. unknown keys the checker names ("utopia: unknown key "x"", "schedule 0: unknown key "y"", "settings 1: ..."): drop them
  for (let round = 0; round < 3; round++) {
    let dropped = 0;
    for (const m of lint(p).flatMap((s) => [...s.matchAll(/^(utopia|schedule \d+|settings \d+): unknown key "([^"]+)"/g)])) {
      const [, at, key] = m, [list, i] = at.split(" "), host = list === "utopia" ? u : (u[list] as unknown[] | undefined)?.[Number(i)];
      if (isObj(host) && key in host) { delete host[key]; fixes.push(`dropped unknown key ${at.replace(" ", "/")}/${key}`); dropped++; }
    }
    if (!dropped) break;
  }
  // 2. times that are not HH:MM: clamp (or drop a schedule entry's `at`)
  const time = (o: Obj, k: string, at: string) => {
    if (o[k] === undefined || HHMM.test(String(o[k]))) return;
    const fixed = clampTime(o[k]);
    fixes.push(`${at}/${k}: ${JSON.stringify(o[k]).slice(0, 20)} -> ${fixed ? JSON.stringify(fixed) : "removed"}`);
    if (fixed) o[k] = fixed; else delete o[k];
  };
  (Array.isArray(u.schedule) ? u.schedule : []).forEach((s, i) => isObj(s) && time(s, "at", `schedule/${i}`));
  (Array.isArray(u.settings) ? u.settings : []).forEach((s, i) => isObj(s) && s.type === "time" && time(s, "default", `settings/${i}`));
  // 3. permissions: add what the ops need, remove what none needs (check() calls both errors)
  const need = neededPerms(p), have = Array.isArray(u.permissions) ? (u.permissions as string[]) : [];
  const add = [...need].filter((x) => !have.includes(x) && (PERMISSIONS as readonly string[]).includes(x));
  const drop = have.filter((x) => x !== "flows" && !need.has(x)); // unknown names go too
  if (add.length || drop.length) {
    u.permissions = [...have.filter((x) => !drop.includes(x)), ...add];
    if (add.length) fixes.push(`added permissions ${add.join(", ")} (an op uses them)`);
    if (drop.length) fixes.push(`removed permissions ${drop.join(", ")} (no op needs them, or not a permission)`);
  }
  // last: actions an older Utopia doesn't have are named in `needs`
  const added = listNeeds(p); if (added.length) fixes.push(`listed ${added.join(", ")} in utopia/needs`);
  return { pkg: fixes.length ? (p as unknown as T) : pkg, fixes };
}
