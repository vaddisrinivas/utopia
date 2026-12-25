// @no-shell
import { describe, expect, it } from "vitest";
import { accept, ask, decline } from "@utopia/sync/requests";

const base = { title: "Dinner", time: "7pm" };
const mk = (change: Record<string, unknown>) => ask({ id: "r1", app: "plans", record: "a", from: "sam", at: 1, base, change });
describe("recipient requests", () => {
  it("keeps only fields that differ and refuses an empty ask", () => {
    expect(mk({ title: "Dinner", time: "8pm" }).change).toEqual({ time: "8pm" });
    expect(() => mk({ title: "Dinner" })).toThrow();
  });
  it("accept applies the change and leaves other fields", () => {
    const r = accept(mk({ time: "8pm" }), { ...base, place: "Home" });
    expect(r.record).toEqual({ title: "Dinner", time: "8pm", place: "Home" });
    expect(r.request.status).toBe("accepted");
  });
  it("accept never overwrites a newer edit", () => {
    const cur = { ...base, time: "6pm" };
    const r = accept(mk({ time: "8pm" }), cur);
    expect(r.request.status).toBe("conflict");
    expect(r.clashes).toEqual(["time"]);
    expect(r.record).toEqual(cur);
  });
  it("null deletes a field; decline keeps the record untouched", () => {
    expect(accept(mk({ time: null }), base).record).toEqual({ title: "Dinner" });
    expect(decline(mk({ time: "8pm" })).status).toBe("declined");
  });
});
