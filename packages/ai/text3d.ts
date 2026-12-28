// Text-to-3D, opt-in (ADR 0023). Two outside services as plain connector data (docs/design/connectors.md): the app lists one in utopia.connectors, the person
// pastes their OWN API key in Settings → Connections, and until they do it can't be called (the consent screen shows "<name> (<host>)"). No key, id or
// default is baked in. The flow (`textTo3D`): make the model from words → poll until it is done → download its glb from the provider's own file host →
// refuse anything that isn't glTF or is over MAX_MODEL_BYTES. The caller keeps the bytes as the app's file (`media:`, packages/native/device.ts keepModel)
// and puts them in a Scene3D or ARScene node (`withModel`). Calls go through whatever `call` the caller gives (connectors.ts runAs: grants, host policy,
// egress log), so tests mock the HTTP layer and nothing here touches a key.
// Docs (read 2026-12-12, Meshy again 2026-12-27): https://docs.meshy.ai/en/api/text-to-3d (the task lives at /openapi/v2/tasks/{id}) · https://developers.tripo3d.ai/en/docs/generation-text-to-model/standard
// (its task query path is not in the page we read: tried against no live service).
import type { Connector } from "@utopia/runtime/connector";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { gltfProblem, MAX_MODEL_BYTES } from "@utopia/blocks/scene3d";
import { netFetch } from "@utopia/net/fetch";
const fetch = netFetch("tools");

const bearer = { type: "bearer", label: "Your API key", help: "From your own account on the provider's site" } as const;
type Obj = Record<string, any>;
type Provider = { api: Connector; files: string[]; prompt: number; id: (r: Obj) => unknown; state: (r: Obj) => "wait" | "done" | "failed"; url: (r: Obj) => unknown };

/** Provider id → its connector, the domains its signed downloads come from, and how to read its answers. `prompt`: the most characters of words it takes. */
export const TEXT_TO_3D: Record<"meshy" | "tripo", Provider> = {
  meshy: {
    api: { id: "meshy", name: "Meshy", icon: "🧊", base: "https://api.meshy.ai", auth: bearer, retry: { max: 2 }, ops: {
      make: { name: "Make a 3D model from words", method: "POST", path: "/openapi/v2/text-to-3d", body: { prompt: "{prompt}", should_texture: true, texture_model: "meshy-7" } },
      status: { name: "Check a model", path: "/openapi/v2/tasks/{id}" },
    } },
    files: ["meshy.ai"], prompt: 800,
    id: (r) => r.result ?? r.id, state: (r) => (r.status === "SUCCEEDED" ? "done" : r.status === "FAILED" || r.status === "CANCELED" ? "failed" : "wait"), url: (r) => r.model_urls?.glb ?? r.output?.model_urls?.glb,
  },
  tripo: {
    api: { id: "tripo", name: "Tripo", icon: "🧊", base: "https://openapi.tripo3d.ai", auth: bearer, retry: { max: 2 }, ops: {
      make: { name: "Make a 3D model from words", method: "POST", path: "/v3/generation/text-to-model", body: { prompt: "{prompt}", model: "{model}" } },
      status: { name: "Check a model", path: "/v3/tasks/{id}" },
    } },
    files: ["tripo3d.ai", "tripo3d.com"], prompt: 1024,
    id: (r) => r.data?.task_id, state: (r) => ((s) => (s === "success" ? "done" : /^(failed|cancelled|banned|expired)$/.test(s) ? "failed" : "wait"))(String(r.data?.status ?? "").toLowerCase()), url: (r) => r.data?.output?.model_url,
  },
};
/** Tripo asks for the model version in every request; this is the one its docs show (a later one can be passed as `model`). */
const TRIPO_MODEL = "v3.1-20260211";

/** "glb" for a binary glTF (magic "glTF"), "gltf" for glTF JSON, else null: nothing else is ever kept as a model. */
export function modelExt(b: Uint8Array): "glb" | "gltf" | null {
  if (b.length > 12 && String.fromCharCode(b[0], b[1], b[2], b[3]) === "glTF") return "glb";
  const head = new TextDecoder().decode(b.slice(0, 4000)).trimStart();
  return head.startsWith("{") && /"asset"\s*:/.test(head) ? "gltf" : null;
}

