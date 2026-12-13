// Settings' landing (`/settings`): the sections the shell profile shows, grouped by category, plus the rows installed apps add (contributes.settings). Search is the app's own.
import { hidden } from "../../utopia/bundle";
import { contributing } from "../../utopia/home";
import { settingsOf } from "../../utopia/contributes";
import { ops, provide, system } from "../capabilities";
import { byCategory, listed, search } from "../settings/catalog";
import { t } from "../strings";
import { word } from "../strings/localize";
import app from "../../../apps/system/sections.utopia.json";
import "./shared";

let q = ""; // what is typed in the search field
provide("sections", "Settings sections by category (heading, rows with icon, title, one line, where they open and the words search matches) and the same rows flat, narrowed to the typed line (whole words, accents and case ignored)", () => {
  const groups = byCategory(listed(settingsOf(contributing()), hidden)).map((g) => ({
    id: g.id, title: t(g.title),
    items: g.items.map((e) => ({ id: e.id, icon: e.icon, title: word(e.title), sub: word(e.summary), to: e.href ?? `/settings/${e.id}`, keywords: e.keywords })),
  }));
  return { groups, flat: search(groups.flatMap((g) => g.items), q) };
}, { reset: () => void (q = "") });
ops("sections", { type: ["Set the line typed in the search field", "q:string", (a) => void (q = String(a.q ?? ""))] });
export const sections = system("sections", app);
