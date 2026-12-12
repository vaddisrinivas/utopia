// window.utopiaMac.call(op, args) → Promise: the page's one door to the Mac app (bridge.swift), added at document start.
// Frozen and the only global it adds; the app answers only its own pages, so this is no key on any other.
// window.print() goes to the app's print panel: WKWebView has none of its own.
(() => {
  const h = window.webkit.messageHandlers.utopia, post = h.postMessage.bind(h);
  // { op, args, id } in; the app answers the promise (a value, or a rejection with its reason). What exists: call("ping") → { version, bridge, ops, native }.
  let id = 0;
  const call = (op, args) => post({ op: String(op), args: args ?? {}, id: ++id });
  Object.defineProperty(window, "utopiaMac", { value: Object.freeze({ call }) });
  window.print = () => void call("print").catch(() => undefined);
})();
