// A live update is text, not bytecode: an app file written as code is compiled the first time it is read, and Search reads a thousand (metro.config.js uses this for updates alone).
// JSON.parse of one long string reads the same value many times faster. In bytecode it would only make the installer bigger.
const { Buffer } = require("node:buffer");
const base = require(require("expo/metro-config").getDefaultConfig(require.resolve("../package.json").slice(0, -13)).transformerPath); // Expo's own
/** A module that gives `v`: its JSON in single quotes, so none of its double quotes needs a backslash. */
const code = (v) => `module.exports = JSON.parse('${JSON.stringify(v).replace(/[\\']/g, "\\$&")}');`;
const APP = /(^|[\\/])apps[\\/].*\.utopia\.json$/;
module.exports = {
  ...base,
  code,
  getCacheKey: (config) => `${base.getCacheKey(config)}-app-json-1`,
  transform: (config, root, file, data, options) =>
    APP.test(file) && options.platform !== "web"
      ? base.transform(config, root, `${file}.js`, Buffer.from(code(JSON.parse(data.toString("utf8")))), options)
      : base.transform(config, root, file, data, options),
};
