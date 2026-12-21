// One link grammar (LNK-C): every code kind is the same code raw, on https /open# and on https /join#, and the shell reads each back.
import { describe, expect, it } from "vitest";
import { asLink, findCode } from "@utopia/runtime/session/findcode";
import { newShare, shareText } from "@utopia/runtime/session/shared";
import { codeOf, inviteIn, linkProblem } from "@utopia/runtime/onebox";

const kinds: [string, string][] = [
  ["invite", shareText(newShare("http://relay", "groceries"))],
  ["share", `utopia-share:${JSON.stringify({ relay: "r", code: "c", app: "a", owner: "o" })}`],
  ["sync", `utopia-sync:${JSON.stringify({ relay: "google", code: "ABCD-EFGH" })}`],
  ["live", "utopia-live:https://r.example#ABCD-EFGH-JKMN"],
  ["workspace", "utopia-ws:eyJ2IjoxfQ-_x"],
];
describe.each(kinds)("%s", (kind, code) => {
  it.each(["open", "join"])("round-trips on /%s#", (path) => {
    const link = asLink(code, "apps.example.com").replace("/open#", `/${path}#`);
    expect(findCode(`Open ${link}.`)).toMatchObject({ kind, code, link: true });
    expect(inviteIn(link)).toBe(code);
    expect(linkProblem(link)).toBeNull();
  });
});
it("the one box reads the https sync and live forms", () => {
  expect(codeOf(asLink(kinds[2][1], "apps.example.com"))).toBe("sync");
  expect(codeOf(asLink(kinds[3][1], "apps.example.com"))).toBe("live");
});
