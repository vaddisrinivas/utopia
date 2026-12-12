// Stands in for a phone-only package in the runner: any import is an inert function, any property of it too.
const inert = new Proxy(function () {}, { get: (_, k) => (k === "__esModule" ? false : k === "then" ? undefined : k === Symbol.toPrimitive ? () => "" : inert), apply: () => inert, construct: () => inert });
module.exports = inert;
