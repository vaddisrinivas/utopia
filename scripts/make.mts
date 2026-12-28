// Usage: tsx scripts/make.mts "app description" [...more] → apps/<id>.utopia.json (OPENAI_API_KEY, else Microsoft Foundry creds, from env)
import { AnthropicFoundry } from "@anthropic-ai/foundry-sdk";
import { existsSync, writeFileSync } from "node:fs";
import type { AI } from "@utopia/ai/ai";
import { freeId } from "./lib/catalog";

await import("@utopia/runner/node-register"); // the AI code reaches device code, which needs the phone-only packages stood in
const { MODEL, client, generate } = await import("@utopia/ai/ai");
const { v1to2 } = await import("@utopia/spec/src/v1to2");
const { schemaUrl } = await import("@utopia/util/brand");

const descriptions = process.argv.slice(2);
if (!descriptions.length || descriptions.some((a) => a.startsWith("-"))) {
  console.log('usage: npm run make -- "app description" [...more]   writes apps/<id>.utopia.json\nneeds OPENAI_API_KEY, else Microsoft Foundry credentials, in the environment');
  process.exit(descriptions.includes("--help") || descriptions.includes("-h") ? 0 : 1);
}

/** Foundry has no browser path, so the script brings its own SDK. */
const foundry = (f = new AnthropicFoundry()): AI => ({
  name: "Foundry",
  reply: async (messages, effort, system) => {
    const msg = await f.messages.stream({ model: MODEL, max_tokens: 64000, output_config: { effort }, system, messages }).finalMessage();
    if (msg.stop_reason !== "end_turn") throw new Error(`Stopped: ${msg.stop_reason}`);
    return msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  },
});
const ai: AI = process.env.OPENAI_API_KEY ? client(process.env.OPENAI_API_KEY)! : foundry();
for (const description of descriptions) {
  const t = Date.now();
  const pkg = await generate(ai, description, undefined, (s) => console.error(s));
  pkg.utopia.id = freeId(pkg.utopia.id, (id) => existsSync(`apps/${id}.utopia.json`) || existsSync(`apps/presets/${id}.preset.json`)); // never over an app that is there
  writeFileSync(`apps/${pkg.utopia.id}.utopia.json`, JSON.stringify({ $schema: schemaUrl(), ...v1to2(pkg as never) }, null, 1));
  console.log(`${pkg.utopia.icon} ${pkg.name} → apps/${pkg.utopia.id}.utopia.json (${((Date.now() - t) / 1000).toFixed(0)}s)`);
}
