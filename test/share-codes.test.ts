// Share codes over a real loopback relay.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findCode } from "@utopia/runtime/session/findcode";
import { codeOf } from "@utopia/runtime/onebox";
import { roomOf } from "@utopia/sync/live";
import { putShort, shortLink, shortMail, shortOf, showShort, takeShort } from "@utopia/sync/shortcode";

let relay = "";
let server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-mx-"));
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());

describe("share codes", () => {
  it("a new code is 10 symbols, is found wherever it is typed or linked, and opens once", async () => {
    const code = await putShort(shortMail(relay), ["invite-a"]);
    expect(code).toHaveLength(10);
    const shown = showShort(code), link = shortLink("d.test", code);
    expect(shown).toMatch(/^.{5}-.{5}$/);
    expect(shortOf(link)).toBe(code);
    expect([codeOf(shown), codeOf(link)]).toEqual(["code", "code"]);
    expect(findCode(`use ${shown} today`)).toMatchObject({ kind: "invite", code: shown });
    expect(await takeShort(shortMail(relay), shown.toLowerCase())).toEqual(["invite-a"]);
    await expect(takeShort(shortMail(relay), shown)).rejects.toThrow(/No share is waiting/);
  });
  it("the room of a new code is not a plain hash of the code", async () => {
    const code = await putShort(shortMail(relay), ["invite-b"]);
    const r = await fetch(`${relay}/signal/${roomOf(`short/${code}`)}/h?after=0`);
    expect(r.status).toBe(404);
  });
  it("an 8-symbol code from an older Utopia is no code any more: the sentence says what one looks like", async () => {
    await expect(takeShort(shortMail(relay), "ABCD-EFGH")).rejects.toThrow(/it is 10 letters and numbers/);
  });
});
