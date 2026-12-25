import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { appFiles } from "../scripts/lib/catalog";
import { EMOJI_GLYPHS } from "@utopia/ui/emojiGlyphs";
import { canonical, GLYPH_ALIASES } from "@utopia/ui/glyphNames";
import tokens from "@utopia/spec/v2/theme.tokens.json";
import { SECTION_ICONS } from "@utopia/core/chrome";
import { tidy } from "@utopia/core/look";
import { contrast, lookPalette, lookSets, LOOKS, type LookId, type Mode } from "@utopia/theme/theme";

// ADR 0053, one design language: the look lives in the tokens file and the renderer; an app file names an accent (`utopia.color`) and an icon, nothing else.
// Apps and the shell fail here when they carry their own colour, text size, icon source or an emoji used as a mark.
const MDI: Record<string, number> = JSON.parse(readFileSync("node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json", "utf8"));
const isName = (n: string) => canonical(n) === n && n in MDI; // a name as the set spells it (an older name is read, never written)
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** Keys that style a node: an app has none (the renderer and the tokens decide), whatever the component. */
const STYLE_KEYS = new Set(["fontSize", "fontFamily", "fontWeight", "lineHeight", "letterSpacing", "borderRadius", "borderWidth", "borderColor", "backgroundColor", "shadowColor", "shadowOpacity", "shadowRadius", "elevation", "padding", "paddingHorizontal", "paddingVertical", "margin", "marginHorizontal", "marginVertical"]);
/** Nodes that draw their own picture (art, canvases, animation files): their colours are content. */
const ART = new Set(["Game" /* Game sprites/world are drawn art (owner 2026-12-15) */, "Svg", "Skia", "Sketch", "Lottie", "Rive", "Gradient", "Board", "Embed", "VegaChart", "ARScene"]);
const LEAD = /^((?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)(?:\uFE0F|\u20E3|[\u{1F3FB}-\u{1F3FF}]|\u200D\p{Extended_Pictographic}\uFE0F?)*)/u;
/** What is wrong with an emoji that starts a text: in a heading, always; in a label of 32 characters or fewer, only an emoji the renderer draws as its icon (emojiGlyphs.ts). */
const lead = (t: string): string | undefined => {
  const m = LEAD.exec(t.replace(/^#{1,6}\s+/, ""));
  if (!m) return undefined;
  if (/^#{1,6}\s/.test(t)) return "a heading starts with an emoji; the app header shows the icon";
  return t.length > 32 ? "starts with an emoji in a long text; name an Icon" : EMOJI_GLYPHS[m[1].replace(/[\uFE0F\u20E3]/g, "")] ? undefined : `"${m[1]}" has no icon in emojiGlyphs.ts`;
};

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
const problems = (file: string): string[] => {
  const out: string[] = [], app = JSON.parse(readFileSync(file, "utf8")) as { utopia: Record<string, Json>; messages: Json };
  const at = (what: string) => out.push(`${file}: ${what}`);
  const icon = app.utopia.icon;
  if (typeof icon !== "string" || !isName(icon)) at(`utopia.icon "${String(icon)}" is not a name of the icon set (docs/design/language.md)`);
  const walk = (n: Json, path: string, art: boolean) => {
    if (Array.isArray(n)) return n.forEach((x, i) => walk(x, `${path}[${i}]`, art));
    if (!n || typeof n !== "object") return;
    const comp = typeof n.component === "string" ? n.component : "";
    art ||= ART.has(comp);
    for (const [k, v] of Object.entries(n)) {
      if (k === "dataModel" || k === "data" || k === "options") continue; // a person's own data, and the choices they pick from (a swatch row's colours): a colour they chose, an emoji they typed
      if (STYLE_KEYS.has(k) && !art && typeof v !== "object" && !path.endsWith(".args.fields") /* a list's own field names */) at(`${path}.${k}: a component takes no style; the tokens do (${comp || "node"})`);
      if (typeof v === "string") {
        if (HEX.test(v) && v !== "#00000000" /* no colour */ && !art && !(path === "utopia" && k === "color")) at(`${path}.${k}: raw colour ${v}; name a tone (accent, good, warn, danger, muted, series0..7)`);
        if (((comp === "Icon" || comp === "Glyph") && k === "name") || (comp === "Avatar" && k === "glyph") || (comp === "Badge" && k === "icon")) if (!isName(v)) at(`${path}.${k}: "${v}" is not a name of the icon set`);
        if (comp === "Text" && k === "text" && lead(v)) at(`${path}.text: ${lead(v)}`);
      } else walk(v, `${path}.${k}`, art);
    }
  };
  walk(app.messages, "messages", false);
  walk(Object.fromEntries(Object.entries(app.utopia).filter(([k]) => !["icon", "color", "data", "strings"].includes(k))) as Json, "utopia", false);
  return out;
};

describe("apps follow the design language", () => {
  const list = [...appFiles(), ...readdirSync("apps/system").filter((f) => f.endsWith(".utopia.json")).map((f) => `apps/system/${f}`)];
  it("has apps to check", () => expect(list.length).toBeGreaterThan(900)); // 131 near-duplicates retired (owner, RT)
  it("every app and system app names an icon of the set and carries no colour, size or emoji mark of its own", () => {
    const all = list.flatMap(problems);
    expect(all.length, all.slice(0, 40).join("\n")).toBe(0);
  });
  it("still catches a raw colour, a style key, an emoji heading and a bad icon name", () => {
    const bad = { utopia: { icon: "📅" }, messages: [{ component: "Text", text: "# 📅 Title", fontSize: 14, color: "#ff0000" }, { component: "Icon", name: "edit" }] };
    const tmp = `${process.env.TMPDIR ?? "/tmp"}/design-language-bad.utopia.json`;
    writeFileSync(tmp, JSON.stringify(bad));
    expect(problems(tmp).length).toBe(5);
  });
});

describe("the icon set", () => {
  it("every emoji the renderer draws as an icon maps to a name the set has", () => {
    for (const [e, n] of Object.entries(EMOJI_GLYPHS)) expect(isName(n), `${e} → ${n}`).toBe(true);
  });
  it("every older name maps to a name the set has", () => {
    for (const [from, to] of Object.entries(GLYPH_ALIASES)) expect(to in MDI, `${from} → ${to}`).toBe(true);
  });
  it("is the only source of icons: nothing but glyph.tsx imports an icon font", () => {
    const hits = [...files("src"), ...files("packages")].filter((f) => !f.includes("node_modules") && f !== "packages/ui/glyph.tsx" && /@expo\/vector-icons/.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
  it("every icon name written in the shell and the renderer is in the set", () => {
    const RE = [/\bglyph\(\s*"([^"]+)"/g, /\bicon[=:]\s*"([^"]+)"/g, /\bglyph:\s*"([^"]+)"/g, /icon\s*\?\?\s*"([^"]+)"/g];
    const bad = [...files("src"), ...files("packages/forge")].filter((f) => !f.endsWith(".gen.ts") && !f.includes("/strings/") && f !== "packages/ui/glyphNames.ts").flatMap((f) => {
      const s = readFileSync(f, "utf8");
      return RE.flatMap((re) => [...s.matchAll(re)].map((m) => m[1]).filter((n) => /^[a-z][a-z0-9:-]*$/i.test(n) && !isName(n)).map((n) => `${f}: ${n}`));
    });
    expect(bad).toEqual([]);
  });
});

describe("the tokens file", () => {
  const g = tokens as unknown as Record<string, Record<string, Record<string, { $value: unknown }>>>;
  it("has the six groups of the language and a type factor and target for every form factor", () => {
    for (const k of ["color", "size", "space", "radius", "elevation", "motion", "type", "target", "icon", "breakpoint", "nav", "contrast"]) expect(g[k], k).toBeTruthy();
    for (const ff of ["phone", "tablet", "desktop", "tv", "watch", "car"]) { expect(g.type.factor[ff], ff).toBeTruthy(); expect(g.target[ff], ff).toBeTruthy(); }
  });
  it("has e-ink and high-contrast colours as well as light and dark", () => {
    const c = g.color as unknown as Record<string, unknown>;
    for (const k of ["dark", "light", "eink", "highContrast"]) expect(c[k], k).toBeTruthy();
  });
});

// Lane D4: the polish is in the renderer and the shell, so a test holds each pattern.
describe("polish patterns hold", () => {
  const code = (f: string) => readFileSync(f, "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  it("no platform emoji is drawn as a mark in the renderer's board, note toolbar, blocks, Discover or flow pickers", () => {
    const EMOJI = /\p{Extended_Pictographic}/u;
    for (const f of ["packages/kit/components/board.tsx", "packages/kit/components/richtext.tsx", "packages/spec/src/blocks.ts", "src/shell/sys/discover.ts", "packages/runner/flows.ts", "packages/core/chrome.tsx"]) {
      const hit = code(f).split("\n").filter((l) => EMOJI.test(l.replace(/"(☑|•|❝|🔗|📷|↶)"|✏|(?<=raw\.startsWith\(")✏/gu, "").replace(/\/\/.*$/, "")) && !/TOOL_ICONS|LEAD_MARK|startsWith\("✏"\)|tw\("(✏|👁)/u.test(l));
      expect(hit, f).toEqual([]);
    }
  });
  it("a picker label never starts with the app's icon name", () => {
    expect(readFileSync("packages/runner/flows.ts", "utf8")).not.toMatch(/label: `\$\{p\.utopia\.icon/);
  });
  it("a row's tap is the whole row: a collection draws no Edit or Open button of its own", () => {
    const src = readFileSync("packages/kit/components/Collection.tsx", "utf8");
    expect(src).not.toMatch(/<Btn small kind="primary"/); // the old per-row button
    expect(src).toMatch(/chevron-right/);
  });
  it("section icons, when an app names none, are names of the set", () => {
    for (const [, n] of SECTION_ICONS) expect(isName(n), n).toBe(true);
  });
  it("the focus look (ring, offset, lift) is a token, and the TV drawing reads it", () => {
    const g = tokens as unknown as Record<string, Record<string, { $value: unknown }>>;
    for (const k of ["ring", "offset", "scale"]) expect(g.focus[k], k).toBeTruthy();
    expect(readFileSync("src/shell/tvKeys.web.ts", "utf8")).toMatch(/theme\.focus\.scale/);
  });
  it("a zero streak is not said, and a count past its goal reads as a count and a goal", () => {
    expect(tidy("0-day streak · best 6", "Goal")).toBe("best 6");
    expect(tidy("212 of 150 min · 0-day streak · best 6", "Goal")).toBe("212 min · goal 150 · best 6");
    expect(tidy("40 of 150 min · 3-day streak", "Goal")).toBe("40 of 150 min · 3-day streak");
    expect(tidy("1 of 3 done", "Goal")).toBe("1 of 3 done");
  });
  it("home has no icon row of its own on a phone: bell, car and settings are the tabs' and the sidebar's", () => {
    const home = readFileSync("apps/system/start.utopia.json", "utf8");
    expect(home).toMatch(/"children": \{"componentId": "headBtns", "path": "\/\$sys\/feed\/tvRow"\}/); // only a TV, which has no chrome, keeps it
    expect(home).toMatch(/"path": "\/\$sys\/syncStatus\/warn"/); // the storage line shows only when something needs you
  });
  it("an empty list, an app that will not open and a loading screen share one pattern: an icon, a sentence, at most one action", () => {
    const frame = JSON.parse(readFileSync("apps/system/appframe.utopia.json", "utf8")) as { messages: { createSurface: { components: { id: string; component: string }[] } }[] };
    const cs = frame.messages[0].createSurface.components;
    const gates = ["gLoading", "gMissing", "gRemoved", "gGone", "gFailed"].map((g) => cs.find((c) => c.id === g) as unknown as { children: string[] });
    for (const g of gates) expect(cs.find((c) => c.id === g.children[0])!.component).toBe("Glyph");
    const acts = cs.filter((c) => /^g[mfg]?[a-z]?(Go|Home|Discover|History)$/.test(c.id) && c.component === "Button") as { id: string; component: string; variant?: string }[];
    expect(acts.filter((c) => c.variant === "primary").length).toBe(4); // one each: "Try again", and Restore for a removed app (SHELL2-3)
    expect(acts.filter((c) => c.variant !== "primary").every((c) => c.variant === "borderless")).toBe(true); // and at most a quiet way out (Home, Discover, History), never a second filled button
    expect(readFileSync("packages/kit/catalog/basicCatalog.tsx", "utf8")).toMatch(/<Empty compact icon=/);
  });
});

// Lane D5: every system screen to one standard; each pattern the pass fixed has a test.
describe("D5 patterns hold", () => {
  const read = (f: string) => readFileSync(f, "utf8");
  it("the header's back and home are a plain icon button, not an outlined circle", () => {
    expect(read("packages/core/ui.tsx")).toMatch(/export const HeadBtn[^]*?<IconBtn icon=\{icon\}/);
  });
  it("a focus ring shows only for the keyboard (:focus-visible), never after a tap or a click", () => {
    const css = read("src/shell/tvKeys.web.ts");
    expect(css).toContain(":focus:not(:focus-visible){outline:none}");
    expect(css).toMatch(/:focus-visible\{outline:\$\{theme\.focus\.ring\}px/);
  });
  it("buttons that are buttons, and swatches, wrap in a row: no bordered strip round bordered chips, no chip cut at the screen edge", () => {
    expect(read("packages/kit/catalog/basicCatalog.tsx")).toMatch(/variant === "borderless" && node\.kind\(node\.def\(id\)\?\.child\) !== "Glyph"\)\) return wrapped\(def, node\)/); // `wrapped` below
    expect(read("packages/kit/catalog/basicCatalog.tsx")).toMatch(/const wrapped = .*style=\{\[node\.style, s\.row, s\.wrap/);
  });
  it("a title with its notes under it sits close, and a heading is bold at the one section size", () => {
    const src = read("packages/kit/catalog/basicCatalog.tsx");
    expect(src).toMatch(/pair && \{ gap: theme\.space\(0\.5\) \}/);
    expect(src).toMatch(/h3: \{ fontSize: theme\.font\.h3, fontWeight: theme\.look\.type\.weight\.title/);
    for (const f of readdirSync("apps/system").filter((x) => x.endsWith(".json"))) {
      const heads = [...read(`apps/system/${f}`).matchAll(/^.*"id": "\w+Head", "component": "Text".*$/gm)].map((m) => m[0]);
      for (const h of heads) expect(h, `${f}: a plain text head`).toContain('"variant"');
    }
  });
  it("Discover shows no emoji as a pack's mark, keeps Tools out of the category chips and counts a chip only while searching", () => {
    const src = read("src/shell/sys/discover.ts");
    expect(src).toMatch(/const mark = \(i\?: string\): string =>/);
    expect(src).toMatch(/id === "Tools" \? \[\]/);
    expect(src).toMatch(/condition: \{ "@call": "isEmpty", args: \{ value: \{ "@path": "\/q" \} \} \}, then: tw\(id\)/);
    for (const f of readdirSync("packs").filter((x) => x.endsWith(".pack.json"))) expect(isName((JSON.parse(read(`packs/${f}`)) as { icon: string }).icon), f).toBe(true);
  });
  it("every Settings page sits in the frame that shows the groups beside it on a wide window", () => {
    for (const f of ["src/app/settings/index.tsx", "src/app/settings/g/[id].tsx", "src/app/settings/[id].tsx"]) expect(read(f), f).toContain("<SettingsFrame");
  });
  it("the sidebar's Settings icon stays lit on every page under /settings", () => {
    expect(read("src/shell/sys/navbar.ts")).toMatch(/path === href \|\| \(deep && path\.startsWith\(`\$\{href\}\/`\)\)/); // the navigation system app (the sidebar draws it)
  });
  it("a table with no rows draws no header, and Home's second group of apps has a heading like the first", () => {
    expect(read("packages/kit/components/Collection.tsx")).toMatch(/\{list\.wide && \(rows\.length \|\| grid\) \? <Table list=/); // an editable grid keeps its head for Add row
    expect(read("apps/system/start.utopia.json")).toMatch(/"id": "gridBody", "component": "Section", "title": "Apps"/);
  });
  it("no system screen writes an icon's name as text (\"weather-sunset My Day\"): an icon is drawn", () => {
    for (const f of readdirSync("apps/system").filter((x) => x.endsWith(".json"))) expect(read(`apps/system/${f}`), f).not.toMatch(/"value": "[^"]*\$\{icon\}/);
  });
});

// Lane D6: what D5 left, and a wide Home. Each pattern has a test.
describe("D6 patterns hold", () => {
  const read = (f: string) => readFileSync(f, "utf8");
  type Comp = { id: string; component: string; children?: unknown; width?: number; rows?: number; weight?: number; wide?: boolean; variant?: string; direction?: string; title?: string; text?: unknown };
  const comps = (f: string) => (JSON.parse(read(`apps/system/${f}.utopia.json`)) as { messages: { createSurface: { components: Comp[] } }[] }).messages[0].createSurface.components;
  it("a wide Home is one body in two columns (HOME1) and uses the wide page; a grid of tiles never caps its rows, so it fills the columns that fit", () => {
    const cs = comps("start"), by = (id: string) => cs.find((c) => c.id === id)!;
    expect(by("root").wide).toBe(true);
    expect(by("homeBody").component).toBe("Row"); // HOME1: one body, two columns on a wide page
    expect(by("homeBody").children).toEqual(["colA", "colB"]);
    for (const c of cs.filter((x) => x.component === "List" && x.direction === "horizontal" && typeof x.children === "object" && !Array.isArray(x.children))) {
      const item = by(String((c.children as { componentId: string }).componentId));
      if (item?.width !== undefined) expect(c.rows, `${c.id} caps its rows`).toBeUndefined();
    }
    expect(read("packages/kit/catalog/utopiaCatalog.tsx")).toMatch(/def\.wide === true \? theme\.page\.wide/);
  });
  it("Home keeps every section (HOME1): pinned, recent, what is coming, the apps' own cards and the apps", () => {
    const ids = new Set(comps("start").map((c) => c.id));
    for (const id of ["favsSec", "recentSec", "soonSec", "cardsSec", "gridAll", "indexAll"]) expect(ids.has(id), id).toBe(true);
  });
  it("tab-root screens draw no Home button on a phone (the bottom tabs are Home); a page that cannot go back keeps it", () => {
    expect(read("src/app/_layout.tsx")).toMatch(/headerLeft: navigation\.canGoBack\(\) \|\| rail \|\| tabs \? undefined/);
  });
  it("a Settings group's line is the live state, not the names of its sections", () => {
    const src = read("src/shell/sys/sections.ts");
    expect(src).toMatch(/const NOW: Record<Category, \(\) => string>/);
    expect(src).not.toMatch(/g\.items\.slice\(0, 3\)/);
  });
  it("a row of suggestions is a wrapping row of chips, not bare blue text", () => {
    const cs = comps("chat"), tries = cs.filter((c) => /^try\d$/.test(c.id));
    expect(tries.length).toBe(3);
    for (const t of tries) expect(t.variant, t.id).toBeUndefined();
    expect(cs.find((c) => c.id === "tries")!.direction).toBe("horizontal");
  });
  it("a games row says what differs, not 2D · 3D · AR · VR on every line", () => {
    expect(read("src/shell/sys/play.ts")).toMatch(/g\.kinds\.join\(" · "\) !== kinds/);
  });
  it("Share draws no empty bordered box: with nothing shared it is an icon, a line and one action", () => {
    const cs = comps("share");
    expect(cs.find((c) => c.id === "what")!.children).toMatchObject({ path: "/$sys/share/has" });
    expect(cs.filter((c) => /^idle/.test(c.id) && c.component === "Button").length).toBe(1);
  });
  it("Privacy says nothing is \"not allowed\", keeps each app to a name and two lines, and tucks the rest under More", () => {
    const src = read("src/shell/sys/privacy.ts");
    expect(src).not.toMatch(/not allowed/);
    const cs = comps("privacy");
    expect(cs.find((c) => c.id === "morePanel")).toBeTruthy();
    expect(cs.find((c) => c.id === "root")!.children).not.toContain("leaves");
  });
  it("Your data names apps in plain words: no raw app ids or arrows", () => {
    expect(read("src/shell/sys/flows.ts")).not.toMatch(/split\("\/"\)\.map\(\(p, i\)/);
  });
  it("every row of choices has a heading above it in the system apps that draw one", () => {
    for (const f of ["appearance", "accessibility"]) {
      const cs = comps(f), root = cs.find((c) => c.id === "root")!.children as string[], by = (id: string) => cs.find((c) => c.id === id)!;
      root.forEach((id, i) => { if (by(id).component === "List" && by(id).direction === "horizontal") expect(by(root[i - 1])?.variant === "h3" || by(root[i - 1])?.component === "List", `${f}: ${id} has no heading`).toBe(true); });
    }
  });
});

// ADR 0061: three looks are token sets, never code paths.
describe("looks are data (ADR 0061)", () => {
  const source = [...files("src"), ...files("packages")].filter((f) => !/\.(gen|test)\.|\/node_modules\//.test(f));
  it("no component or shell file branches on which look is on", () => {
    const hits = source.flatMap((f) => readFileSync(f, "utf8").split("\n").flatMap((l, i) =>
      /^\s*(\/\/|\*|\/\*)/.test(l) ? [] : [/\b(?:look|lookId|look\.id|L\.name)\s*[!=]==?\s*["'`](?:classic|glass|bento|spatial)\b/, /["'`](?:glass|bento|spatial)["'`]\s*[!=]==?\s*\w*[lL]ook/, /case\s+["'`](?:glass|bento|spatial)["'`]/, /\[\s*["'`](?:glass|bento|spatial)["'`]\s*\]/, /\bLOOK_(?:IS|BENTO|GLASS|SPATIAL)\b/].some((re) => re.test(l)) ? [`${f}:${i + 1}: ${l.trim().slice(0, 100)}`] : []));
    expect(hits).toEqual([]);
  });
  it("every look is complete: palette, ambient where it has one, radii, type, shadows, three surfaces, icon tile, motion, navigation, accent use", () => {
    const COLORS = ["bg", "surface", "raised", "border", "edge", "text", "muted", "accent", "accentText", "accentSoft", "scrim", "solidSurface", "solidRaised", "barFill", "barInk", "barOn"] as const;
    for (const id of LOOKS) {
      const L = lookSets[id];
      expect(L.name, id).toBeTruthy();
      for (const k of ["sm", "md", "lg", "widget"] as const) expect(L.round[k], `${id}.round.${k}`).toBeGreaterThan(0);
      for (const k of ["family", "numFamily", "labelFamily"] as const) expect(typeof L.type[k], `${id}.type.${k}`).toBe("string");
      for (const k of ["body", "strong", "head", "num", "label", "title"] as const) expect(L.type.weight[k], `${id}.weight.${k}`).toBeGreaterThanOrEqual(100);
      for (const k of ["head", "num", "label"] as const) expect(typeof L.type.tracking[k], `${id}.tracking.${k}`).toBe("number");
      for (const v of ["card", "raised", "glass"] as const) { const x = L.surface[v]; expect(x, `${id}.surface.${v}`).toBeTruthy(); expect(L.color.light[x.fill as "bg"] ?? lookPalette(id, "light")[x.fill as "bg"], `${id} ${v} fill`).toBeTruthy(); expect(lookPalette(id, "light")[x.border as "bg"], `${id} ${v} border`).toBeTruthy(); }
      for (const k of ["radius", "gradient", "lift", "gloss", "ring", "hard", "layer", "glow"] as const) expect(typeof L.icon[k], `${id}.icon.${k}`).toBe("number");
      for (const k of ["fast", "base", "slow", "wiggle"] as const) expect(typeof L.motion[k], `${id}.motion.${k}`).toBe("number");
      expect(L.motion.easing, id).toMatch(/^(ease|cubic-bezier\()/);
      expect(L.nav.tab.height, id).toBeGreaterThan(0);
      expect(["surface", "mix", "tint"], id).toContain(L.accent.widget);
      if (id === "classic") continue; // classic is today's palette and shadows: it overlays only what looks add
      for (const m of ["light", "dark"] as const) {
        for (const k of COLORS) expect(L.color[m][k], `${id}.${m}.${k}`, ).toBeTruthy();
        for (const lv of ["1", "2"]) expect(L.elevation?.[m][lv], `${id}.${m}.elevation.${lv}`).toBeTruthy();
      }
      expect(Object.keys(L.size ?? {}).length, `${id}.size`).toBe(9);
    }
    expect(Object.values(lookSets).filter((l) => l.ambient && Object.keys(l.ambient.light.layers).length).length).toBeGreaterThanOrEqual(2); // glass and spatial have an ambient page
  });
  // a translucent colour over what is behind it: the page's base and each ambient colour are the worst cases, and a button on a card is a raised over a surface over the page
  const parse = (c: string): [number, number, number, number] => { const h = /^#([0-9a-f]{6})$/i.exec(c); if (h) return [0, 2, 4].map((i) => parseInt(h[1].slice(i, i + 2), 16)).concat(1) as [number, number, number, number]; const m = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(c)!; return [+m[1], +m[2], +m[3], +m[4]]; };
  const over = (fg: string, bg: string) => { const [r, g, b, a] = parse(fg), [R, G, B] = parse(bg); return `#${[r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a)].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`; };
  it.each(LOOKS.flatMap((id) => (["light", "dark"] as const).map((m) => [id, m] as [LookId, Mode])))("%s %s: text, muted, accent and status colours are 4.5:1 on the page, on a card and on a button on a card, over every ambient colour", (id, mode) => {
    const p = lookPalette(id, mode), amb = lookSets[id].ambient?.[mode], pages = [amb?.base ?? p.bg, ...Object.values(amb?.layers ?? {}).map((g) => g.color)];
    for (const page of pages) {
      const card = over(p.surface, page), button = over(p.raised, card), solid = [p.solidSurface, p.solidRaised];
      for (const [name, bg] of [["page", page], ["card", card], ["button", button], ["solid surface", solid[0]], ["solid raised", solid[1]]] as const)
        for (const fg of ["text", "muted", "accent", "danger", "good", "warn"] as const) expect(contrast(p[fg], bg), `${id} ${mode}: ${fg} on ${name} over ${page}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.accentText, p.accent), `${id} ${mode}: text on accent`).toBeGreaterThanOrEqual(4.5);
      const bar = over(p.barFill, page);
      expect(contrast(p.barInk, bar), `${id} ${mode}: tab bar ink over ${page}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.barOn, bar), `${id} ${mode}: tab bar active over ${page}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("one input box (ADR 0060)", () => {
  it("Home draws its search bar only below the sidebar's width: at medium and up the sidebar's box is the one", async () => {
    const { readFileSync } = await import("node:fs");
    const home = JSON.parse(readFileSync("apps/system/start.utopia.json", "utf8")), comps = home.messages[0].createSurface.components as { id: string; children?: unknown }[];
    const root = comps.find((c) => c.id === "root")!.children as string[];
    expect(root).not.toContain("searchBtn"); // never a direct child
    expect(comps.find((c) => c.id === "searchL")!.children).toEqual({ componentId: "searchBtn", path: "/$sys/feed/compact" });
    const lib = readFileSync("src/shell/sys/library.ts", "utf8");
    expect(lib).toMatch(/compact: Dimensions\.get\("window"\)\.width < 600/); // 600 = the medium breakpoint, where nav.utopia.json shows the sidebar
    const nav = JSON.parse(readFileSync("apps/system/nav.utopia.json", "utf8"));
    expect(nav.utopia.data.layout.side.from).toBe("medium");
  });
});
