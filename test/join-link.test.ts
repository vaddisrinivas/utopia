// @no-shell
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { make } from "@utopia/runtime/session/invite";
import { joinShare } from "@utopia/runtime/session/shared";
import { UserError } from "@utopia/util/say";
import { inviteIn, linkProblem } from "@utopia/runtime/onebox";

describe("invite links from chat apps", () => {
  it("the code is the fragment on /join and /open", () => {
    const code = "utopia-invite:ABCD-EFGH~xyz";
    expect(inviteIn(`https://apps.thetechcruise.com/join#${code}`)).toBe(code);
    expect(inviteIn(`https://apps.thetechcruise.com/open#${code}`)).toBe(code);
    expect(inviteIn("https://x.test/open#zAbc")).toBe("https://x.test/open#zAbc");
  });
  it("the build serves the app shell at /join and /open as real files", () => {
    const d = mkdtempSync(join(tmpdir(), "join-"));
    writeFileSync(join(d, "index.html"), "<html><head><title>Utopia</title></head><body>shell</body></html>");
    execFileSync("node", ["scripts/pages.mjs", d]);
    for (const r of ["join", "open"]) expect(readFileSync(join(d, `${r}.html`), "utf8")).toContain("<body>shell</body>");
  });
  const J = "https://apps.thetechcruise.com/join";
  const mk = (o: object) => make({ secret: "11".repeat(32), session: "o.c", app: "a", role: "viewer", transport: "eventual", ...o }).text;
  it("an invite with no relay says so and what to do", () => {
    const text = mk({});
    expect(linkProblem(`${J}#${text}`)).toBeNull();
    let e: unknown; try { joinShare(inviteIn(`${J}#${text}`)); } catch (x) { e = x; }
    expect(e).toBeInstanceOf(UserError);
    expect((e as Error).message).toBe("This invite has no relay: ask the sender to set one in People");
  });
  it("a garbage fragment says no Utopia code was found, with the next step", () => {
    const e = linkProblem(`${J}#hello-world`);
    expect(e).toBeInstanceOf(UserError);
    expect(e!.message).toMatch(/^Couldn't find a Utopia link or app code.*ask the sender for a new one/);
  });
  it("an empty fragment says the link needs its code", () => {
    for (const u of [J, `${J}#`, `${J}/`]) expect(linkProblem(u)!.message).toMatch(/^This link needs its code: ask the sender to send the whole link again/);
  });
});
