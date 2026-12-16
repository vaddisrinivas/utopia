// ADR 0066: TinyBase backend (default, small data): one table per collection, one row per doc, the doc as JSON in a cell.
import { createStore, type Store } from "tinybase";
import type { Doc } from "../../../spec/v3/storage";
import { Base } from "./base";

class TinyBase extends Base {
  readonly backend = "tinybase" as const;
  constructor(private s: Store) { super(); }
  protected read = async (c: string, id: string) => { const j = this.s.getCell(c, id, "json"); return typeof j === "string" ? (JSON.parse(j) as Doc) : undefined; };
  protected write = async (c: string, d: Doc) => void this.s.setRow(c, d.id, { json: JSON.stringify(d) });
  protected remove = async (c: string, id: string) => void this.s.delRow(c, id);
  protected all = async (c: string) => Object.values(this.s.getTable(c)).map((r) => JSON.parse(String(r.json)) as Doc);
  close = async () => {};
}
export const tinybaseAdapter = (store: Store = createStore()) => new TinyBase(store);
