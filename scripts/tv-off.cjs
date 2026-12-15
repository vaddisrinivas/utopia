// What the Apple TV bundle holds in place of a library with no tvOS build (metro.config.js, scripts/tvos-off.json): importing works, a call does nothing and
// gives null, a component draws nothing. The device descriptor already tells apps a TV has no camera, haptics or sensors (packages/runtime/descriptor.ts).
const inert = function () { return null; };
module.exports = new Proxy(inert, { get: (_, k) => (k === "__esModule" ? false : inert) });
