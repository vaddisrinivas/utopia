// Types the app file (format.ts) refers to, kept here so spec imports no other package. The runtime modules that check them re-export these names (ADR 0097).
import type { Accepts, Shape } from "./format";

export type Auth = { type: "none" | "bearer" | "header" | "basic" | "query" | "google" | "oauth"; name?: string; label?: string; help?: string; scopes?: string[]; oauth?: OAuth };
/** Sign-in with OAuth 2 and PKCE, no client secret (a public client). `clientId: "ask"`: you enter your own app's id in Settings. `separator`: how scopes join (" ", or "," for Linear). */
export type OAuth = { authorize: string; token: string; clientId: string; scopes?: string[]; separator?: string; params?: Record<string, string> };
/**
 * `type`: a body that is text goes as it is with this content type (`text/calendar` for CalDAV), not as JSON.
 * `watch`: what a Workflows rule `when: "connector"` watches for new items: the field that names each, and the argument that takes the last check's time.
 * `tool` (MCP transport only): the MCP tool this op calls (defaults to the op's `name`, then its key); an MCP op has no `path`, and `body` is the tool's arguments.
 * `about`, `input`, `ro`: an op made from a server's tool list (mcpOps): its description, input JSON Schema, and whether it only reads.
 */
export type Op = {
  name?: string; method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "PROPFIND"; /* PROPFIND: WebDAV */ path?: string; tool?: string; query?: Record<string, unknown>; body?: unknown; type?: string; pick?: string; watch?: { id: string; since?: string }; about?: string; input?: unknown; ro?: true;
  /** Files: a `body` that is only "{file}" and an argument of bytes goes up as the file itself (content type: `type`, else "application/octet-stream"); `form`: a multipart form, an argument of bytes a file part (its name and type: the `name` and `mime` arguments). */
  form?: Record<string, unknown>;
  /** `"bytes"`: the answer comes back as bytes (a download), not parsed. */
  as?: "bytes";
  /** More answers: `cursor` sends the answer's `next` field back as `param`; `link` follows the URL in `next` (else the Link header's rel="next"); `page` counts up `param`. Stops at `max` (5, at most 50) or when there is no next. The items of every page come back as one list. */
  page?: { type: "cursor" | "link" | "page"; param?: string; next?: string; max?: number; all?: boolean };
  /** The answer (after `pick`; each item of a list) reshaped with an A2UI value: `{"id": {"@path": "uid"}, "title": {"@call": "formatString", "args": {"value": "${name}!"}}}`. */
  map?: unknown;
  /** A live stream, not a call: Server-Sent Events, or a WebSocket (browsers can't set its headers: the key goes in the query). Each message is `pick`ed and `map`ped like an answer. Nothing in Utopia opens one yet: a call on it says so. */
  stream?: "sse" | "ws";
};
/**
 * `sign`: every request is signed with the account's key instead of sending it (`auth` then only asks for it: use "basic" for AWS, whose user is the access key id and token the secret key).
 * `hmac`: HMAC of the body (or the path and query, `over: "url"`) under the token, in `header`, as hex (or base64), after `prefix`. `sigv4`: AWS Signature V4 (S3 and the rest of AWS).
 * `retry`: a 429 or 5xx is tried again up to `max` (3) times, waiting what Retry-After says, else `base` (500) ms doubling.
 */
export type Sign = { type: "hmac"; header: string; alg?: "sha1" | "sha256" | "sha512"; over?: "body" | "url"; encoding?: "hex" | "base64"; prefix?: string } | { type: "sigv4"; region: string; service: string };
/** `transport`: how a call is made. `"http"` (default): REST, one op → one request under `base`. `"mcp"`: `base` is an MCP server's Streamable-HTTP endpoint and each op → one `tools/call`. */
export type Connector = { id: string; name: string; icon?: string; base: string; transport?: "http" | "mcp"; auth: Auth; sign?: Sign; retry?: { max?: number; base?: number }; headers?: Record<string, string>; browser?: boolean; ops: Record<string, Op> };

