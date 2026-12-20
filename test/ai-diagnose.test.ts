// Each diagnostic fires on a spec that has the gap and stays quiet on one that fixes it; hints read only the app itself.
import { describe, expect, it } from "vitest";
import { diagnose } from "../packages/ai/diagnose";

type A = Record<string, any>;
const screen = (id: string, n = 3): A => ({ version: "1.0", createSurface: { surfaceId: id, catalogId: "https://utopia.dev/catalog/v1", dataModel: {}, components: Array.from({ length: n }, (_, i) => ({ id: i ? `c${i}` : "root", component: i ? "Text" : "Column", ...(i ? { text: "x" } : { children: ["c1"] }) })) } });
const app = (utopia: A = {}, messages: A[] = [screen("home")]): any => ({ name: "T", messages, utopia: { v: 1, id: "t", ...utopia } });
const codes = (p: unknown) => diagnose(p as never).map((d) => d.code);

describe("diagnose", () => {
  it("D-relation: two unlinked lists, quiet once a relation is declared", () => {
    const lists = { owners: { id: "id", name: "text" }, pets: { id: "id", owner: "id" } };
    expect(codes(app({ lists }))).toContain("D-relation");
    expect(codes(app({ lists, model: { pets: { relations: { owner: { to: "owners", kind: "one-to-many", onDelete: "block" } } } } }))).not.toContain("D-relation");
  });
  it("D-onelist: a text field that names another kind of thing", () => {
    expect(codes(app({ lists: { fields: { id: "id", name: "text", crop: "text" } } }))).toContain("D-onelist");
    const ok = { crops: { id: "id", name: "text" }, fields: { id: "id", name: "text", crop: "id" } };
    expect(codes(app({ lists: ok, model: { fields: { relations: { crop: { to: "crops", kind: "one-to-many", onDelete: "block" } } } } }))).not.toContain("D-onelist");
  });
  it("D-state: a status field with no states", () => {
    const lists = { jobs: { id: "id", status: "text" } };
    expect(codes(app({ lists }))).toContain("D-state");
    expect(codes(app({ lists, model: { jobs: { states: { field: "status", start: "open", moves: { open: { done: [] }, done: { open: [] } } } } } }))).not.toContain("D-state");
  });
  it("D-schedule: due dates with nothing running, quiet with a schedule", () => {
    const lists = { bills: { id: "id", due: "date" } };
    expect(codes(app({ lists }))).toContain("D-schedule");
    expect(codes(app({ lists, schedule: [{ run: "digest", rrule: "FREQ=DAILY" }] }))).not.toContain("D-schedule");
  });
  it("D-calc: totals in labels with no calculation", () => {
    const lists = { items: { id: "id", price: "number" } };
    expect(codes(app({ lists }))).toContain("D-calc");
    expect(codes(app({ lists, computed: { total: { "@call": "sum", args: { values: { "@path": "/items" }, field: "price" } } } }))).not.toContain("D-calc");
  });
  it("D-script: a script op", () => {
    expect(codes(app({ actions: { go1: [{ script: "return 1", into: "/x" }] } }))).toContain("D-script");
    expect(codes(app({ actions: { go1: [{ set: "/x", to: 1 }] } }))).not.toContain("D-script");
  });
  it("D-game: game words without a Game component", () => {
    const msg = screen("home"); msg.createSurface.components[1].text = "Score and lives";
    expect(codes(app({}, [msg]))).toContain("D-game");
    msg.createSurface.components.push({ id: "g", component: "Game", game: {} });
    expect(codes(app({}, [msg]))).not.toContain("D-game");
  });
  it("D-share: team words without shares or a session", () => {
    const msg = screen("home"); msg.createSurface.components[1].text = "Shared with the family";
    expect(codes(app({}, [msg]))).toContain("D-share");
    expect(codes(app({ shares: ["x"] }, [msg]))).not.toContain("D-share");
  });
  it("D-empty and D-unreachable", () => {
    expect(codes(app({}, [screen("home"), screen("two", 1)]))).toEqual(expect.arrayContaining(["D-empty", "D-unreachable"]));
    expect(codes(app({ actions: { open: [{ go: "two" }] } }, [screen("home"), screen("two", 4)]))).not.toContain("D-unreachable");
  });
  it("a plain finished app has no hints", () => {
    expect(codes(app({ lists: { notes: { id: "id", text: "text" } } }))).toEqual([]);
  });
});
