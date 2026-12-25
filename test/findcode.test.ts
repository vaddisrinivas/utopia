// Every Utopia code works raw, as an https /open# link, inside a sentence, across a line break and before punctuation.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { openHash } from "@utopia/device/link";
import { parsePackage } from "@utopia/runtime/package";
import { asLink, findCode, needCode } from "../packages/runtime/session/findcode";
import { newShare, shareText } from "../packages/runtime/session/shared";

const inv = shareText(newShare("http://relay", "groceries"));
const codes: [string, string][] = [
  ["invite", inv],
  ["sync", `utopia-sync:${JSON.stringify({ relay: "google", code: "a b} c" })}`],
  ["share", `utopia-share:${JSON.stringify({ relay: "r", code: "c", app: "a", owner: "o" })}`],
  ["live", "utopia-live:https://r.example#ABCD-EFGH-JKMN"],
];
describe.each(codes)("%s", (kind, code) => {
  const wraps: [string, string][] = [
    ["raw", code], ["sentence", `Hi! Join me with ${code} when you can`], ["line break", `Join:\n${code}\nthanks`],
    ["trailing dot", `Here it is ${code}.`], ["parens", `(${code})`], ["zero-width", `see ${code.slice(0, 12)}​${code.slice(12)} ok`],
  ];
  it.each(wraps)("%s", (_, text) => expect(findCode(text)).toMatchObject({ kind, code, link: false }));
  if (kind !== "live") it("https form", () => {
    const f = findCode(`Open ${asLink(code, "apps.example.com")}.`)!;
    expect(f).toMatchObject({ kind, code, link: true });
  });
});
it("no code is an honest next step", () => {
  expect(findCode("hello there")).toBeNull();
  expect(() => needCode("hello there")).toThrow("couldn't find a Utopia link in that text");
});
it("the one box reads a code inside a sentence", async () => {
  const { codeOf } = await import("../packages/runtime/onebox");
  expect(codeOf(`Hey, join my list: ${inv}.`)).toBe("share");
  expect(codeOf(`pair here: ${codes[1][1]} thanks`)).toBe("sync");
  expect(codeOf("just words")).toBeNull();
});
it("an app's link is never mistaken for a short share code inside it", () => {
  const links = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).map((f) => `https://x.example/open${openHash(parsePackage(JSON.parse(readFileSync(`apps/${f}`, "utf8"))))}`);
  expect(links.length).toBeGreaterThan(100);
  expect(links.filter((l) => findCode(l))).toEqual([]);
}, 60_000);
it("a short code still counts in a sentence, in brackets and after the # of a link", () => {
  for (const t of ["use ABCDE-FGHJK today", "(ABCDE-FGHJK)", "https://x.example/open#ABCDE-FGHJK", "code:ABCDE-FGHJK."]) expect(findCode(t)?.kind, t).toBe("invite");
});
