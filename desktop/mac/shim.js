// window.utopiaMac.call(op, args) → Promise: the page's one door to the Mac app (bridge.swift), added at document start.
// Frozen and the only global it adds; the app answers only its own pages, so this is no key on any other.
// window.print() goes to the app's print panel: WKWebView has none of its own.
(() => {
  const h = window.webkit.messageHandlers.utopia, post = h.postMessage.bind(h);
  Object.defineProperty(window, "utopiaMac", { value: Object.freeze({ call: (op, args) => post({ op: String(op), args: args ?? {} }) }) });
  window.print = () => void post({ op: "print", args: {} }).catch(() => undefined);
})();