/** Whether a download link is https on the provider's own file host (a signed link on its CDN), so a reply can't point the download anywhere else. */
export const fileHostOk = (provider: keyof typeof TEXT_TO_3D, url: string) => {
  try { const u = new URL(url); return u.protocol === "https:" && TEXT_TO_3D[provider].files.some((d) => u.hostname === d || u.hostname.endsWith(`.${d}`)); } catch { return false; }
};

export type Io = {
  /** One op of the provider's connector (make, status), with the person's own key behind it. */
  call: (op: "make" | "status", args: Record<string, unknown>) => Promise<unknown>;
  fetch?: typeof fetch;
  /** Waits between checks (a test makes it instant). */
  wait?: (ms: number) => Promise<void>;
  /** How many checks before giving up; 5 s apart. */
  tries?: number;
  model?: string;
};

/** Makes a 3D model from words and returns its bytes: a real glb or gltf of at most MAX_MODEL_BYTES, or an Error in plain words. */
export async function textTo3D(provider: keyof typeof TEXT_TO_3D, prompt: string, io: Io): Promise<{ bytes: Uint8Array; ext: "glb" | "gltf" }> {
  const p = TEXT_TO_3D[provider], f = io.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)), words = prompt.trim();
  if (!words) throw new Error("Say what to make");
  if (words.length > p.prompt) throw new Error(`${p.api.name} takes ${p.prompt} characters at most; this is ${words.length}`);
  const id = p.id((await io.call("make", { prompt: words, ...(provider === "tripo" ? { model: io.model ?? TRIPO_MODEL } : {}) })) as Obj);
  if (typeof id !== "string" || !id) throw new Error(`${p.api.name} didn't start the model`);
  let url: unknown;
  for (let i = 0; ; i++) {
    const r = (await io.call("status", { id })) as Obj, s = p.state(r);
    if (s === "failed") throw new Error(`${p.api.name} couldn't make that model`);
    if (s === "done") { url = p.url(r); break; }
    if (i + 1 >= (io.tries ?? 60)) throw new Error(`${p.api.name} is taking too long; try again in a minute`);
    await (io.wait ?? ((ms) => new Promise((go) => setTimeout(go, ms))))(5000);
  }
  if (typeof url !== "string" || !fileHostOk(provider, url)) throw new Error(`${p.api.name} gave no model file on its own file host`);
  const res = await f(url, { credentials: "omit", redirect: "error" }); // the key never goes here: a signed link needs none
  if (!res.ok) throw new Error(`The model file is gone (${res.status})`);
  if (Number(res.headers.get("content-length")) > MAX_MODEL_BYTES) throw new Error(gltfProblem(new Uint8Array(MAX_MODEL_BYTES + 1)));
  const bytes = new Uint8Array(await res.arrayBuffer()), ext = modelExt(bytes), problem = gltfProblem(bytes);
  if (!ext) throw new Error("That file isn't a glTF model (glb or gltf); nothing was kept");
  if (problem) throw new Error(problem);
  return { bytes, ext };
}

/** The app listing a provider's connector (its own key is pasted in Settings → Connections; none is ever stored in the app). */
export function withConnector(pkg: UtopiaPackage, provider: keyof typeof TEXT_TO_3D): UtopiaPackage {
  const list = pkg.utopia.connectors ?? [], perms = pkg.utopia.permissions ?? [];
  return list.some((c) => (typeof c === "string" ? c : c.id) === provider) ? pkg : { ...pkg, utopia: { ...pkg.utopia, connectors: [...list, TEXT_TO_3D[provider].api], permissions: perms.includes("web") ? perms : [...perms, "web"] } };
}

/** The app with a model node (`src`: a `media:` file, or an https link on a declared host) in its first Scene3D or ARScene, or the one with this component id. */
export function withModel(pkg: UtopiaPackage, src: string, o: { component?: string; id?: string } = {}): UtopiaPackage {
  const next = structuredClone(pkg);
  for (const m of next.messages) {
    if (!("createSurface" in m)) continue;
    const list = m.createSurface.components as unknown as Obj[] | undefined, c = list?.find((x) => (o.component ? x.id === o.component : x.component === "Scene3D" || x.component === "ARScene"));
    if (!c) continue;
    if (Array.isArray(c.nodes)) { c.nodes = [...c.nodes, { id: o.id ?? "model", kind: "model", src, size: c.component === "ARScene" ? 0.4 : 1 }]; return next; }
  }
  throw new Error("No Scene3D or ARScene with a nodes list to put the model in");
}
