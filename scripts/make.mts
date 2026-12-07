// Usage: tsx scripts/make.mts "app description" [...more] → apps/<id>.utopia.json (OPENAI_API_KEY, else Microsoft Foundry creds, from env)
import { AnthropicFoundry } from "@anthropic-ai/foundry-sdk";
import { writeFileSync } from "node:fs";
import type Anthropic from "@anthropic-ai/sdk";
import { client, generate, type AI } from "../src/utopia/ai";

const ai: AI = process.env.OPENAI_API_KEY ? client(process.env.OPENAI_API_KEY) : (new AnthropicFoundry() as unknown as Anthropic);
for (const description of process.argv.slice(2)) {
  const t = Date.now();
  const pkg = await generate(ai, description, undefined, (s) => console.error(s));
  writeFileSync(`apps/${pkg.utopia.id}.utopia.json`, JSON.stringify(pkg, null, 1));
  console.log(`${pkg.utopia.icon} ${pkg.name} → apps/${pkg.utopia.id}.utopia.json (${((Date.now() - t) / 1000).toFixed(0)}s)`);
}
