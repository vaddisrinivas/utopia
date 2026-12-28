// TickTick backup CSV → task rows. The file opens with a few lines about the export (Date, Version, Status: 0 Normal 1 Completed 2 Archived), then the header row
// ("Folder Name","List Name","Title","Kind","Tags","Content","Is Check list","Start Date","Due Date","Reminder","Repeat","Priority","Status","Created Time","Completed Time",…,"taskId","parentId").
// Mapped: title, notes (content), checklist (▫ open / ▪ done lines), labels (tags), due, start, rule (RRULE, plus `repeat` when it is a plain day/week/month/year), priority (1 highest, as quick add), done, list, folder, parent.
// Every column of the row stays in `$raw`, so nothing the file said is lost.
import { wall } from "@utopia/blocks/calendar";
import { parseCsv } from "@utopia/blocks/csvText";
import type { ImportRow } from "./formats";

const PRIORITY: Record<string, number> = { "5": 1, "3": 2, "1": 3 }; // TickTick: 5 high, 3 medium, 1 low, 0 none
const EVERY: Record<string, string> = { DAILY: "day", WEEKLY: "week", MONTHLY: "month", YEARLY: "year" };

/** The tasks of a TickTick CSV backup. */
export function parseTickTick(text: string): ImportRow[] {
  const all = parseCsv(text.replace(/^﻿/, ""));
  const at = all.findIndex((r) => r.includes("Title") && (r.includes("List Name") || r.includes("Folder Name") || r.includes("Content")));
  if (at < 0) return [];
  const head = all[at].map((h) => h.trim());
  return all.slice(at + 1).filter((r) => r.some((c) => c.trim())).flatMap((cells) => {
    const c: Record<string, string> = Object.fromEntries(head.flatMap((h, i) => (h && (cells[i] ?? "") !== "" ? [[h, cells[i]]] : [])));
    if (!c.Title && !c.Content) return [];
    const row: ImportRow = { title: c.Title ?? "" };
    if (c.taskId) row.externalId = c.taskId;
    const lines = (c.Content ?? "").split(/\r?\n/), box = /^([▫▪])\s?/;
    if (c["Is Check list"] === "Y" || lines.some((l) => box.test(l))) {
      const items = lines.filter((l) => box.test(l)).map((l) => ({ title: l.replace(box, ""), done: l.startsWith("▪") }));
      if (items.length) row.checklist = items;
      const rest = lines.filter((l) => !box.test(l)).join("\n").trim();
      if (rest) row.notes = rest;
    } else if (c.Content) row.notes = c.Content;
    const tags = (c.Tags ?? "").split(/\s*,\s*/).filter(Boolean);
    if (tags.length) row.labels = tags;
    // an all-day date is written as a moment (+0000): the day it is in the task's own zone, else the day as written
    const day = (v: string) => {
      if (c["Is All Day"] !== "true") return v;
      try { if (c.Timezone) return wall(Date.parse(v.replace(/([+-]\d\d)(\d\d)$/, "$1:$2")), c.Timezone).date; } catch { /* unreadable */ }
      return v.slice(0, 10);
    };
    if (c["Due Date"]) row.due = day(c["Due Date"]);
    if (c["Start Date"]) row.start = day(c["Start Date"]);
    const rule = (c.Repeat ?? "").replace(/^(?:RRULE|ERULE):/i, "").split("\n")[0].trim();
    if (rule) { row.rule = rule; const f = /^FREQ=(\w+)(?:;INTERVAL=1)?$/.exec(rule); if (f && EVERY[f[1]]) row.repeat = EVERY[f[1]]; }
    if (PRIORITY[c.Priority]) row.priority = PRIORITY[c.Priority];
    row.done = c.Status === "1";
    if (c.Status === "2") row.archived = true, row.done = "Completed Time" in c; // archived after it was finished (an empty cell is left out of `c`)
    if (c["List Name"]) row.list = c["List Name"];
    if (c["Folder Name"]) row.folder = c["Folder Name"];
    if (c["Created Time"]) row.created = c["Created Time"];
    if (c["Completed Time"]) row.completed = c["Completed Time"];
    if (c.parentId) row.parent = c.parentId;
    row.$raw = c;
    return [row];
  });
}