/** A drawing for a widget picture: one of `svg` (markup; `{{name}}`s filled from the line's data), `skia` (drawing commands) or `chart` (a Vega-Lite spec; the line's data fills it), as `picture` draws it. */
export type Draw = { svg?: string; skia?: unknown; chart?: unknown; width?: number; height?: number; background?: string };
/** One line of a widget or home card: a number (`of` makes it a progress), a short text, the first `max` items of a list (an item's `field`, else its first text), or (widgets only) a `picture` of `draw` with the data at `value`. */
export type Part = { kind?: "stat" | "progress" | "text" | "list" | "picture"; label: string; value: string; of?: string; unit?: string; field?: string; max?: number; draw?: Draw };
export type Contributes = {
  /** one of the app's screens, listed under Settings with the app's name */
  settings?: { screen: string; title?: string; icon?: string; summary?: string };
  /** a card on the home screen: lines from the app's data, a tap opens `screen` (else the app) */
  home?: { title?: string; screen?: string; lines: Part[] };
  /** replaces `utopia.widget` with up to 6 lines */
  widget?: Part[];
  /** buttons for the Quick actions widget and Android launcher shortcuts; `phrase` is also what a voice request can say */
  shortcuts?: { label: string; action: string; phrase?: string }[];
  /** shared types this app adds to the registry (a built-in one is never replaced) */
  types?: Record<string, { label: string; fields: Shape; accepts?: Accepts }>;
  /** Discover categories this app adds (and may file itself under) */
  categories?: string[];
  /** extension slots this app exposes (ADR 0067): id → the fields an item filled into it carries; other apps fill them with `fills` */
  slots?: Record<string, { label?: string; fields: Shape; max?: number }>;
  /** items this app adds to other apps' slots, keyed "appId.slotId"; only fields the slot declares survive */
  fills?: Record<string, Record<string, unknown>[]>;
};

export const REL_KINDS = ["one-to-one", "one-to-many", "many-to-many"] as const;
export const ON_DELETE = ["block", "detach", "archive", "cascade"] as const;
export const NORMALIZE = ["trim", "case", "nfc", "space"] as const;
/** A field that holds the id of a row in list `to` (an array of ids for many-to-many). `kind` is how this list relates to `to`: one-to-many means one `to` row has many of these. `onDelete` is what happens to these rows when the `to` row is deleted (default block). */
export type Relation = { to: string; kind: (typeof REL_KINDS)[number]; onDelete?: (typeof ON_DELETE)[number] };
/** A field set no two rows share, compared after `normalize` (default trim, case, nfc). */
export type Unique = { fields: string[]; normalize?: (typeof NORMALIZE)[number][] };
/** A rule over several fields, an expression over /$row/<field> that must be true, with its error shown on `fields`. */
export type Rule = { fields: string[]; rule: unknown; message: string };
/** A process: `field` holds the state; `moves` maps each state to the states it may go to, each with the fields that must be set to go there. */
export type States = { field: string; start: string; moves: Record<string, Record<string, string[]>> };
/** How a list treats its rows: `ordered` (default; the order people see is kept and `move` reorders), `set` (adding a row that equals one already there changes nothing, so merging two copies never doubles it) or `bag` (repeats are fine, order means nothing). */
export const LIST_KINDS = ["ordered", "set", "bag"] as const;
export type ListModel = { kind?: (typeof LIST_KINDS)[number]; relations?: Record<string, Relation>; unique?: Unique[]; required?: string[]; checks?: Rule[]; states?: States };
export type Model = Record<string, ListModel>;

export type Phase = { id: string; turns: "each" | "all" | "one"; label?: string };
export type SessionDef = { phases: Phase[]; rounds?: number; players?: { min?: number; max?: number }; lists?: { sessions?: string; moves?: string } };
