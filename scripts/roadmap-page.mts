// The public roadmap page, generated as static HTML from the Feature Votes app's data (apps/feature-votes.utopia.json): GENERATES ONLY.
// Putting it online is the owner's call (scripts/pages.mjs / the docs site); nothing here uploads anything. ADR 0059.
//   npx tsx scripts/roadmap-page.mts [data.json] [out.html]     data: the app's backup/export `{features, ballots}` (default: the app's own seed data); out: review/roadmap/index.html
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

type Data = { features?: { title: string; note?: string; status?: string }[]; ballots?: { title: string; n?: number }[] };
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const STATUS = ["planned", "building", "shipped"];

/** Votes per feature title (a ballot is one vote; `n` counts more), most votes first within each status. */
export function tally(d: Data) {
  const votes = new Map<string, number>();
  for (const b of d.ballots ?? []) votes.set(b.title, (votes.get(b.title) ?? 0) + (Number.isFinite(b.n) ? Number(b.n) : 1));
  return (d.features ?? []).map((f) => ({ title: f.title, note: f.note ?? "", status: STATUS.includes(f.status ?? "") ? f.status! : "planned", votes: votes.get(f.title) ?? 0 })).sort((a, b) => b.votes - a.votes || a.title.localeCompare(b.title));
}

export function roadmapHtml(d: Data, name = "Utopia"): string {
  const rows = tally(d);
  const section = (s: string) => {
    const r = rows.filter((x) => x.status === s);
    return r.length ? `<section><h2>${esc(s[0].toUpperCase() + s.slice(1))}</h2><ol>${r.map((x) => `<li><strong>${esc(x.title)}</strong> <span class="v">${x.votes} vote${x.votes === 1 ? "" : "s"}</span>${x.note ? `<br><small>${esc(x.note)}</small>` : ""}</li>`).join("")}</ol></section>` : "";
  };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${esc(name)} roadmap</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem}.v{color:#3b6fc0;font-size:.85em}li{margin:.5rem 0}</style></head><body><h1>${esc(name)} roadmap</h1><p>What people asked for, by votes. Votes are cast in the Feature Votes app and live on people's own devices.</p>${STATUS.map(section).join("")}</body></html>\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [from, out = "review/roadmap/index.html"] = process.argv.slice(2);
  const src = JSON.parse(readFileSync(from || "apps/feature-votes.utopia.json", "utf8"));
  const data: Data = from ? src : src.messages[0].createSurface.dataModel;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, roadmapHtml(data));
  console.log(`wrote ${out} (generate only: publishing needs the owner)`);
}
