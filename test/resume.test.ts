// Resume, park-with-a-note and "since you were away" (resume.ts).
import { beforeEach, expect, it, vi } from "vitest";
import { AWAY, awayOf, endResume, hideAway, parked, restorable, resumeOf, saveResume, visited } from "../packages/device/resume";

beforeEach(() => {
  const m = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
});

it("keeps where you were only when you were deeper than the first screen; coming back to the first forgets it", () => {
  saveResume("notes", ["home"], undefined, 1);
  expect(resumeOf("notes")).toBeNull();
  saveResume("notes", ["home", "edit"], undefined, 2);
  expect(resumeOf("notes")).toEqual({ stack: ["home", "edit"], at: 2 });
  expect(parked()).toEqual([]);
  saveResume("notes", ["home"], undefined, 3);
  expect(resumeOf("notes")).toBeNull();
});

it("parking keeps a note and lists the app; it stays parked while deeper, and ending it unparks", () => {
  saveResume("recipes", ["home", "cook"], "buy saffron first", 5);
  saveResume("plants", ["home"], "water Friday", 6); // a note is kept even on the first screen
  expect(parked()).toEqual([{ app: "plants", note: "water Friday", at: 6 }, { app: "recipes", note: "buy saffron first", at: 5 }]);
  saveResume("recipes", ["home", "cook", "step"], undefined, 7); // moved on inside: still parked, the note kept
  expect(resumeOf("recipes")).toMatchObject({ parked: true, note: "buy saffron first", stack: ["home", "cook", "step"] });
  saveResume("plants", ["home"], undefined, 8); // leaving right after parking does not undo it
  expect(parked().map((p) => p.app)).toContain("plants");
  saveResume("plants", ["home"], undefined, 60_000); // coming back later and leaving on the first screen does
  expect(parked().map((p) => p.app)).toEqual(["recipes"]);
  saveResume("plants", ["home"], "water Friday", 61_000);
  endResume("recipes");
  expect(parked().map((p) => p.app)).toEqual(["plants"]);
});

it("restores only screens the app still has", () => {
  const r = { stack: ["home", "old", "edit"], at: 1 };
  expect(restorable(r, ["home", "edit"])).toEqual(["home", "edit"]);
  expect(restorable(r, ["main", "edit"])).toEqual([]); // its first screen is gone: start fresh
  expect(restorable(null, ["home"])).toEqual([]);
});

it("since you were away: only after a long absence, only when something happened, and hideable until the next one", () => {
  const t0 = 1_000_000, inbox = [{ at: t0 + 10 }, { at: t0 + 20, info: true }, { at: t0 - 5 }], changed = (since: number) => (since === t0 ? ["notes"] : []);
  expect(awayOf({ inbox, changed }, t0 + AWAY)).toBeNull(); // never recorded a visit
  visited(t0);
  expect(awayOf({ inbox, changed }, t0 + AWAY - 1)).toBeNull(); // not away long enough
  const a = awayOf({ inbox, changed }, t0 + AWAY)!;
  expect(a).toMatchObject({ inbox: 1, changed: ["notes"], parked: 0 }); // the info note and the older one do not count
  hideAway(a);
  expect(awayOf({ inbox, changed }, t0 + AWAY)).toBeNull();
  visited(t0 + 2 * AWAY);
  expect(awayOf({ inbox: [], changed: () => [] }, t0 + 4 * AWAY)).toBeNull(); // nothing happened: no card
});
