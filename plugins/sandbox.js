// The quickjs-ng sandbox (modules/utopia-sandbox, ADR 0071): C++20 and the vendored interpreter on iOS, a CMake build on Android. No permissions: plugins only get host functions.
const { withPodfileProperties } = require("expo/config-plugins");
const path = require("path");
const fs = require("fs");

module.exports = (config) =>
  withPodfileProperties(config, (c) => {
    const dir = path.join(__dirname, "..", "modules", "utopia-sandbox", "vendor", "quickjs-ng");
    if (!fs.existsSync(path.join(dir, "quickjs.c"))) throw new Error("utopia-sandbox: run scripts/fetch-quickjs-ng.sh first (vendor/quickjs-ng is missing)");
    c.modResults["utopiaSandbox.enabled"] = "true";
    return c;
  });
