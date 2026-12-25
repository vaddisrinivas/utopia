// The capability registry (ADR 0036, decision 2): what a system app may reach in the shell, registered once.
// A provider is read-only data mounted at /$sys/<name>; an op is a named effect run by {"native": "sys.<name>"}. Each carries
// its own description, so packages/spec/v2/capabilities.json is generated from here (test/capabilities.test.ts keeps them equal).
// An app lists what it uses in `utopia.capabilities`; anything else is refused when its host is built and again on every call,
// and a privileged capability (the default) runs only for a system app.
// Lives in src/shell, not src/utopia: it is the shell's reach into the device (library, sync, storage); packages/runtime/capabilities.ts is the unrelated plugin manifest check.
import { Platform } from "react-native";
import { seeded, type Args, type Lazy, type Params, type Sys, type SysPkg } from "./sys/kit";
import { strings } from "./strings";
import type { JsonObject } from "@utopia/a2ui";
import { screens } from "@utopia/util/libraryPort";

type Opt = { privileged?: boolean };
type Provider = Opt & { kind: "provider"; about: string; read: (p?: Params) => unknown; warm?: (p?: Params) => Promise<void> | undefined | void; reset?: (p?: Params) => void };
type Op = Opt & { kind: "op"; about: string; args: string; run: (a: Args, p?: Params) => unknown; result?: string };

const REG = new Map<string, Provider | Op>();
const add = (name: string, c: Provider | Op) => (REG.has(name) ? (() => { throw new Error(`capability ${name} is already registered`); })() : void REG.set(name, c));

/** Read-only data at /$sys/<name>. `warm`: async reads done once on open; `reset`: forget a visit's screen state. */
export const provide = (name: string, about: string, read: Provider["read"], o: Opt & Pick<Provider, "warm" | "reset"> = {}) => add(name, { kind: "provider", about, read, ...o });
/** Ops under `<prefix>.`: each is `[about, args, run, result?]`; args like "id:string on?:boolean" (`?` optional; string number boolean object array any). A throw's message is toasted. */
export const ops = (prefix: string, table: Record<string, [about: string, args: string, run: Op["run"], result?: string]>, o: Opt = {}) =>
  Object.entries(table).forEach(([n, [about, args, run, result]]) => add(`${prefix}.${n}`, { kind: "op", about, args, run, result, ...o }));

const JSON_TYPE: Record<string, object> = { any: {} };
/** "id:string on?:boolean" as a JSON Schema object. */
const schema = (args: string) => {
  const props: Record<string, object> = {}, required: string[] = [];
  for (const t of args.split(/\s+/).filter(Boolean)) {
    const [k, ty] = t.split(":"), name = k.replace(/\?$/, "");
    props[name] = JSON_TYPE[ty] ?? { type: ty };
    if (!k.endsWith("?")) required.push(name);
  }
  return { type: "object", properties: props, required, additionalProperties: false };
};

// What every system app may read besides its own part: the platform, installed apps, and Utopia's words in the current language.
provide("os", "The platform: web, ios or android", () => Platform.OS as never);
provide("t", "Utopia's own words in the current language, by key", strings);


/** Every capability as an MCP-style definition (name, description, inputSchema): what capabilities.json holds. */
export const describe = () => {
  const all = [...REG].sort(([a], [b]) => a.localeCompare(b));
  return {
    providers: all.flatMap(([name, c]) => (c.kind === "provider" ? [{ name, description: c.about, mount: `/$sys/${name}`, privileged: c.privileged !== false }] : [])),
    ops: all.flatMap(([name, c]) => (c.kind === "op" ? [{ name, description: c.about, native: `sys.${name}`, privileged: c.privileged !== false, inputSchema: schema(c.args), ...(c.result && { result: c.result }) }] : [])),
  };
};
export const registered = () => [...REG.keys()];

/** What one app may reach: its declared list, checked against the registry now and on every call. */
export function scope(declared: readonly string[], system: boolean) {
  const need = (n: string) => {
    const c = REG.get(n);
    if (!c) throw new Error(`No capability ${n}`);
    if (!declared.includes(n)) throw new Error(`${n} is not declared in this app's capabilities`);
    if (c.privileged !== false && !system) throw new Error(`${n} is only for Utopia's own apps`);
    return c;
  };
  let got: [string, Provider][] | undefined; // checked on first use, so registration order between files does not matter
  const ps = () => (got ??= declared.map((n) => [n, need(n)] as const).filter((x): x is [string, Provider] => x[1].kind === "provider"));
  return {
    /** The /$sys mount: each declared provider under its name. */
    state: (p?: Params): JsonObject => Object.fromEntries(ps().map(([n, c]) => [n, (c.read(p) ?? {}) as never])),
    run: (n: string, a?: Args, p?: Params) => { const c = need(n); if (c.kind !== "op") throw new Error(`${n} is not an op`); return c.run(a ?? {}, p); },
    warm: (p?: Params) => Promise.all(ps().map(([, c]) => c.warm?.(p))).then(() => undefined),
    reset: (p?: Params) => ps().forEach(([, c]) => c.reset?.(p)),
  };
}

/** A system app on the registry: `id`'s own provider is its /$sys/<id>; its own ops (`<id>.<op>`) are its `ops`; `seed` is the first screen's starting data (read each time it opens). */
export function system(id: string, app: SysPkg | Lazy, seed?: () => JsonObject): Sys {
  screens.add(`sys-${id}`);
  const pkg = () => ("get" in app ? app.get() : app), declared = () => ("get" in app ? app.caps : app.utopia.capabilities ?? []); // a lazy app's capabilities are known before its package loads
  let sc: ReturnType<typeof scope> | undefined;
  const scoped = () => (sc ??= scope(declared(), true)), mine = () => declared().filter((n) => n.startsWith(`${id}.`) && REG.get(n)?.kind === "op");
  return {
    get app() { return seed ? seeded(pkg(), seed()) : pkg(); },
    load: "get" in app ? app.load : undefined, ready: "get" in app ? app.ready : undefined,
    mount: (p) => scoped().state(p), run: (n, a, p) => scoped().run(n, a, p),
    state: (p) => scoped().state(p)[id],
    get ops() { return Object.fromEntries(mine().map((n) => [n.slice(id.length + 1), (a: Args, p?: Params) => scoped().run(n, a, p)])); },
    warm: (p) => scoped().warm(p), reset: (p) => scoped().reset(p),
  };
}
