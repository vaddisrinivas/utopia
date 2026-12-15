// What a custom build's bundle holds in place of a library its profile leaves out (metro.config.js, UTOPIA_STUB): importing it works,
// using anything from it says so. The app's own switches (packages/runtime/build.ts) keep it from being reached in the first place.
const off = function () { throw new Error("This build leaves that feature out"); };
module.exports = new Proxy(off, { get: (_, k) => (k === "__esModule" ? false : off) });
