// @vitest-environment jsdom
// The one box: apps found by name (any script), the order of the groups, Enter opens the top hit, Ask and Create get the text, the old routes stay, the language globe.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "../src/utopia/package";

for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const go = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: () => true }));
const at = vi.hoisted(() => ({ path: "/" }));
vi.doMock("expo-router", () => ({ router: go, Stack: { Screen: () => null }, useLocalSearchParams: () => ({}), usePathname: () => at.path }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
const { library } = await import("../src/utopia/device");
const { boxHits, matchApps } = await import("../src/utopia/onebox");
const { OneBox } = await import("../src/shell/OneBox");
const { showGlobe, seenGlobe } = await import("../src/shell/LangSwitch");
const { LANG_KEY, languages, t } = await import("../src/shell/strings");
const { en } = await import("../src/shell/strings/en");

const mk = (name: string, description = "", category?: string, id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "x") => ({ name, description, utopia: { v: 1, id, ...(category && { category }) }, messages: [] }) as unknown as UtopiaPackage;
const apps = [mk("Cairn", "Hiking trail log", "health"), mk("Notes", "Quick notes about anything"), mk("Money", "Track what you spend", "finance"), mk("ノート", "メモ帳", undefined, "note-jp"), mk("Заметки", "Ваши заметки", undefined, "zametki"), mk("नोट्स", "मेरे नोट", undefined, "notes-hi")];
const names = (l: UtopiaPackage[]) => l.map((a) => a.name);
const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));

beforeEach(() => { disk.clear(); go.push.mockClear(); });
afterEach(cleanup);

describe("finding apps by name", () => {
  it("name first, then description and category; typos too", () => {
    expect(names(matchApps(apps, "cairn"))[0]).toBe("Cairn");
    expect(names(matchApps(apps, "CAIRN"))[0]).toBe("Cairn");
    expect(names(matchApps(apps, "cai"))).toEqual(["Cairn"]);
    expect(names(matchApps(apps, "spend"))).toEqual(["Money"]); // by description
    expect(names(matchApps(apps, "finance"))).toEqual(["Money"]); // by category
    expect(names(matchApps(apps, "nots"))).toContain("Notes"); // a slip
    expect(matchApps(apps, "  ")).toEqual([]);
  });
  it("a name beats a description that mentions it", () => {
    expect(names(matchApps(apps, "notes"))[0]).toBe("Notes");
  });
  it("works in other scripts", () => {
    expect(names(matchApps(apps, "ノート"))[0]).toBe("ノート");
    expect(names(matchApps(apps, "заметк"))[0]).toBe("Заметки");
    expect(names(matchApps(apps, "नोट"))[0]).toBe("नोट्स");
  });
});

describe("the order of the rows", () => {
  const store = [mk("Cairn Pro", "More trails", undefined, "cairn-pro"), mk("Cairn", "Hiking trail log", undefined, "cairn")];
  const data = [{ app: apps[0], text: "Cairn summit" }] as never;
  it("Apps, Get (not the ones you have), In your apps, Ask, Create", () => {
    const k = boxHits("cairn", { apps, store, data, ask: true, create: true }).map((h) => `${h.kind}:${"app" in h ? h.app.name : ""}`);
    expect(k).toEqual(["app:Cairn", "get:Cairn Pro", "data:", "ask:", "create:"]);
  });
  it("Ask and Create are left out where the build hides them; nothing for an empty box", () => {
    expect(boxHits("zzz", { apps, store, data: [], ask: false, create: false })).toEqual([]);
    expect(boxHits("", { apps, store, data: [], ask: true, create: true })).toEqual([]);
    expect(boxHits("zzz", { apps, store, data: [], ask: true, create: true }).map((h) => h.kind)).toEqual(["ask", "create"]);
  });
});

describe("a pasted Utopia code", () => {
  const share = 'utopia-share:{"relay":"https://relay.example","code":"aaaa-bbbb","app":"cairn","owner":"00"}';
  it("a share link, a sync pairing or an app link is one row, nothing else", () => {
    const o = { apps, store: [], data: [], ask: true, create: true };
    expect(boxHits(share, o)).toEqual([{ kind: "code", code: "share" }]);
    expect(boxHits('  utopia-sync:{"code":"x"} ', o)).toEqual([{ kind: "code", code: "sync" }]);
    expect(boxHits("https://example.org/open#zABC", o)).toEqual([{ kind: "code", code: "app" }]);
    expect(boxHits("how do I share /open# links", o).map((h) => h.kind)).toEqual(["ask", "create"]); // prose is not a code
  });
  it("Enter on a pasted share link joins it and opens the app", async () => {
    const join = vi.spyOn(library, "join").mockResolvedValue({ app: "cairn" } as never);
    function Box() { const [q, setQ] = useState(share); return <OneBox q={q} setQ={setQ} />; }
    render(<Box />);
    expect(screen.getByText("Join this shared app")).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByText("Join this shared app")));
    expect(join).toHaveBeenCalledWith(share);
    expect(go.push).toHaveBeenCalledWith({ pathname: "/app/[id]", params: { id: "cairn" } });
    join.mockRestore();
  });
});

