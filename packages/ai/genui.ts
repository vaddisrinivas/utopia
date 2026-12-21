// Generative UI (RELEASE-2.7 §16, ADR 0065): the assistant answers with an A2UI screen (a form, a dashboard, a quick answer). Nothing it makes runs as code:
// the screen is checked against the basic catalog by the A2UI processor, outside links and pictures are refused (no way to send data out through a URL),
// and every button may only fire an event named for a capability the agent is granted (a risky one still waits for the person's tap).
import { basicCatalogSpec, MessageProcessor, parseScreenFile, type ComponentDef, type ScreenFile } from "@utopia/a2ui";
import { CATALOG_ID } from "@utopia/runtime/package";
import { grantAllows } from "@utopia/runtime/perms";
import { tapped } from "@utopia/runtime/guard";

const MAX_BYTES = 100_000, URLISH = /^\s*(https?:|\/\/|data:text|javascript:)/i;
export type Screen = { ok: true; screen: ScreenFile; actions: string[] } | { ok: false; text: string };

/** Every string a component carries, with where it is (for the link check). */
const walk = (v: unknown, f: (s: string, key: string) => void, key = ""): void => {
  if (typeof v === "string") f(v, key);
  else if (Array.isArray(v)) v.forEach((x) => walk(x, f, key));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, f, k);
};

/** The screen as the agent made it, or why it can't be shown. `grants` are the agent's: a button may name only a capability inside them. */
export function genScreen(input: unknown, grants: string[]): Screen {
  let screen: ScreenFile;
  try { screen = parseScreenFile(input); } catch (e) { return { ok: false, text: (e as Error).message }; }
  if (JSON.stringify(screen).length > MAX_BYTES) return { ok: false, text: "That screen is too big to show." };
  const proc = new MessageProcessor({ catalogs: [basicCatalogSpec], limits: { componentsPerSurface: 200, surfaces: 1, messagesPerBatch: 50 } });
  const errors = proc.process(screen.messages);
  if (errors.length) return { ok: false, text: `The screen isn't valid: ${errors[0].message}` };
  const actions: string[] = [];
  for (const id of proc.surfaceIds()) for (const c of Object.values(proc.getSurface(id)!.components) as ComponentDef[]) {
    let bad = "";
    const { action: _a, ...look } = c;
    walk(look, (s, k) => { if (/^(url|src|href|link)$/i.test(k) && URLISH.test(s)) bad = `${c.id} links outside (${k}).`; });
    const a = c.action as { event?: { name?: unknown }; functionCall?: unknown } | undefined;
    if (a?.functionCall) bad ||= `${c.id} runs a function: buttons may only send events.`;
    if (a?.event) {
      const name = String(a.event.name ?? "");
      if (!grantAllows(grants, name)) bad ||= `${c.id} calls ${name || "something"}, which this agent isn't granted.`;
      else actions.push(name);
    }
    if (bad) return { ok: false, text: bad };
  }
  return { ok: true, screen, actions };
}

/** A button on a generated screen was tapped: the capability it names runs only inside the agent's grants, and a risky one needs `approved` (the person's tap, already given in the screen). */
export async function genAction(grants: string[], name: string, args: unknown, run: (cap: string, args: unknown) => Promise<{ ok: boolean; text: string }>, approved = false) {
  if (!grantAllows(grants, name)) return { ok: false, text: `${name} isn't granted to this agent.` };
  if (tapped(name) && !approved) return { ok: false, text: `${name} needs your tap first.` };
  return run(name, args);
}

/** A checked screen as a throw-away app for the renderer's AppPreview (the chat draws it inline): no capabilities, no saving, nothing of the person's data; the buttons are inert there. */
export const screenApp = (screen: ScreenFile): string => JSON.stringify({
  spec: "2", name: screen.name, description: screen.description || screen.name, utopia: { id: "sys-genui", icon: "creation", capabilities: [], actions: {} },
  messages: (screen.messages as { createSurface?: object }[]).map((m) => (m.createSurface ? { ...m, createSurface: { ...m.createSurface, catalogId: CATALOG_ID } } : m)),
});
