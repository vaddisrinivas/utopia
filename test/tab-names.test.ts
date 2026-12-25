// The five names of the phone's tab bar share a 360 px screen: about 59 px each, one line. A longer word runs into its neighbour (measured in a browser, FIRSTRUN2).
import { describe, expect, it } from "vitest";
import { LANGUAGES, loadWords } from "../src/shell/strings/tables";

const KEYS = ["nav.home", "launch.search", "nav.inbox", "launch.discover", "settings.title"] as const;
const length = (s: string) => [...new Intl.Segmenter().segment(s)].length;

describe("tab bar names", () => {
  it.each(Object.keys(LANGUAGES))("%s: short enough for a tab", async (l) => {
    await loadWords(l);
    const table = LANGUAGES[l as keyof typeof LANGUAGES][1] as Record<string, string>;
    expect(KEYS.map((k) => table[k]).filter((v) => length(v) > 9)).toEqual([]);
  });
});
