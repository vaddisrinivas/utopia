// Every app that needs a library (dates, money, phone numbers, units), opened before it is in: once it comes, the running app shows what one opened afterwards shows, with no row twice.
import { readdirSync, readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { ownData, parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadTypes, typesPending } from "@utopia/runtime/typefns";

await import("@utopia/tools/register");
it("fills in every such app where it stands", async () => {
  const open = (pkg: ReturnType<typeof parsePackage>, data?: object) => new AppRuntime(pkg, data && structuredClone(data) as never, { save: () => undefined, toast: () => undefined });
  const early = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).map((f) => parsePackage(JSON.parse(readFileSync(`apps/${f}`, "utf8")))).filter(typesPending).map((pkg) => ({ pkg, rt: open(pkg) }));
  expect(early.length).toBeGreaterThan(200);
  await loadTypes();
  vi.useFakeTimers({ toFake: ["Date"] }); // one instant for both sides: a computed calendar file carries the time it was made (DTSTAMP)
  const wrong = early.flatMap(({ pkg, rt }) => {
    rt.take(ownData(rt.data));
    const now = ownData(rt.data), after = ownData(open(pkg, now).data);
    return JSON.stringify(now) === JSON.stringify(after) ? [] : [`${pkg.utopia.id}: ${Object.keys(after).filter((k) => JSON.stringify(now[k]) !== JSON.stringify(after[k])).join()}`];
  });
  expect(wrong).toEqual([]);
}, 600_000);
