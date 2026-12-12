// Small DOM helpers shared by the engines: build elements, toast, the game picker and "your own game".
export const $ = (s, r = document) => r.querySelector(s);
export const params = new URLSearchParams(location.search);

/** h("button", { class: "btn", onclick }, "Text", child) */
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k.startsWith("on") ? (e[k] = v) : v !== false && v != null && e.setAttribute(k, v === true ? "" : v);
  e.append(...kids.flat().filter((k) => k != null && k !== false));
  return e;
}

let toastEl, toastT;
export function toast(msg, ms = 2400) {
  toastEl ??= document.body.appendChild(h("div", { class: "toast", role: "status", "aria-live": "polite" }));
  toastEl.textContent = msg;
  toastEl.classList.add("on");
  clearTimeout(toastT);
  toastT = setTimeout(() => toastEl.classList.remove("on"), ms);
}

/** A full-screen sheet (menu, pause, results) over the game. `show(...nodes)` fills and opens it; `hide()` closes it. */
export function makeSheet() {
  const box = h("div", { class: "sheet" }), el = h("div", { class: "scrim", hidden: true }, box);
  document.body.append(el);
  return { el, box, show: (...nodes) => (box.replaceChildren(...nodes.flat()), (el.hidden = false), box.scrollTo?.(0, 0)), hide: () => (el.hidden = true) };
}

/** Cards for the games an engine ships; `onPick(game)` when one is chosen. */
export const gameCards = (games, current, onPick) =>
  h("div", { class: "picks", role: "listbox", "aria-label": "Games" }, games.map((g) => h("button", { class: `pick${g.id === current ? " on" : ""}`, role: "option", "aria-selected": g.id === current, "data-game": g.id, onclick: () => onPick(g) }, h("b", {}, g.name), h("span", {}, g.tagline || ""))));

/** "Use your own game": paste a file; the schema's checker names each mistake in words. */
export function pasteBox(parse, onGame) {
  const ta = h("textarea", { "aria-label": "Game file (JSON)", placeholder: "Paste a game file (JSON)" }), msg = h("p", { class: "muted" });
  const go = () => {
    let x;
    try {
      x = JSON.parse(ta.value);
    } catch {
      return (msg.textContent = "That isn't JSON.");
    }
    const r = parse(x);
    r.ok ? onGame(r.game) : (msg.textContent = r.problems.join(" · "));
  };
  return h("details", {}, h("summary", { class: "muted" }, "Use your own game"), ta, msg, h("div", { class: "row" }, h("button", { class: "btn", onclick: go }, "Play it")));
}

export const kv = (n, label) => h("div", {}, h("b", {}, n), h("span", {}, label));
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const num = (n) => Math.round(n).toLocaleString();
