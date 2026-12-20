import { createEmptyCard, fsrs as scheduler, Rating, State, type Card, type Grade } from "ts-fsrs";
import type { A2uiFunction } from "../../src/a2ui";

// Spaced repetition by the FSRS memory model (ts-fsrs, MIT): a card is plain fields on a row.
type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (v == null ? "" : String(v));

const RATE: Record<string, Grade> = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy, "1": Rating.Again, "2": Rating.Hard, "3": Rating.Good, "4": Rating.Easy };
const CARD = ["due", "stability", "difficulty", "elapsed_days", "scheduled_days", "learning_steps", "reps", "lapses", "state", "last_review"] as const;
const date = (v: unknown, d: Date) => { const t = v ? new Date(str(v)) : d; return Number.isNaN(t.getTime()) ? d : t; };
const cardOf = (r: unknown, now: Date): Card => {
  const o = isRow(r) ? r : {};
  // A blank row (draft zeros, or no review yet) has no memory state: FSRS rejects stability/difficulty <= 0, so it is a new card.
  if (!(Number(o.stability) > 0 && Number(o.difficulty) > 0)) return createEmptyCard(now);
  const state = typeof o.state === "string" ? State[o.state as keyof typeof State] : Number(o.state);
  return { ...createEmptyCard(now), ...Object.fromEntries(CARD.filter((k) => o[k] != null).map((k) => [k, o[k]])), state: state ?? State.New, due: date(o.due, now), ...(o.last_review ? { last_review: date(o.last_review, now) } : {}) } as Card;
};
const plain = (c: Card): Row => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]));
/** The card after a review: just its FSRS fields (due, stability, difficulty, state, reps, lapses, last_review...), to patch into the row. A row without them is a new card. `retention` is the wanted recall (default 0.9). */
export function fsrs(card: unknown, rating: unknown, now = new Date(), retention?: unknown): Row {
  const g = RATE[str(rating).toLowerCase()];
  if (!g) return {};
  return plain(scheduler({ request_retention: Number(retention) || 0.9 }).next(cardOf(card, now), now, g).card);
}
/** What each answer would give, for the buttons: {again, hard, good, easy: {due, days}}. */
export function fsrsNext(card: unknown, now = new Date(), retention?: unknown): Row {
  const r = scheduler({ request_retention: Number(retention) || 0.9 }).repeat(cardOf(card, now), now);
  return Object.fromEntries(([["again", Rating.Again], ["hard", Rating.Hard], ["good", Rating.Good], ["easy", Rating.Easy]] as const).map(([n, g]) => [n, { due: r[g].card.due.toISOString(), days: Math.round((r[g].card.due.getTime() - now.getTime()) / 864e5) }]));
}

export const fsrsFunctions: Record<string, A2uiFunction> = {
  /** The card after a review: fsrs(card: row, rating: "good" | 1-4) → {due, stability, difficulty, state, reps, lapses, last_review...} to patch into the row. */
  fsrs: { returnType: "any", run: ({ card, rating, retention }) => fsrs(card, rating, new Date(), retention) },
  /** What each answer would give a card: fsrsNext(card) → {again, hard, good, easy: {due, days}}. */
  fsrsNext: { returnType: "any", run: ({ card, retention }) => fsrsNext(card, new Date(), retention) },
};
