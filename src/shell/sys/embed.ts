import { closest, embed } from "../../../packages/ai/embed";
import { rank as byWords } from "../../../packages/runtime/search";
import { ops } from "../capabilities";

/** By meaning when the embed tool is there, else by shared words (what matching did before it). */
const rank = async (query: string, items: string[], max: number) => {
  try { return { by: "meaning", hits: await closest(query, items, max) }; } catch {
    return { by: "words", hits: byWords(items.map((t, i) => ({ t, i })), query, (x) => x.t, max).map((x) => ({ i: x.i, score: 1 })) };
  }
};
// `embed`: meaning, for any app that lists it (ADR 0039).
ops("embed", {
  text: ["Turn texts into vectors (unit length), by meaning; fails when the embed tool isn't available", "texts:array", async (a) => (await embed(a.texts as string[])).map((v) => [...v]), "array"],
  rank: ["Order items by how close they are to the query in meaning (by words when the embed tool isn't available): hits of {i: index in items, score}, and which way it was done", "query:string items:array max?:number", (a) => rank(String(a.query), (a.items as unknown[]).map(String), Number(a.max) || 10), "object"],
}, { privileged: false });
