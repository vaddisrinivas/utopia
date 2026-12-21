// Every Utopia code works raw, as an https /open# link, inside a sentence, across a line break and before punctuation.
import { describe, expect, it } from "vitest";
import { asLink, findCode, needCode } from "../packages/runtime/session/findcode";
import { newShare, shareText } from "../packages/runtime/session/shared";
import { inviteLink } from "../packages/runtime/perms";

const inv = shareText(newShare("http://relay", "groceries"));
const codes: [string, string][] = [
  ["invite", inv],
  ["sync", `utopia-sync:${JSON.stringify({ relay: "google", code: "a b} c" })}`],
  ["share", `utopia-share:${JSON.stringify({ relay: "r", code: "c", app: "a", owner: "o" })}`],
  ["live", "utopia-live:https://r.example#ABCD-EFGH-JKMN"],
  ["workspace", "utopia-ws:eyJ2IjoxfQ-_x"],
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
it("workspace links come from perms", () => expect(findCode(`x ${inviteLink("w", "g", "11".repeat(32))}.`)?.kind).toBe("workspace"));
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
