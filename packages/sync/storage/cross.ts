// ADR 0066: cross-app queries. An app reads another app's collection only if a capability says so (ADR 0065); the check is the caller's `allowed`.
import type { Doc, Query, Resolve } from "../../../spec/v3/storage";
import { joinRows, type JoinPage, type Rich } from "./relations";

export type Allowed = (by: string, app: string, collection: string) => boolean;

/** `by` is the app asking. `resolve` is the workspace's (app, collection) -> Adapter lookup. */
export function crossApp(resolve: Resolve, workspace: string, allowed: Allowed) {
  const open = (by: string, app: string, collection: string) => {
    if (by !== app && !allowed(by, app, collection)) throw new Error(`${by} hasn't been given access to ${app}'s ${collection}.`);
    return resolve(workspace, app, collection);
  };
  return {
    query: (by: string, app: string, collection: string, q?: Query) => open(by, app, collection).query(collection, q),
    /** `field` is a relation declared by `app` on `collection`; its `to` may be "otherApp/collection". Both sides are checked. */
    async join(by: string, app: string, collection: string, field: string, q?: Query): Promise<JoinPage> {
      const from = open(by, app, collection) as Rich, rel = from.schema?.relations.find((r) => r.from === collection && r.field === field);
      if (!rel) throw new Error(`"${field}" isn't linked to anything.`);
      const [toApp, toColl] = rel.to.includes("/") ? [rel.to.slice(0, rel.to.indexOf("/")), rel.to.slice(rel.to.indexOf("/") + 1)] : [app, rel.to];
      return joinRows(from, open(by, toApp, toColl), rel, q, toColl);
    },
    get: (by: string, app: string, collection: string, id: string): Promise<Doc | undefined> => open(by, app, collection).get(collection, id),
  };
}
