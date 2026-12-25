// @no-shell
// The "Read a calendar file" button of the generated apps adds the events, once, and says what happened.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadIcal } from "@utopia/blocks/ical";

type Row = Record<string, unknown>;
const ev = (title: string, start: string) => `BEGIN:VEVENT\nSUMMARY:${title}\nDTSTART:${start}\nEND:VEVENT\n`;
const file = (...events: string[]) => ({ name: "x.ics", text: `BEGIN:VCALENDAR\nVERSION:2.0\n${events.join("")}END:VCALENDAR` });

it("adds what is new, keeps it single on a second read, and names what it could not read", async () => {
  await loadIcal();
  let picked = file(ev("Cake", "20261224T100000"), ev("Games", "20261225T100000"));
  const toasts: string[] = [];
  const rt = new AppRuntime(parsePackage(JSON.parse(readFileSync("apps/party-timeline.utopia.json", "utf8"))), { steps: [] }, { toast: (m) => toasts.push(m), native: async (k) => (k === "pickFile" ? picked : undefined) });
  const read = async () => { await rt.onAction({ action: { name: "ics_read", surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context: {} } } as never); await new Promise((r) => setTimeout(r)); };
  const rows = () => (rt.data.steps as Row[]).map((r) => [r.what, r.time]);
  await read();
  expect(rows()).toEqual([["Cake", "2026-12-24"], ["Games", "2026-12-25"]]);
  expect(toasts.at(-1)).toContain("2");
  await read();
  expect(rows()).toHaveLength(2);
  picked = file(ev("Broken", "garbage"), ev("Dance", "20261226T100000"));
  await read();
  expect(rows()).toHaveLength(3);
  expect(toasts.at(-1)).toContain("Broken");
  picked = { name: "x.ics", text: "not a calendar" };
  await read();
  expect(rows()).toHaveLength(3);
  expect(toasts.at(-1)).not.toContain("Added");
});
