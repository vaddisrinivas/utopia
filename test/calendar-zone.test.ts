// A made-up time zone is refused in plain words, and nothing is saved.
import { expect, it } from "vitest";
import { open, shipped } from "./support/families";

const save = async (tz: string) => {
  const a = open(shipped("planner-event-calendar"));
  const before = a.rows("events").length;
  await a.set("/draft/title", "Call"); await a.set("/draft/date", "2027-01-05"); await a.set("/draft/tz", tz); await a.act("save");
  return { added: a.rows("events").length - before, said: a.said.join(" | ") };
};

it("Mars/Olympus is not saved", async () => {
  const r = await save("Mars/Olympus");
  expect(r.added).toBe(0);
  expect(r.said).toContain("is not a time zone");
});

it.each(["", "Asia/Kolkata", "UTC"])("zone %j saves", async (tz) => expect((await save(tz)).added).toBe(1));
