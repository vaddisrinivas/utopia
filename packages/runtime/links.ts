import type { A2uiFunction } from "@utopia/a2ui";
import { isObj as isRow } from "@utopia/util/obj";

// A row that belongs to another row keeps that row's id beside its name: field `kid` holds the name, `kidId` the id.
// The id decides. A row with a name only (saved before, from another app, or a name two things share) is matched by its name, as it always was.
type Row = Record<string, unknown>;
const rowList = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isRow) : []);
const keyOf = (v: unknown, d: string) => (typeof v === "string" && v ? v : d);
const filled = (v: unknown) => v !== undefined && v !== null && v !== "";

/** The id of the row in `to` that `name` means: `id` when that row still has the name, else the only row with it, else "" (none, or more than one: nobody guesses). */
export function linkId(to: unknown, name: unknown, by?: unknown, id?: unknown): unknown {
  const named = filled(name) ? rowList(to).filter((r) => r[keyOf(by, "name")] === name) : [];
  return (filled(id) ? named.find((r) => r.id === id) : undefined)?.id ?? (named.length === 1 ? named[0].id : "");
}
/** The rows whose `field` belongs to the thing with this id and name. */
export const linked = (list: unknown, field: unknown, id: unknown, name: unknown): Row[] =>
  rowList(list).filter((r) => { const f = keyOf(field, ""), own = r[`${f}Id`]; return filled(own) ? own === id : filled(name) && r[f] === name; });
/**
 * The list with the id written beside each name: for a migration, and before a rename. A row that has an id, and a name nobody or two things have, stay as they are.
 * `within`: only a thing with the same value in this field counts (people of the same trip). `id` and `name`: the rows of that thing then take this new name. `as`: the id's field, when it isn't `<field>Id`.
 */
export function link(list: unknown, field: unknown, to: unknown, { by, within, id, name, as }: Row = {}): unknown {
  if (!Array.isArray(list)) return list;
  const f = keyOf(field, ""), idOf = keyOf(as, `${f}Id`), at = (r: Row, k: unknown) => JSON.stringify([r[keyOf(k, "name")], within ? r[String(within)] : 0]), ids = new Map<string, unknown>();
  for (const r of rowList(to)) ids.set(at(r, by), ids.has(at(r, by)) ? "" : r.id);
  return list.map((r) => {
    if (!isRow(r)) return r;
    const own = filled(r[idOf]) ? r[idOf] : filled(r[f]) ? ids.get(at(r, f)) : undefined;
    if (!filled(own)) return r;
    const says = filled(id) && own === id && filled(name) ? name : r[f];
    return own === r[idOf] && says === r[f] ? r : { ...r, [f]: says, [idOf]: own };
  });
}

export const linkFunctions: Record<string, A2uiFunction> = {
  /** The id to keep beside a name: linkId(list: /clients, name: /draft/client, id: /draft/clientId) → the row meant, or "" when none or two have the name. */
  linkId: { returnType: "any", run: ({ list, name, by, id }) => linkId(list, name, by, id) },
  /** The rows that belong to one thing: linked(list: /entries, field: "client", id: /view/c/id, name: /view/c/name) reads `clientId`, else `client`. */
  linked: { returnType: "any", run: ({ list, field, id, name }) => linked(list, field, id, name) },
  /** The list with `<field>Id` filled in where one thing has the name: link(list: /entries, field: "client", to: /clients); with id and name, its rows take the new name. */
  link: { returnType: "any", run: ({ list, field, to, ...rest }) => link(list, field, to, rest) },
};
