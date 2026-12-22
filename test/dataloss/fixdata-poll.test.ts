// 2.8.7 FIXDATA (HUNT-A H2): an edit made while a shared app's round is on the network stays, and goes out on the next one.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fresh } from "./env";
import { parsePackage } from "@utopia/runtime/package";
import { joinShare, newShare, shareText, syncShare } from "@utopia/runtime/session/shared";

const { library } = await import("@utopia/device/device");
library.syncSoon = (() => undefined) as never;

describe("shared app poll", () => {
  let relay = "", server: { close(): void };
  beforeAll(async () => {
    process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-fixdata-"));
    // @ts-expect-error tsx-only script path
    const { relay: r } = await import("../../scripts/relay.mts");
    await new Promise<void>((ok) => r.listen(0, ok));
    relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
    server = r;
  });
  afterAll(() => server.close());

  it("keeps an item added mid-round and sends it next time", async () => {
    fresh();
    library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
    library.save("habits", { habits: [{ id: "a", name: "Run" }] });
    const share = newShare(relay, "habits");
    library.setShare("habits", share);
    await library.syncShared("habits");
    const round = library.syncShared("habits");
    library.save("habits", { habits: [{ id: "b", name: "Read" }, { id: "a", name: "Run" }] });
    await round;
    const ids = () => (library.data("habits")!.habits as { id: string }[]).map((h) => h.id).sort();
    expect(ids()).toEqual(["a", "b"]);
    await library.syncShared("habits");
    const other = await syncShare(joinShare(shareText(share)), {}, { order: ["habits"], apps: {}, data: {}, signers: {} });
    expect(((other.data!.habits as { habits: { id: string }[] }).habits).map((h) => h.id).sort()).toEqual(["a", "b"]);
  });
});
