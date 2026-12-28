// What a person sees before adding anything of their own: today's date on a new entry, nobody else's name on their card.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { KEPT } from "../scripts/lib/catalog";

type J = Record<string, any>;
const apps: [string, J][] = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).map((f) => [f.replace(".utopia.json", ""), JSON.parse(readFileSync(`apps/${f}`, "utf8"))]);
const models = (p: J): J[] => (p.messages ?? []).flatMap((m: J) => (m.createSurface?.dataModel ? [m.createSurface.dataModel] : []));
const kept = apps.filter(([id]) => KEPT.has(id)); // the check for personal data reads every app
const app = (id: string) => apps.find(([a]) => a === id)![1];

describe("first run", () => {
  it("no new-entry form starts on a fixed date", () => {
    const bad = kept.flatMap(([id, p]) => models(p).flatMap((d) => ["draft", "pay"].flatMap((k) => Object.entries(d[k] ?? {}).filter(([, v]) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)).map(([f, v]) => `${id} ${k}.${f}=${v}`))));
    expect(bad).toEqual([]);
  });
  it("no app starts with a made-up person as the person's own details", () => {
    const bad = apps.flatMap(([id, p]) => models(p).flatMap((d) => Object.entries(d).filter(([, v]) => !Array.isArray(v) && /@example\.|555[ -]?\d{4}/.test(JSON.stringify(v))).map(([k]) => `${id} ${k}`)));
    expect(bad).toEqual([]);
  });
  it("an empty business card offers no share and no code", () => {
    const all = app("business-card").messages.flatMap((m: J) => m.createSurface?.components ?? []) as J[];
    for (const id of ["hero", "me_actions", "qr_card"]) expect(all.find((c) => c.id === id)?.visible, id).toBeTruthy();
    expect(all.find((c) => c.id === "setup")?.visible).toBeTruthy();
  });
});

const parts = (id: string) => app(id).messages.flatMap((m: J) => m.createSurface?.components ?? []) as J[];
const part = (id: string, c: string) => parts(id).find((x) => x.id === c)!;
const text = (v: unknown) => JSON.stringify(v);

describe("lines that do not mislead", () => {
  it("money with no budget asks for one and draws no ring", () => {
    expect(part("money", "ring").visible).toBeTruthy();
    expect(text(part("money", "hero_s").text)).toContain("No budget yet");
  });
  it("money rows carry the currency and each flag a word", () => {
    for (const c of ["rr_amt", "r_amt"]) expect(text(part("money", c).text), c).toContain("formatCurrency");
    for (const o of part("money", "f_flag").options as J[]) expect(o.label).toMatch(/\p{L}{3,}/u);
  });
  it("a new expense shows amount, category and what for; the rest waits behind More", () => {
    for (const c of ["f_cur", "f_who", "f_date", "f_note", "b_photo", "f_account", "f_cleared", "f_flag"]) expect(text(part("money", c).visible), c).toContain("/ui/more");
    for (const c of ["f_amount", "f_cat", "f_name", "save"]) expect(part("money", c).visible, c).toBeUndefined();
    expect(part("money", "b_all")).toBeTruthy();
  });
  it("habits draws the level bar from XP and writes weekdays as words", () => {
    expect(text(part("habits", "progress"))).toContain("/view/toNext");
    expect(text(part("habits", "row_meta"))).toContain("Weekdays");
  });
});

describe("for a screen reader", () => {
  const symbols = (v: unknown): boolean => (typeof v === "string" ? !!v.trim() && !/[\p{L}\p{N}]/u.test(v) : !!v && (v as J)["@call"] === "if" && symbols((v as J).args.then));
  it("no button is named only by a symbol", () => {
    const bad = kept.flatMap(([id, p]) => (p.messages ?? []).flatMap((m: J) => { const cs: J[] = m.createSurface?.components ?? []; return cs.filter((c) => c.component === "Button" && !c["@accessibility"]?.label && symbols(cs.find((x) => x.id === c.child)?.text)).map((c) => `${id}/${c.id}`); }));
    expect(bad).toEqual([]);
  });
});

describe("dates and nouns as a person writes them", () => {
  it("no row prints a stored date", () => {
    const raw = (v: J): boolean => v?.["@call"] === "formatString" ? /(?<!\([^()]*\w: )\$\{(date|due)\}/.test(v.args.value) : v?.["@call"] === "concat" && (v.args.values as J[]).some((x) => ["date", "due"].includes(x?.["@path"]));
    expect(kept.flatMap(([id]) => parts(id).filter((c) => c.component === "Text" && raw(c.text)).map((c) => `${id}/${c.id}`))).toEqual([]);
  });
  it("player stats adds a game", () => {
    expect(part("player-stats", "add_t").text).toBe("+ Game");
  });
});
