// A language's words arrive after start-up (their own chunk): an app localized before that must show them once they are in.
// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { setLang } from "../src/shell/strings";
import { localize } from "../src/shell/strings/localize";
import { LANGUAGES, loadWords } from "../src/shell/strings/tables";

describe("localize and late words", () => {
  it("is not stuck in English after the words arrive", async () => {
    await loadWords("hi");
    const words = LANGUAGES.hi[2] as Record<string, string>, today = words.Today!;
    const app = { name: "Today", messages: [], utopia: { id: "x" } } as never;
    delete words.Today; // not in yet
    expect(localize(app, "hi").name).toBe("Today");
    words.Today = today;
    setLang("hi"); // what tells the screens to redraw
    expect(localize(app, "hi").name).toBe(today);
  });
});
