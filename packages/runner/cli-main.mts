// The `utopia` command's body: a file-backed store, the device library, one command. scripts/utopia.mts runs it from source
// (Node hooks map the phone-only packages); scripts/utopia-bundle.mts builds it into one file, dist-cli/utopia.mjs, that needs only Node.
import { fileStore } from "./store.ts";

process.env.UTOPIA_STORE ??= "utopia-data/store.json";
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: fileStore(process.env.UTOPIA_STORE) });
const { run, Refused, USAGE } = await import("./cli.ts");
const { library } = await import("@utopia/device/device");
if (["--help", "-h", "help"].includes(process.argv[2])) {
  console.log(USAGE);
  process.exit(0);
}
try {
  console.log(JSON.stringify(await run(library, process.argv.slice(2))));
  process.exit(0);
} catch (e) {
  const refused = e instanceof Refused;
  console.error(refused ? (e as Error).message : `utopia: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(refused ? 2 : 1);
}
