// The `utopia` command from source: npx tsx scripts/utopia.mts <command> (packages/runner/cli.ts; docs/guide/bots.md).
// One file that needs only Node: npm run utopia:bundle → dist-cli/utopia.mjs (scripts/utopia-bundle.mts).
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

await import("@utopia/runner/node-register");
// The Keychain module has no Node build: secrets go to a 0600 file instead (packages/runner/secrets.node.ts).
const nodeSecrets = pathToFileURL(new URL("../packages/runner/secrets.node.ts", import.meta.url).pathname).href;
registerHooks({ resolve: (spec, ctx, next) => (/(^|\/)native\/secrets$/.test(spec) ? { url: nodeSecrets, shortCircuit: true } : next(spec, ctx)) });
await import("@utopia/runner/cli-main.mts"); // Node resolves a package file only by its full name