describe("the box", () => {
  const Box = ({ start = "" }: { start?: string }) => { const [q, setQ] = useState(start); return <OneBox q={q} setQ={setQ} autoFocus />; };
  const type = (v: string) => fireEvent.change(screen.getByLabelText(t("launch.box")), { target: { value: v } });
  const enter = () => fireEvent.keyDown(screen.getByLabelText(t("launch.box")), { key: "Enter" });
  const show = async (start = "") => { library.install(habits); render(<Box start={start} />); await act(() => new Promise((r) => setTimeout(r, 20))); };

  it("an installed app's name puts it first, and Enter opens it", async () => {
    await show();
    type("habit");
    await act(() => new Promise((r) => setTimeout(r, 20)));
    const rows = screen.getAllByRole("button");
    expect(rows[0].getAttribute("aria-label") ?? rows[0].textContent).toContain(habits.name);
    enter();
    expect(go.push).toHaveBeenCalledWith({ pathname: "/app/[id]", params: { id: "habits" } });
  });
  it("Ask hands the text to the assistant, Create hands it to Create", async () => {
    await show("zzzq nothing");
    screen.getByText(t("launch.askQ", { q: "zzzq nothing" })).click();
    expect(go.push).toHaveBeenCalledWith({ pathname: "/chat", params: { q: "zzzq nothing" } });
    screen.getByText(t("launch.createQ", { q: "zzzq nothing" })).click();
    expect(go.push).toHaveBeenCalledWith({ pathname: "/create", params: { d: "zzzq nothing" } });
  });
  it("Enter with nothing found asks Utopia", async () => {
    await show("zzzq nothing");
    enter();
    expect(go.push).toHaveBeenCalledWith({ pathname: "/chat", params: { q: "zzzq nothing" } });
  });
  it("Esc on the ⌘K page, with nothing typed, goes back (a text field hides Esc from the global key); elsewhere it does nothing", async () => {
    at.path = "/find";
    await show();
    fireEvent.keyDown(screen.getByLabelText(t("launch.box")), { key: "Escape" });
    expect(go.back).toHaveBeenCalledTimes(1);
    at.path = "/";
  });
  it("the empty box offers suggestions", async () => {
    await show();
    expect(screen.getByText(t("launch.suggest"))).toBeTruthy();
    expect(screen.getByText(t("nav.create"))).toBeTruthy();
  });
});

describe("the old routes", () => {
  it("/find, /create and /chat are still screens; ⌘K goes to /find", () => {
    for (const r of ["find", "create", "chat"]) expect(existsSync(`src/app/${r}.tsx`), r).toBe(true);
    expect(readFileSync("src/app/find.tsx", "utf8")).toContain("OneBox");
    expect(readFileSync("src/shell/keys.web.ts", "utf8")).toContain('router.push("/find")');
  });
});

describe("the language", () => {
  it("every new string is in English and in every other language", async () => {
    const keys = ["launch.box", "launch.apps", "launch.getGroup", "launch.inApps", "launch.suggest", "launch.createQ", "launch.createSub"];
    for (const l of ["de", "es", "fr", "pt", "id", "ru", "ja", "zh", "ar", "hi", "mr", "ta", "te", "kn"]) {
      const table = (await import(`../src/shell/strings/${l}.ts`)).default ?? (await import(`../src/shell/strings/${l}.ts`))[l];
      for (const k of keys) expect(table[k], `${l} ${k}`).toBeTruthy();
    }
    for (const k of keys) expect((en as Record<string, unknown>)[k], k).toBeTruthy();
  });
  it("the globe shows on first run and after a choice, not otherwise; Settings has the section", () => {
    expect(languages().length).toBeGreaterThan(1);
    expect(showGlobe()).toBe(true); // first run
    seenGlobe();
    expect(showGlobe()).toBe(false); // following the device
    disk.set(LANG_KEY, "de");
    expect(showGlobe()).toBe(true); // a chosen language can be changed back
    expect(readFileSync("src/shell/settings/index.ts", "utf8")).toContain('language: system("language")');
  });
});
