// @no-shell
// Feedback loop (ADR 0059): votes are an app's own data, carried by sync like any other.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compile } from "../scripts/lib/catalog";
import { lint, parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

const file = JSON.parse(readFileSync("apps/feature-votes.utopia.json", "utf8"));

describe("feature votes app", () => {
  it("is a valid local-first app: data only, no server, no permissions", () => {
    const pkg = parsePackage(file);
    expect(lint(compile(file))).toEqual([]);
    expect(pkg.utopia.permissions ?? []).toEqual([]);
    expect(JSON.stringify(file)).not.toMatch(/https?:\/\/(?!apps\.thetechcruise|utopia\.dev)/);
    expect(file.utopia.data.shares).toEqual(["features", "ballots"]); // what sync carries like any other data
  });
  it("a vote adds a ballot, a suggestion adds a feature, and both tally", async () => {
    const rt = new AppRuntime(compile(file), undefined, { toast: () => {} });
    const act = (name: string, context = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);
    const d = () => rt.data as { features: { title: string }[]; ballots: { title: string }[]; draft: { title: string } };
    await act("vote", { title: "Offline maps" });
    await act("vote", { title: "Offline maps" });
    rt.run([{ set: "/draft/title", to: "Dark calendar" } as never], {});
    await act("suggest");
    expect(rt.failures).toEqual([]);
    expect(d().ballots.map((b) => b.title)).toEqual(["Offline maps", "Offline maps"]);
    expect(d().features[0].title).toBe("Dark calendar");
    expect(d().draft.title).toBe("");
  });
});
