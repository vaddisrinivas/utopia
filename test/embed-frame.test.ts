import { describe, expect, it } from "vitest";
import { embedFiles } from "@utopia/runtime/bridge";

// ADR 0107: an Embed frame is the static embed.html + embed.js, not a srcdoc, so the app's page policy never applies to it.
const files = embedFiles();

/** Runs embed.js against a stand-in window: what the frame posts to its parent, and what it inserts into its own page. */
function frame() {
  const listeners: ((e: { data: unknown; source: unknown }) => void)[] = [], sent: unknown[] = [], inserted: string[] = [], parent = { postMessage: (m: unknown) => void sent.push(m) }, win: Record<string, unknown> = {};
  const document = { body: { append: (n: string) => void inserted.push(n) }, createRange: () => ({ createContextualFragment: (h: string) => `fragment:${h}` }) };
  new Function("addEventListener", "parent", "document", "window", files["embed.js"])((_: string, f: never) => void listeners.push(f), parent, document, win);
  return { sent, inserted, parent, win: win as { utopia: { get(p: string): Promise<unknown> } }, hear: (data: unknown, source: unknown = parent) => listeners.forEach((f) => f({ data, source })) };
}

describe("the embed frame document", () => {
  it("has its own policy that allows the page's inline scripts, loads the client as an external same-site script, and carries no inline script", () => {
    const html = files["embed.html"], csp = html.match(/Content-Security-Policy" content="([^"]+)"/)?.[1] ?? "";
    expect(csp).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'");
    expect(csp).toContain("default-src 'none'"); // no network
    expect(html).toContain('<script src="embed.js"></script>');
    expect(html).not.toMatch(/<script>/);
  });

  it("asks its parent once for the page, ignores everyone else and a second page, and inserts the first so its scripts run", () => {
    const f = frame();
    expect(f.sent).toEqual([{ utopiaEmbed: 1 }]);
    f.hear({ utopiaEmbed: 1, html: "<b>from a stranger</b>" }, {});
    f.hear({ utopiaEmbed: 1, html: 7 });
    expect(f.inserted).toEqual([]);
    f.hear({ utopiaEmbed: 1, html: "<b>page</b>" });
    f.hear({ utopiaEmbed: 1, html: "<b>again</b>" });
    expect(f.inserted).toEqual(["fragment:<b>page</b>"]);
  });

  it("gives the page window.utopia, which speaks the bridge to the parent and settles from the reply", async () => {
    const f = frame(), got = f.win.utopia.get("/greeting");
    const asked = JSON.parse(f.sent[1] as string);
    expect(asked).toMatchObject({ utopia: 1, op: "get", path: "/greeting" });
    f.hear(JSON.stringify({ utopia: 1, id: asked.id, ok: true, value: "hello" }));
    await expect(got).resolves.toBe("hello");
  });
});
