// Live text (RELEASE-2.7 L49): a Yjs text shared between devices, with cursors and comments that follow the text.
// Persistence reuses the storage Adapter (one doc per update, so nothing is ever overwritten); transport is whatever carries `onUpdate` bytes.
import * as Y from "yjs";
import { b64, unb64 } from "@utopia/blocks/base64";
import type { Adapter } from "../../../spec/v3/storage";

export type Cursor = { user: string; anchor: unknown; head: unknown };
export type Comment = { id: string; user: string; body: string; from: unknown; to: unknown; resolved?: boolean };

export class LiveText {
  readonly doc = new Y.Doc();
  private text = this.doc.getText("t");
  private cursors = this.doc.getMap<Cursor>("cursors");
  private comments = this.doc.getMap<Comment>("comments");
  private n = 0;
  private pending: Promise<unknown> = Promise.resolve();
  constructor(readonly user: string, private store?: Adapter, private name = "doc") {
    this.doc.on("update", (u: Uint8Array, origin: unknown) => {
      if (origin === "load" || !this.store) return;
      const id = `${this.name}:${this.doc.clientID}:${this.n++}`;
      this.pending = this.pending.then(() => this.store!.put("text", { id, doc: this.name, u: b64(u) }));
    });
  }
  /** Applies every saved update (no-op for ones already in). */
  async load() {
    if (!this.store) return;
    for (const r of (await this.store.query("text", { where: { doc: this.name } })).rows) Y.applyUpdate(this.doc, unb64(r.u as string), "load");
  }
  /** Everything written so far is stored. */
  flush = () => this.pending;
  get value() { return this.text.toString(); }
  insert = (pos: number, s: string) => this.text.insert(pos, s);
  remove = (pos: number, len: number) => this.text.delete(pos, len);
  /** Bytes to send to other devices after each change; `apply` takes the other side's. */
  onUpdate(fn: (u: Uint8Array) => void) { const h = (u: Uint8Array, o: unknown) => o !== "remote" && o !== "load" && fn(u); this.doc.on("update", h); return () => this.doc.off("update", h); }
  apply = (u: Uint8Array) => Y.applyUpdate(this.doc, u, "remote");
  /** What the other side lacks (their state vector in), for catching up after being offline. */
  state = () => Y.encodeStateVector(this.doc);
  diff = (sv: Uint8Array) => Y.encodeStateAsUpdate(this.doc, sv);
  private rel = (i: number) => Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(this.text, i));
  private abs = (r: unknown) => Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(r), this.doc)?.index ?? 0;
  /** Where this user is; follows the text as others edit. */
  setCursor(anchor: number, head = anchor) { this.cursors.set(this.user, { user: this.user, anchor: this.rel(anchor), head: this.rel(head) }); }
  cursorsNow = () => [...this.cursors.values()].map((c) => ({ user: c.user, anchor: this.abs(c.anchor), head: this.abs(c.head) }));
  /** A comment on a range; it stays on the same words as text moves around it. */
  comment(body: string, from: number, to: number) {
    const id = `${this.user}-${this.doc.clientID}-${this.comments.size}-${Date.now()}`;
    this.comments.set(id, { id, user: this.user, body, from: this.rel(from), to: this.rel(to) });
    return id;
  }
  resolve(id: string) { const c = this.comments.get(id); if (c) this.comments.set(id, { ...c, resolved: true }); }
  commentsNow = () => [...this.comments.values()].map((c) => ({ id: c.id, user: c.user, body: c.body, from: this.abs(c.from), to: this.abs(c.to), resolved: !!c.resolved }));
}
