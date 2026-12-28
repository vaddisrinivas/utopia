// The gallery's one script (bundled to dist/gallery/gallery.js by scripts/gallery.mts): search + category filter on the index, and the playground (YAML in, preview or line:col error out, Open, WhatsApp).
import { openHash } from "@utopia/device/link";
import { previewHtml, run } from "@utopia/blocks/playground";
import { escHtml } from "@utopia/util/text";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
const base = document.documentElement.dataset.base ?? "";

const q = $<HTMLInputElement>("q");
if (q) { // index: type to filter, tap a category to narrow
  let cat = "";
  const grid = document.querySelector<HTMLElement>(".grid")!;
  const cards = [...document.querySelectorAll<HTMLElement>(".card")], chips = [...document.querySelectorAll<HTMLElement>(".cat")], count = $("count");
  const show = () => {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    let n = 0;
    for (const c of cards) { const ok = (!cat || c.dataset.cat === cat) && words.every((w) => c.dataset.q!.includes(w)); c.hidden = !ok; n += +ok; }
    chips.forEach((c) => c.classList.toggle("on", (c.dataset.cat ?? "") === cat));
    if (count) count.textContent = `${n} shown`;
  };
  q.oninput = show;
  chips.forEach((c) => (c.onclick = () => { cat = c.dataset.cat ?? ""; show(); }));
  show();
  fetch(`${base}/gallery/cards.json`).then((r) => r.json()).then((h: string[]) => { // the cards past the first page
    grid.insertAdjacentHTML("beforeend", h.join(""));
    cards.push(...[...grid.querySelectorAll<HTMLElement>(".card")].slice(cards.length));
    show();
  }).catch(() => {});
}

const src = $<HTMLTextAreaElement>("src");
if (src) { // playground
  const out = $("out")!, err = $("err")!, open = $<HTMLAnchorElement>("open")!, wa = $<HTMLAnchorElement>("wa")!;
  let h = "";
  try { h = decodeURIComponent(location.hash.replace(/^#src=/, "")); } catch { /* a cut-off link: the starter text stays */ }
  if (location.hash.startsWith("#src=") && h) src.value = h;
  const go = () => {
    const r = run(src.value);
    err.hidden = r.ok;
    open.hidden = wa.hidden = !r.ok;
    if (!r.ok) { err.textContent = `${r.line}:${r.col} ${r.message}`; err.dataset.line = String(r.line); return; }
    out.innerHTML = r.blueprint ? previewHtml(r.blueprint) : `<p>${escHtml((r.app as { description?: string }).description)}</p>`; // the text comes from the link: never as markup
    const link = `${location.origin}${base}/open${openHash(r.app)}`;
    open.href = link;
    wa.href = `https://wa.me/?text=${encodeURIComponent(`${String(r.app.name ?? "My app")}: ${link}`)}`;
  };
  src.oninput = go;
  go();
}
