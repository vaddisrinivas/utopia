// @no-shell
// Quick add: one line becomes the fields a list has (dates by chrono-node; tags, people, priority, amounts and repeats by a few marks).
import { beforeAll, describe, expect, it } from "vitest";
import { preloadLibs } from "@utopia/util/lazyLib";
import { parseText, parseQuick } from "@utopia/util/quickadd";
import { utopiaFunctions as U } from "@utopia/runtime/functions";

const now = new Date(2026, 11, 14, 9, 0); // Monday 14 December 2026, 09:00

beforeAll(() => preloadLibs()); // the date reader, which @no-shell leaves out

describe("quick add", () => {
  it("keeps tags and names whole in Indian languages (vowel signs are part of the word)", () => {
    for (const tag of ["खरीदारी", "కొనుగోలు", "ಖರೀದಿ", "खरेदी", "கொள்முதல்"]) expect(parseQuick(`milk #${tag} @${tag}`, now)).toEqual({ title: "milk", tags: [tag], people: [tag] });
  });
  it("finds the date, time, tag, priority and person in a sentence", () => {
    expect(parseQuick("dinner with Sam fri 7pm #home !2", now)).toEqual({ title: "dinner with Sam", date: "2026-12-18", time: "19:00", tags: ["home"], priority: 2 });
    expect(parseQuick("call @mum tomorrow", now)).toEqual({ title: "call", date: "2026-12-15", people: ["mum"] });
    expect(parseQuick("standup at 9am to 9:30am", now)).toMatchObject({ title: "standup", time: "09:00", mins: 30 });
  });
  it("a day in figures: points are day first, a slash follows the person's region, and nothing is guessed without one", () => {
    const day = (line: string, locale?: string) => { const { title, date, time } = parseQuick(line, now, locale); return [title, date, time]; };
    expect(day("Dentist 31.12. 9:30")).toEqual(["Dentist", "2026-12-31", "09:30"]);
    expect(day("Dentist 3.4.2027", "de-DE")).toEqual(["Dentist", "2027-04-03", undefined]);
    expect(day("Dentist on 1.2.")).toEqual(["Dentist", "2027-02-01", undefined]); // gone this year: the next one
    expect(day("Dentist 3/4/2027 9:30", "en-US")).toEqual(["Dentist", "2027-03-04", "09:30"]);
    for (const l of ["en-GB", "en-IN", "fr", "es-MX"]) expect(day("Dentist 3/4/2027", l), l).toEqual(["Dentist", "2027-04-03", undefined]);
    expect(day("Dentist 25/12/27", "en-US")).toEqual(["Dentist", "2027-12-25", undefined]);
    expect(day("Dentist 3/4/2027 at 5pm", "en")).toEqual(["Dentist 3/4/2027 at 5pm", undefined, undefined]);
    expect(day("Dentist 12/25/2027", "en")).toEqual(["Dentist", "2027-12-25", undefined]);
    expect(day("Read 45/99", "en-GB")).toEqual(["Read 45/99", undefined, undefined]);
    expect((U.parseText as unknown as { run(a: object, c: object): object }).run({ text: "Dentist 3/4/2027", fields: ["title", "due"] }, { locale: "en-GB" })).toEqual({ title: "Dentist", due: "2027-04-03" });
    expect(parseQuick("coffee 31.12", now)).toEqual({ title: "coffee", amount: "31.12" });
  });
  it("reads amounts with a symbol, a code or cents, and leaves times alone", () => {
    expect(parseQuick("coffee 4.50", now)).toEqual({ title: "coffee", amount: "4.50" });
    expect(parseQuick("lunch $1,200.50 yesterday", now)).toMatchObject({ title: "lunch", amount: "1200.50", currency: "USD", date: "2026-12-13" });
    expect(parseQuick("comic $4.50 tomorrow", now)).toEqual({ title: "comic", amount: "4.50", currency: "USD", date: "2026-12-15" });
    expect(parseQuick("taxi 25 EUR", now)).toMatchObject({ title: "taxi", amount: "25", currency: "EUR" });
    expect(parseQuick("meet 7pm", now)).toEqual({ title: "meet", date: "2026-12-14", time: "19:00" });
  });
  it("reads repeats as an RRULE and the old repeat word", () => {
    expect(parseQuick("water plants every 2 weeks", now)).toMatchObject({ title: "water plants", rule: "FREQ=WEEKLY;INTERVAL=2", repeat: "FREQ=WEEKLY;INTERVAL=2", date: "2026-12-14" });
    expect(parseQuick("pay rent monthly", now)).toMatchObject({ title: "pay rent", rule: "FREQ=MONTHLY", repeat: "month" });
    expect(parseQuick("gym every mon, thu 6pm", now)).toMatchObject({ title: "gym", rule: "FREQ=WEEKLY;BYDAY=MO,TH", time: "18:00", date: "2026-12-14" });
  });
  it("fills only the fields the list has, by name or a near name", () => {
    expect(parseText("dinner with Sam fri 7pm #home coffee 4.50", ["name", "due", "labels", "price"], now)).toEqual({ name: "dinner with Sam fri 7pm coffee", due: "2026-12-18", labels: ["home"], price: "4.50" });
    expect(parseText("buy milk tomorrow !1", { title: "text", priority: "number" }, now)).toEqual({ title: "buy milk tomorrow", priority: 1 });
    expect(parseText("buy milk", ["title", "notes"], now)).toEqual({ title: "buy milk" });
  });
  it("keeps every word that has no field of its own in the title", () => {
    for (const line of ["The Daily Show", "#Alive", "Tomorrow", "Milk 1.5 l", "The Things We Live For", "call every friend", "gym every mon, thu 6pm"]) expect(parseText(line, ["title"], now)).toEqual({ title: line });
    expect(parseText("Comic $4.50 tomorrow", ["title", "date"], now)).toEqual({ title: "Comic $4.50", date: "2026-12-15" });
    expect(parseText("taxi 25 EUR", ["title", "amount"], now)).toEqual({ title: "taxi EUR", amount: "25" });
    expect(parseText("Tomorrow", ["title", "date"], now)).toEqual({ title: "Tomorrow", date: "2026-12-15" });
    expect(parseText("trip dec 20 to dec 24", ["title", "date"], now)).toEqual({ title: "trip dec 20 to dec 24", date: "2026-12-20" });
    expect(parseText("pay rent every 2 weeks", ["title", "date"], now)).toEqual({ title: "pay rent every 2 weeks" });
  });
  it("takes no weekday out of a longer word", () => {
    for (const w of ["friend", "monument", "sunset", "wedding", "satellite"]) expect(parseText(`call every ${w}`, ["title", "date", "rule"], now)).toEqual({ title: `call every ${w}` });
    expect(parseText("gym every mon, thu 6pm", ["title", "date"], now)).toMatchObject({ title: "gym every mon, thu 6pm", date: "2026-12-14" });
    expect(parseQuick("gym every Monday and Thursdays again", now)).toMatchObject({ title: "gym again", rule: "FREQ=WEEKLY;BYDAY=MO,TH" });
  });
  it("puts a part only in a field of its kind, and a date in the first date field there is", () => {
    expect(parseText("Milk $4.50 tomorrow", { name: "text", price: "number", expires: "date" }, now)).toEqual({ name: "Milk", price: 4.5, expires: "2026-12-15" });
    expect(parseText("Vitamin D 7pm @Ann !1", { name: "text", time: "choice", who: "choice", priority: "choice" }, now)).toEqual({ name: "Vitamin D 7pm @Ann !1" });
    expect(parseText("Call @Ann @Bo", { name: "text", who: "text" }, now)).toEqual({ name: "Call", who: "Ann, Bo" });
  });
  it("keeps a small word that ends the sentence itself; one that led to a part goes with it", () => {
    expect(parseQuick("turn heating on #home", now)).toEqual({ title: "turn heating on", tags: ["home"] });
    expect(parseQuick("turn the heating on tomorrow", now)).toMatchObject({ title: "turn the heating on", date: "2026-12-15" });
    expect(parseQuick("Dentist on tomorrow", now)).toMatchObject({ title: "Dentist", date: "2026-12-15" });
    expect(parseQuick("lunch at 1pm", now)).toMatchObject({ title: "lunch", time: "13:00" });
  });
  it("reads other languages with the device's locale and works as a formula", () => {
    expect(parseText("Abendessen morgen 19 Uhr", ["title", "date", "time"], now, "de-DE")).toEqual({ title: "Abendessen", date: "2026-12-15", time: "19:00" });
    expect(U.parseText.run({ text: "x #a", fields: ["title", "tags"] }, {} as never)).toEqual({ title: "x", tags: ["a"] });
    expect(parseText("", ["title"], now)).toEqual({});
  });
});
it("reads an amount as the person's country writes it, not only their language", () => { for (const [locale, line] of [["es-MX", "rent $1,500"], ["es", "rent $1.500"], ["en", "rent $1,500"]]) expect(parseQuick(line, now, locale).amount).toBe("1500"); });
