// What parseQuick() reads out of one typed line today, every branch.
import { beforeAll, describe, expect, it } from "vitest";
import { parseQuick, warmQuick } from "@utopia/util/quickadd";

const NOW = new Date(2026, 11, 23, 10, 0); // a Wednesday
const q = (line: string, lang?: string, holds?: (part: string) => boolean) => parseQuick(line, NOW, lang, holds);
const not = (...parts: string[]) => (p: string) => !parts.includes(p);

describe("parseQuick before the date parser is here", () => {
  it("keeps the date words in the title", () => expect(q("lunch tomorrow")).toEqual({ title: "lunch tomorrow" }));
});

describe("parseQuick", () => {
  beforeAll(async () => { warmQuick(); await new Promise<void>((done) => { const wait = () => (q("x tomorrow").date ? done() : setTimeout(wait, 20)); wait(); }); }, 120_000);

  it.each<[string, string, Record<string, unknown>, string?, ((p: string) => boolean)?]>([
    ["nothing to read", "  buy   milk  ", { title: "buy milk" }],
    ["an empty line", "", {}],
    ["tags, people, priority", "call @sam.k about #home/x !2", { title: "call about", tags: ["home/x"], people: ["sam.k"], priority: 2 }],
    ["only marks", "#a @b !1", { tags: ["a"], people: ["b"], priority: 1 }],
    ["marks with no place stay", "call @sam #home !2", { title: "call @sam #home !2" }, "en", not("tags", "people", "priority")],
    ["every day", "water every day", { title: "water", rule: "FREQ=DAILY", repeat: "day", date: "2026-12-23" }],
    ["every 2 weeks", "pay every 2 weeks", { title: "pay", rule: "FREQ=WEEKLY;INTERVAL=2", repeat: "FREQ=WEEKLY;INTERVAL=2", date: "2026-12-23" }],
    ["every 1 month", "pay every 1 month", { title: "pay", rule: "FREQ=MONTHLY", repeat: "month", date: "2026-12-23" }],
    ["every year", "tax every year", { title: "tax", rule: "FREQ=YEARLY", repeat: "year", date: "2026-12-23" }],
    ["listed weekdays, the first one dates it", "gym every mon, thu and mon", { title: "gym", rule: "FREQ=WEEKLY;BYDAY=MO,TH", repeat: "FREQ=WEEKLY;BYDAY=MO,TH", date: "2026-12-24" }],
    ["a Sunday", "gym every sunday", { title: "gym", rule: "FREQ=WEEKLY;BYDAY=SU", repeat: "FREQ=WEEKLY;BYDAY=SU", date: "2026-12-27" }],
    ["today counts", "gym every wed", { title: "gym", rule: "FREQ=WEEKLY;BYDAY=WE", repeat: "FREQ=WEEKLY;BYDAY=WE", date: "2026-12-23" }],
    ["one word", "rent monthly", { title: "rent", rule: "FREQ=MONTHLY", repeat: "month", date: "2026-12-23" }],
    ["annually", "fee annually", { title: "fee", rule: "FREQ=YEARLY", repeat: "year", date: "2026-12-23" }],
    ["a repeat with no place stays in the title, and still dates the line", "gym every monday", { title: "gym every monday", date: "2026-12-28" }, "en", not("rule", "repeat")],
    ["a repeat with only one of its places", "rent monthly", { title: "rent", rule: "FREQ=MONTHLY", repeat: "month", date: "2026-12-23" }, "en", not("rule")],
    ["a date", "lunch tomorrow", { title: "lunch", date: "2026-12-24" }],
    ["a date and time", "dinner friday 7pm", { title: "dinner", date: "2026-12-25", time: "19:00" }],
    ["a span", "meet friday 7pm to 8:30pm", { title: "meet", date: "2026-12-25", time: "19:00", mins: 90 }],
    ["a word left hanging goes", "report due friday", { title: "report", date: "2026-12-25" }],
    ["a time with no place keeps the words", "dinner friday 7pm", { title: "dinner friday 7pm", date: "2026-12-25", time: "19:00" }, "en", not("time")],
    ["a span with no place for its length", "meet friday 7pm to 8pm", { title: "meet friday 7pm to 8pm", date: "2026-12-25", time: "19:00", mins: 60 }, "en", not("mins")],
    ["no place for a date", "lunch tomorrow", { title: "lunch tomorrow" }, "en", not("date")],
    ["another language", "essen morgen", { title: "essen", date: "2026-12-24" }, "de"],
    ["a language nobody has", "lunch tomorrow", { title: "lunch", date: "2026-12-24" }, "xx"],
    ["a symbol", "coffee $4.50", { title: "coffee", amount: "4.50", currency: "USD" }],
    ["a code", "taxi 12 eur", { title: "taxi", amount: "12", currency: "EUR" }],
    ["bare cents", "bread 3.20", { title: "bread", amount: "3.20" }],
    ["a price is no time", "coffee $4.50 tomorrow", { title: "coffee", amount: "4.50", currency: "USD", date: "2026-12-24" }],
    ["a code with no currency place stays", "taxi 12 eur", { title: "taxi eur", amount: "12" }, "en", not("currency")],
    ["no place for an amount", "coffee $4.50", { title: "coffee $4.50" }, "en", not("amount")],
  ])("%s", (_, line, out, lang, holds) => expect(q(line, lang, holds)).toEqual(out));

  it("days without a time, and a language the date parser lacks", () => {
    expect([q("trip friday to sunday", "en", not("$end")), q("lunch tomorrow", "ar")]).toMatchInlineSnapshot(`
      [
        {
          "date": "2026-12-25",
          "title": "trip friday to sunday",
        },
        {
          "title": "lunch tomorrow",
        },
      ]
    `);
  });

  it("a number that is none in the person's language stays in the title", () => {
    expect([q("x $1,2,3.4.5"), q("x $1.234,50", "de")]).toMatchInlineSnapshot(`
      [
        {
          "title": "x $1,2,3.4.5",
        },
        {
          "amount": "1234.50",
          "currency": "USD",
          "title": "x",
        },
      ]
    `);
  });

  it("defaults: now, English, every part", () => expect(parseQuick("a #b")).toEqual({ title: "a", tags: ["b"] }));
});
