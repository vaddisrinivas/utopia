// jsdom has no layout: give every element a 400x600 box and report it to onLayout, as a phone screen would.
class Observer { constructor(private cb: (e: { target: Element }[]) => void) {} observe(target: Element) { queueMicrotask(() => this.cb([{ target }])); } unobserve() {} disconnect() {} }
Object.assign(globalThis, { ResizeObserver: Observer });
for (const [k, v] of [["clientWidth", 400], ["clientHeight", 600]] as const) Object.defineProperty(Element.prototype, k, { configurable: true, get: () => v });
Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 400 });
Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get() { return (this as HTMLElement).getAttribute("role") === "listitem" ? 44 : 600; } });
Element.prototype.getBoundingClientRect = function (this: Element) { const h = this.getAttribute("role") === "listitem" ? 44 : 600; return { x: 0, y: 0, left: 0, top: 0, right: 400, bottom: h, width: 400, height: h, toJSON: () => ({}) }; };
