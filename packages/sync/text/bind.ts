// Live text over sync (RELEASE-2.7 L49, ADR 0069): each Yjs update is one row in the app's own list, so it travels with the library like any other data (merged by id, never
// overwritten), and a finished sync (or another tab's save) applies the rows this device lacks. `Y.applyUpdate` is idempotent, so a row seen twice is harmless.
import type { Adapter } from "../../../spec/v3/storage";
import { library } from "@utopia/util/libraryPort";
import { LiveText } from "./index";

type Row = { id: string; doc: string; u: string };
const rows = (app: string, list: string): Row[] => { const v = library.data(app)?.[list]; return Array.isArray(v) ? (v as Row[]) : []; };

/** An adapter over one list of the app's data: just the two calls LiveText makes. */
const listStore = (app: string, list: string): Adapter => ({
  put: async (_c: string, r: Row) => { if (!rows(app, list).some((x) => x.id === r.id)) library.save(app, { ...(library.data(app) ?? {}), [list]: [...rows(app, list), r] }); },
  query: async (_c: string, o: { where?: { doc?: string } }) => ({ rows: rows(app, list).filter((r) => !o.where?.doc || r.doc === o.where.doc) }),
}) as unknown as Adapter;

/** A LiveText for document `name` kept in `app`'s `list`: loaded now, and re-loaded after every sync so other devices' edits arrive. Returns it and what stops the listening. */
export async function liveText(app: string, user: string, name = "doc", list = "liveText") {
  const lt = new LiveText(user, listStore(app, list), name);
  await lt.load();
  const off = library.onSynced(() => void lt.load());
  return { text: lt, stop: off };
}
