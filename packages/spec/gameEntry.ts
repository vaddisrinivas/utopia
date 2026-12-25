// A web game's entry (docs/decisions/0026-sealed-web-games.md): what it is, where it came from, its pinned files and what it needs.
// The one shape the catalog, "Add a game", the publish script and the runtime all read. Loose, so a newer Utopia may add a field.
import { slug as slugOf } from "@utopia/util/text";
import { shaHex } from "@utopia/util/hash";
const slug = (s: string) => slugOf(s, { max: 40, fallback: "game" });
import { UserError } from "@utopia/util/say";
import { z } from "zod";

/** Permissive licences only (ADR 0026), as SPDX ids. */
export const LICENCES = ["MIT", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "ISC", "Zlib", "CC0-1.0", "CC-BY-3.0", "CC-BY-4.0"] as const;
/** All a game's files together: 64 MB. */
export const MAX_BYTES = 64 * 2 ** 20;
const MAX_FILES = 2000;

/** A path inside the game: relative, no `..`, no backslash or scheme. */
const path = z.string().min(1).max(200).refine((p) => !/^\/|\\|:|(^|\/)\.\.?(\/|$)|\/\/|\/$|[\0-\x1f?#]/.test(p), "must be a plain relative path"); // error-ok: one schema rule with one message, not several causes folded
/** A host the game may reach: a lowercase DNS name, no scheme, port or wildcard. */
const host = z.string().max(253).regex(/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/, "must be a plain host name such as cdn.example.com");

export const gameEntry = z.looseObject({
  name: z.string().min(1).max(80),
  description: z.string().max(400),
  repo: z.string().regex(/^https:\/\/(github\.com|gitlab\.com|codeberg\.org)\/[\w.-]+\/[\w.-]+$/, "must be https://github.com/<owner>/<repo>"),
  commit: z.string().regex(/^[0-9a-f]{40}$/, "must be a full 40-character commit hash"),
  licence: z.enum(LICENCES, "that licence isn't on the permissive list (MIT, BSD, Apache-2.0, ISC, Zlib, CC0, CC-BY)"),
  credit: z.string().min(1).max(200),
  entry: path,
  files: z.array(z.looseObject({ path, sha256: z.string().regex(/^[0-9a-f]{64}$/), bytes: z.int().min(0).max(MAX_BYTES) })).min(1).max(MAX_FILES),
  hosts: z.array(host).max(20).default([]),
  inputs: z.array(z.enum(["touch", "keyboard", "mouse", "gamepad", "tilt", "xr"])).default([]),
  targets: z.looseObject({ devices: z.array(z.enum(["phone", "tablet", "desktop", "web", "headset"])).optional(), input: z.array(z.string()).optional(), orientation: z.string().optional(), bestOn: z.array(z.string()).optional() }).optional(),
  needs: z.looseObject({ xr: z.boolean().optional(), motion: z.boolean().optional(), fullscreen: z.boolean().optional() }).default({}),
  category: z.enum(["2D", "3D", "AR", "VR"]),
  thumbnail: path,
}).superRefine((e, ctx) => {
  const paths = e.files.map((f) => f.path), bad = (m: string, p: (string | number)[]) => ctx.addIssue({ code: "custom", message: m, path: p });
  if (new Set(paths).size !== paths.length) bad("a file is listed twice", ["files"]);
  if (!paths.includes(e.entry)) bad("the entry isn't one of the files", ["entry"]);
  if (!paths.includes(e.thumbnail)) bad("the thumbnail isn't one of the files", ["thumbnail"]);
  if (e.files.reduce((n, f) => n + f.bytes, 0) > MAX_BYTES) bad("the files add up to more than 64 MB", ["files"]);
});
export type GameEntry = z.infer<typeof gameEntry>;

/** Reads an entry from JSON text or an object; throws one plain sentence naming the first problem. */
export function parseEntry(input: unknown): GameEntry {
  let v = input;
  if (typeof v === "string") {
    try { v = JSON.parse(v); } catch { throw new UserError("That isn't a game entry: it isn't JSON"); } // error-ok: the JSON parser's position means nothing to a person
  }
  const r = gameEntry.safeParse(v);
  if (!r.success) { const i = r.error.issues[0]; throw new UserError("That isn't a usable game entry: {where}{why}", { where: i.path.length ? `${i.path.join(".")} ` : "", why: i.message }); }
  return r.data;
}

/** A game's id: its name and a short hash of its repository, so a new commit keeps the saves and two games named alike stay apart. */
export const gameId = (e: Pick<GameEntry, "name" | "repo">) => `${slug(e.name)}-${shaHex(new TextEncoder().encode(e.repo), 6)}`;
/** The hidden apps that hold a game's saves, scores and room (src/games/store.ts) are named `wg-…`: lists of the person's apps leave them out, as they do a shared workspace's list. */
export const isGameApp = (id: string) => id.startsWith("wg-") || isWorkspaceList(id);
/** A shared workspace's list of apps (ADR 0167): `ws-` and the workspace's id, 16 hex characters (`newId`). The templates `ws-date-title` and the like are ordinary apps. */
export const isWorkspaceList = (id: string) => /^ws-[0-9a-f]{16}$/.test(id);
export const hex = (b: Uint8Array) => shaHex(b);

/** What a game would like, in plain lines: the permission screen shows exactly these, and the runtime grants nothing more. */
export const asks = (e: Pick<GameEntry, "hosts" | "needs">): string[] => [
  e.hosts.length ? `Connect to ${e.hosts.join(", ")}` : "Stay offline: no network at all",
  ...(e.needs.xr ? ["Use VR or AR (spatial tracking)"] : []),
  ...(e.needs.motion ? ["Read your device's motion sensors"] : []),
  ...(e.needs.fullscreen ? ["Go full screen"] : []),
  "Keep one save (1 MB at most) and its best scores",
  "Share small room state and scores with friends you invite, through your sync relay",
  "Nothing else: no apps, data, files, camera, microphone or accounts",
];
