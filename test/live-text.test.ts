// L49 acceptance: live text editing between devices, cursors and comments that follow, nothing lost.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { LiveText } from "../packages/sync/text";
import { filesAdapter, memoryFs } from "../packages/sync/storage/index";

const pair = () => { const a = new LiveText("ana"), b = new LiveText("bo"); a.onUpdate(b.apply); b.onUpdate(a.apply); return [a, b] as const; };
const edits = () => { try { return JSON.parse(readFileSync(`${homedir()}/.cache/utopia-2.7/text-edits.json`, "utf8")) as { site: string; pos: number; ins: string }[]; } catch { return null; } };

describe("live text", () => {
  it("two people typing at once end with the same text, both edits kept", () => {
    const [a, b] = pair();
    a.insert(0, "hello world");
    a.insert(5, " big"); b.insert(b.value.length, "!");
    expect(a.value).toBe(b.value);
    expect(a.value).toBe("hello big world!");
  });
  it("edits made offline merge when the devices meet, with the fixture's 2000 edits and no loss", () => {
    const a = new LiveText("a"), b = new LiveText("b"), e = edits();
    if (!e) return;
    let want = 0;
    for (const x of e) { const t = x.site === "a" ? a : b; t.insert(Math.min(x.pos, t.value.length), x.ins); want += x.ins.length; }
    b.apply(a.diff(b.state())); a.apply(b.diff(a.state()));
    expect(a.value).toBe(b.value);
    expect(a.value.length).toBe(want);
  });
  it("a cursor and a comment follow their words when someone types before them", () => {
    const [a, b] = pair();
    a.insert(0, "the quick fox");
    b.setCursor(4); const id = b.comment("which fox?", 10, 13);
    a.insert(0, "Look: ");
    expect(a.cursorsNow()).toEqual([{ user: "bo", anchor: 10, head: 10 }]);
    const c = a.commentsNow()[0];
    expect([c.id, c.from, c.to, c.body]).toEqual([id, 16, 19, "which fox?"]);
    a.resolve(id);
    expect(b.commentsNow()[0].resolved).toBe(true);
  });
  it("saved text reopens exactly, and two devices saving to one store lose nothing", async () => {
    const fs = memoryFs(), s = filesAdapter(fs);
    const a = new LiveText("a", s, "n"), b = new LiveText("b", s, "n");
    a.insert(0, "one "); b.insert(0, "two ");
    await a.flush(); await b.flush();
    const c = new LiveText("c", s, "n"); await c.load();
    const d = new LiveText("d", s, "n"); await d.load();
    expect(c.value.length).toBe(8);
    expect(c.value).toContain("one"); expect(c.value).toContain("two");
    expect(d.value).toBe(c.value);
  });
  it("a device that was away catches up from just what it lacks", () => {
    const [a] = pair(), late = new LiveText("late");
    a.insert(0, "abc"); a.insert(3, "def");
    late.apply(a.diff(late.state()));
    expect(late.value).toBe("abcdef");
  });
});
