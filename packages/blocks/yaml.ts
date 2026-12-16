import { parse, stringify } from "yaml";

/** App files and workflows are stored, shared and signed as JSON, but read from JSON or YAML (`.utopia.yaml`, pasted text): JSON first, else YAML. */
export function parseText(text: string): unknown {
  const t = text.replace(/^﻿/, "");
  try {
    return JSON.parse(t);
  } catch (e) {
    try {
      return parse(t, { maxAliasCount: 20 });
    } catch (y) {
      throw new Error(`Not JSON or YAML: ${((/^\s*[{[]/.test(t) ? e : y) as Error).message.split("\n")[0]}`);
    }
  }
}
/** The same value as readable YAML. */
export const toYaml = (v: unknown) => stringify(v, { lineWidth: 0 });

/** An app file as it is saved, shared and shown (ADR 0077): YAML with a header comment. The same data as the JSON; JSON is still read everywhere. */
export const appYaml = (app: { name?: unknown }) => `# ${String(app.name ?? "Utopia app")}: a Utopia app (YAML, the same data as .utopia.json). Edit it and open it in Utopia, or run utopia-check on it.\n${toYaml(app)}`;
