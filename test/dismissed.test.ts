// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { dismiss, forgetDismissed, undismissed } from "@utopia/device/dismissed";

const isDismissed = (kind: "suggestion" | "tip", id: string) => !undismissed(kind, [{ id }]).length;
afterEach(() => localStorage.clear());
describe("declined suggestions and used tips (T019, T050)", () => {
  it("a declined suggestion stays gone; tips are kept apart", () => {
    const list = [{ id: "a" }, { id: "b" }];
    dismiss("suggestion", "a"); dismiss("suggestion", "a");
    expect(undismissed("suggestion", list)).toEqual([{ id: "b" }]);
    expect(isDismissed("tip", "a")).toBe(false);
    dismiss("tip", "t1");
    expect(isDismissed("tip", "t1")).toBe(true);
  });
  it("forgetting one kind leaves the other; junk storage is harmless", () => {
    dismiss("suggestion", "a"); dismiss("tip", "t");
    forgetDismissed("suggestion");
    expect([isDismissed("suggestion", "a"), isDismissed("tip", "t")]).toEqual([false, true]);
    localStorage.setItem("utopia:dismissed", "{oops");
    expect(isDismissed("tip", "t")).toBe(false);
  });
});
