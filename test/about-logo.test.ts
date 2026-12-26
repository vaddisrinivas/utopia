// @vitest-environment jsdom
// About's logo is a path on the site that serves the web app: on a phone nothing serves it, so none is listed rather than one that can't load.
import { Platform } from "react-native";
import { describe, expect, it, vi } from "vitest";

const reads: Record<string, (p?: object) => unknown> = {};
vi.mock("expo-router", () => ({ router: {} }));
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "web" } }));
vi.mock("../src/shell/capabilities", () => ({ ops: vi.fn(), system: vi.fn(), provide: (n: string, _a: string, read: (p?: object) => unknown) => void (reads[n] = read) }));
await import("../src/shell/sys/sections");

const logo = (os: string) => { (Platform as { OS: string }).OS = os; return (reads.sections({ group: "about" }) as { logo: unknown[] }).logo; };

describe("the logo in About & help", () => {
  it("is shown on the web and left out on a phone", () => {
    expect(logo("web")).toEqual([{ url: expect.stringMatching(/^\/brand\/logo-write(-dark)?\.svg$/) }]);
    expect(logo("android")).toEqual([]);
    expect(logo("ios")).toEqual([]);
  });
});
