// Quick add: one line becomes the fields a list has (dates by chrono-node; tags, people, priority, amounts and repeats by a few marks).
import { describe, expect, it } from "vitest";
import { parseText, parseQuick } from "../packages/device/quickadd";
import { utopiaFunctions as U } from "../packages/runtime/functions";

const now = new Date(2026, 11, 14, 9, 0); // Monday 14 December 2026, 09:00

describe("quick add", () => {
  it("finds the date, time, tag, priority and person in a sentence", () => {
    expect(parseQuick("dinner with Sam fri 7pm #home !2", now)).toEqual({ title: "dinner with Sam", date: "2026-12-18", time: "19:00", tags: ["home"], priority: 2 });
    expect(parseQuick("call @mum tomorrow", now)).toEqual({ title: "call", date: "2026-12-15", people: ["mum"] });
    expect(parseQuick("standup at 9am to 9:30am", now)).toMatchObject({ title: "standup", time: "09:00", mins: 30 });
  });
  it("reads amounts with a symbol, a code or cents, and leaves times alone", () => {
    expect(parseQuick("coffee 4.50", now)).toEqual({ title: "coffee", amount: "4.50" });
    expect(parseQuick("lunch $1,200.50 yesterday", now)).toMatchObject({ title: "lunch", amount: "1200.50", currency: "USD", date: "2026-12-13" });
    expect(parseQuick("taxi 25 EUR", now)).toMatchObject({ title: "taxi", amount: "25", currency: "EUR" });
    expect(parseQuick("meet 7pm", now)).toEqual({ title: "meet", date: "2026-12-14", time: "19:00" });
  });
  it("reads repeats as an RRULE and the old repeat word", () => {
    expect(parseQuick("water plants every 2 weeks", now)).toMatchObject({ title: "water plants", rule: "FREQ=WEEKLY;INTERVAL=2", repeat: "FREQ=WEEKLY;INTERVAL=2", date: "2026-12-14" });
    expect(parseQuick("pay rent monthly", now)).toMatchObject({ title: "pay rent", rule: "FREQ=MONTHLY", repeat: "month" });
    expect(parseQuick("gym every mon, thu 6pm", now)).toMatchObject({ title: "gym", rule: "FREQ=WEEKLY;BYDAY=MO,TH", time: "18:00", date: "2026-12-14" });
  });
  it("fills only the fields the list has, by name or a near name", () => {
    expect(parseText("dinner with Sam fri 7pm #home coffee 4.50", ["name", "due", "labels", "price"], now)).toEqual({ name: "dinner with Sam coffee", due: "2026-12-18", labels: ["home"], price: "4.50" });
    expect(parseText("buy milk tomorrow !1", { title: "text", priority: "number" }, now)).toEqual({ title: "buy milk", priority: 1 });
    expect(parseText("buy milk", ["title", "notes"], now)).toEqual({ title: "buy milk" });
  });
  it("reads other languages with the device's locale and works as a formula", () => {
    expect(parseText("Abendessen morgen 19 Uhr", ["title", "date", "time"], now, "de-DE")).toEqual({ title: "Abendessen", date: "2026-12-15", time: "19:00" });
    expect(U.parseText.run({ text: "x #a", fields: ["title", "tags"] }, {} as never)).toEqual({ title: "x", tags: ["a"] });
    expect(parseText("", ["title"], now)).toEqual({});
  });
});
