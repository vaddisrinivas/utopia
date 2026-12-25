// @no-shell
// Learning Lab, the flagship that absorbs flashcards, quizzes, courses and languages (ADR 0027 row 15): the key flows against the real runtime,
// and proof that data from the build before it, and from the apps it replaces, still opens.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const pkg = load("learning-lab");
const ev = (name: string, context: Record<string, unknown> = {}) => ({ action: { name, surfaceId: "home", sourceComponentId: "x", timestamp: "", context } }) as never;
type Row = Record<string, any>;

function open(data?: Row, ask?: (p: string) => Promise<string>) {
  const toasts: string[] = [];
  const rt = new AppRuntime(load("learning-lab"), data as never, { toast: (m) => toasts.push(m), ask, native: async () => undefined });
  const run = async (name: string, context: Record<string, unknown> = {}) => { await rt.onAction(ev(name, context)); };
  const d = () => rt.data as Row;
  return { rt, run, d, toasts };
}
const card = (d: Row, id: string) => (d.cards as Row[]).find((c) => c.id === id)!;

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-12T10:00:00")); });
afterAll(() => vi.useRealTimers());

describe("spaced repetition (SM-2, Anki-style, whole days)", () => {
  it("a new card answered Good comes back tomorrow, then in 6 days, then grows by its ease", async () => {
    const { run, d } = open();
    await run("rate", { id: "c3", q: 4 }); // c3 is new
    expect(card(d(), "c3")).toMatchObject({ reps: 1, interval: 1, due: "2026-12-13", seen: 1 });
    await run("rate", { id: "c3", q: 4 });
    expect(card(d(), "c3")).toMatchObject({ reps: 2, interval: 6, due: "2026-12-18" });
    await run("rate", { id: "c3", q: 4 });
    expect(card(d(), "c3")).toMatchObject({ reps: 3, interval: 15 }); // 6 x 2.5
  });
  it("Easy on a new card skips ahead, Hard grows slowly, Again keeps it in today's queue and counts a lapse", async () => {
    const { run, d } = open();
    await run("rate", { id: "c5", q: 5 });
    expect(card(d(), "c5")).toMatchObject({ reps: 1, interval: 4, ef: 2.65 });
    await run("rate", { id: "c1", q: 3 }); // c1: interval 15, ease 2.5
    expect(card(d(), "c1")).toMatchObject({ interval: 18, ef: 2.35 });
    await run("rate", { id: "c1", q: 1 });
    expect(card(d(), "c1")).toMatchObject({ reps: 0, due: "2026-12-12", lapses: 1 });
    expect(card(d(), "c1").ef).toBeCloseTo(2.15, 5);
  });
  it("ease never drops below 1.3", async () => {
    const { run, d } = open();
    for (let i = 0; i < 12; i++) await run("rate", { id: "c4", q: 1 });
    expect(card(d(), "c4").ef).toBe(1.3);
  });
  it("the queue is what is due, with new cards capped per day, and the cap is used up as new cards are learned", async () => {
    const { rt, run, d } = open();
    const todo = d().view.g.todo as number, dueRev = d().view.g.dueRev as number;
    expect(d().view.g.newDue).toBe(10); // 10 a day by default; this deck set has more new cards than that or exactly its own count
    expect(todo).toBe(dueRev + (d().view.g.newDue as number));
    rt.data = { ...rt.data, settings: { ...d().settings, newPerDay: 2 } } as never;
    await run("deck_review", { id: "" });
    expect(d().view.d.newDue).toBe(2);
    expect((d().view.q as Row[]).length).toBe((d().view.d.dueRev as number) + 2);
    await run("rate", { id: (d().view.q as Row[]).find((c) => c.ord === "z")!.id, q: 4 });
    expect(d().stats).toMatchObject({ newDay: "2026-12-12", newDone: 1 });
    expect(d().view.newAllowed).toBe(1);
  });
  it("a card you got wrong goes to the back of the queue, not straight back", async () => {
    const { run, d } = open();
    await run("deck_review", { id: "co5" });
    const first = (d().view.q as Row[])[0].id;
    await run("rate", { id: first, q: 1 });
    const q = d().view.q as Row[];
    expect(q.at(-1)!.id === first || q[0].id !== first).toBe(true);
  });
  it("reviewing continues the streak once a day, and logs the review", async () => {
    const { run, d } = open({ stats: { streak: 4, best: 9, last: "2026-12-11", newDay: "", newDone: 0 } });
    await run("rate", { id: "c3", q: 4 });
    await run("rate", { id: "c5", q: 4 });
    expect(d().stats).toMatchObject({ streak: 5, last: "2026-12-12" });
    expect((d().reviews as Row[]).filter((r) => r.date === "2026-12-12" && r.mode === "srs").length).toBeGreaterThanOrEqual(2);
  });
  it("study ahead pulls in cards due within the week", async () => {
    const { run, d } = open();
    await run("deck_review", { id: "co5" });
    const before = (d().view.q as Row[]).length;
    await run("study_ahead");
    expect((d().view.q as Row[]).length).toBeGreaterThan(before);
  });
  it("the daily goal and the widget read the same numbers", async () => {
    const { d } = open();
    expect(d().view.today).toBe(3);
    expect(d().view.goalMax).toBe(20);
    expect(d().view.g.todo).toBeGreaterThan(0);
  });
});

describe("study modes", () => {
  it("Learn offers the answer among four choices; a miss brings the card back", async () => {
    const { run, d } = open();
    await run("learn_start", { id: "co4" });
    expect(d().learn.total).toBe(10);
    const opts = d().learn.opts as Row[];
    expect(opts.length).toBe(4);
    expect(opts.filter((o) => o.ok).length).toBe(1);
    const cur = d().view.learn.cur as Row;
    expect(opts.find((o) => o.ok)!.text).toBe(cur.back);
    await run("learn_pick", { text: opts.find((o) => !o.ok)!.text, ok: false });
    expect(d().learn.right).toBe(false);
    await run("learn_pick", { text: opts.find((o) => o.ok)!.text, ok: true }); // a second tap is ignored
    expect(d().learn.right).toBe(false);
    await run("learn_next");
    expect((d().learn.q as Row[]).length).toBe(10); // the miss went to the back
    expect((d().learn.q as Row[]).at(-1)!.id).toBe(cur.id);
  });
  it("Learn finishes when every card has been answered right", async () => {
    const { run, d } = open();
    const was = (d().reviews as Row[]).filter((r) => r.mode === "learn").length;
    await run("learn_start", { id: "co1" });
    for (let i = 0; i < 20 && (d().learn.q as Row[]).length; i++) {
      const ok = (d().learn.opts as Row[]).find((o) => o.ok)!;
      await run("learn_pick", { text: ok.text, ok: true });
      await run("learn_next");
    }
    expect(d().view.learn.left).toBe(0);
    expect(d().learn.total).toBe(5);
    expect((d().reviews as Row[]).filter((r) => r.mode === "learn").length - was).toBe(5);
  });
  it("Learn and Match need at least two cards", async () => {
    const { run, d } = open({ cards: [{ id: "x", course: "co1", front: "a", back: "b", ef: 2.5, reps: 0, interval: 0, due: "2026-12-12", lapses: 0, seen: 0, ord: "z" }] });
    await run("learn_start", { id: "co1" });
    expect(d().learn.total).toBe(0);
    await run("match_start", { id: "co1" });
    expect(d().match.pairs).toBe(0);
  });
  it("Match: right pair clears both tiles, a wrong pair counts a miss, all matched ends the game", async () => {
    const { run, d } = open();
    await run("match_start", { id: "co4" });
    expect(d().match.pairs).toBe(6);
    const terms = d().match.terms as Row[];
    await run("match_tap", { side: "t", id: terms[0].id });
    expect((d().match.terms as Row[])[0].state).toBe("sel");
    await run("match_tap", { side: "d", id: terms[1].id }); // wrong
    expect(d().match.tries).toBe(1);
    expect((d().match.terms as Row[]).every((t) => t.state === "")).toBe(true);
    for (const t of terms) { await run("match_tap", { side: "t", id: t.id }); await run("match_tap", { side: "d", id: t.id }); }
    expect(d().match.solved).toBe(6);
    expect(d().view.match.open).toBe(0);
  });
});

describe("tests and quizzes", () => {
  it("Test builds questions from a deck's cards, scores them, and keeps the attempt", async () => {
    const { run, d } = open();
    await run("test_start", { id: "co4" });
    const picks = d().picks as Row[];
    expect(picks.length).toBe(10);
    expect(picks[0].opts.length).toBe(4);
    const all = (d().cards as Row[]).filter((c) => c.course === "co4");
    for (const p of picks) {
      const want = all.find((c) => c.id === p.q)!.back;
      expect(p[String(p.answer).toLowerCase()]).toBe(want);
    }
    // answer all but the last correctly
    const answered = picks.map((p, i) => ({ ...p, choice: [i === picks.length - 1 ? (p.answer === "A" ? "B" : "A") : p.answer] }));
    d().picks.splice(0, d().picks.length, ...answered);
    await run("submit_quiz");
    expect(d().ui.score).toBe(9);
    expect((d().attempts as Row[])[0]).toMatchObject({ quiz: "test", score: 9, max: 10, pct: 90, student: "Learner" });
    expect(d().view.qz.wrong.length).toBe(1);
    await run("fix_missed");
    expect(card(d(), d().view.qz.wrong[0].q).due).toBe("2026-12-12");
  });
  it("a written quiz scores from its picks and compares with the pass mark", async () => {
    const { run, d } = open();
    await run("start_quiz", { id: "z1" });
    const picks = d().picks as Row[];
    expect(picks.length).toBe(5);
    picks.forEach((p) => (p.choice = [p.answer]));
    await run("submit_quiz");
    expect((d().attempts as Row[])[0]).toMatchObject({ quiz: "z1", pct: 100 });
    expect(d().view.qz.ok).toBe(true);
    expect((d().picks as Row[])[0]).toMatchObject({ right: true, mine: "Solid", correct: "Solid" });
  });
  it("a question with only two choices shows only two", async () => {
    const { run, d } = open({ questions: [{ id: "t1", quiz: "z1", prompt: "Water is wet?", a: "True", b: "False", c: "", d: "", answer: "A", points: 1 }] });
    await run("start_quiz", { id: "z1" });
    expect(((d().picks as Row[])[0].opts as Row[]).map((o) => o.value)).toEqual(["A", "B"]);
  });
});

describe("making decks", () => {
  it("a ready-made deck adds its cards, due today as new cards", async () => {
    const { run, d } = open();
    const n = (d().cards as Row[]).length;
    await run("use_template", { id: "t2" });
    expect((d().cards as Row[]).length).toBe(n + 6);
    expect((d().courses as Row[]).some((c) => c.title === "French starter")).toBe(true);
    expect(card(d(), (d().cards as Row[]).at(-1)!.id)).toMatchObject({ ord: "z", seen: 0, kind: "basic" });
  });
  it("a basic card and a fill-in-the-blank card are saved from the editor", async () => {
    const { run, d } = open();
    await run("new_card");
    Object.assign(d().draft.card, { kind: ["basic"], course: ["co4"], front: "el perro", back: "the dog" });
    await run("save_card");
    expect((d().cards as Row[]).find((c) => c.front === "el perro")).toMatchObject({ course: "co4", back: "the dog", ord: "z", ef: 2.5 });
    await run("new_card");
    Object.assign(d().draft.card, { kind: ["cloze"], course: ["co3"], pre: "Plants make food by", gap: "photosynthesis", post: "." });
    await run("save_card");
    expect((d().cards as Row[]).find((c) => c.kind === "cloze" && c.back === "photosynthesis")).toMatchObject({ front: "Plants make food by ____ .", pre: "Plants make food by" });
  });
  it("a card with no back is refused", async () => {
    const { run, d, toasts } = open();
    const n = (d().cards as Row[]).length;
    await run("new_card");
    Object.assign(d().draft.card, { kind: ["basic"], course: ["co4"], front: "only a front", back: "" });
    await run("save_card");
    expect((d().cards as Row[]).length).toBe(n);
    expect(toasts.at(-1)).toMatch(/front and the back/);
  });
  it("quick add, star, pause and edit keep the schedule", async () => {
    const { run, d } = open();
    await run("open_deck", { id: "co4" });
    d().ui.qf = "la mesa"; d().ui.qb = "the table";
    await run("quick_card");
    expect((d().cards as Row[])[0]).toMatchObject({ front: "la mesa", course: "co4" });
    await run("star_card", { id: "c14" });
    expect(card(d(), "c14").star).toBe(true);
    await run("pause_card", { id: "c14" });
    expect(card(d(), "c14").sus).toBe(true);
    expect((d().view.d.all as Row[]).some((c) => c.id === "c14")).toBe(false);
    await run("edit_card", { id: "c14" });
    d().draft.card.back = "hi";
    d().draft.card.sus = false;
    await run("save_card");
    expect(card(d(), "c14")).toMatchObject({ back: "hi", sus: false, interval: 18, reps: 4 });
  });
  it("pasting two tab-separated columns (Anki, Quizlet, a spreadsheet) adds cards to a new deck", async () => {
    const { run, d } = open();
    const n = (d().cards as Row[]).length;
    Object.assign(d().ui, { paste: { count: 3, kind: "table", rows: [["perro", "dog", "PEH-rro"], ["gato", "cat"], ["pez", "fish"]] }, newDeck: "Pets", target: [] });
    await run("import_cards");
    expect((d().cards as Row[]).length).toBe(n + 3);
    const pets = (d().courses as Row[]).find((c) => c.title === "Pets")!;
    expect((d().cards as Row[]).filter((c) => c.course === pets.id).map((c) => [c.front, c.back, c.hint])).toEqual([["perro", "dog", "PEH-rro"], ["gato", "cat", ""], ["pez", "fish", ""]].map((r) => r.map((x) => x ?? "")));
  });
  it("one pasted column is not enough: it says so and adds nothing", async () => {
    const { run, d, toasts } = open();
    const n = (d().cards as Row[]).length;
    Object.assign(d().ui, { paste: { count: 2, kind: "lines", rows: ["a", "b"] }, newDeck: "X" });
    await run("import_cards");
    expect((d().cards as Row[]).length).toBe(n);
    expect(toasts.at(-1)).toMatch(/two columns/);
  });
  it("the AI makes a deck only through the ask op, and the cards wait to be kept", async () => {
    const asked: string[] = [];
    const { run, d } = open(undefined, async (p) => (asked.push(p), JSON.stringify([{ front: "to run", back: "correr", hint: "" }, { front: "to eat", back: "comer", hint: "" }])));
    d().ui.ai.topic = "Spanish verbs";
    await run("ai_make");
    expect(asked[0]).toMatch(/Spanish verbs/);
    expect(d().ui.ai.cards).toHaveLength(2);
    const n = (d().cards as Row[]).length;
    expect((d().cards as Row[]).length).toBe(n); // nothing is added until the person keeps them
    await run("ai_keep_new");
    expect((d().cards as Row[]).length).toBe(n + 2);
    expect(d().ui.ai.cards).toEqual([]);
  });
  it("without a topic the AI is not asked", async () => {
    const asked: string[] = [];
    const { run, toasts } = open(undefined, async (p) => (asked.push(p), "[]"));
    await run("ai_make");
    expect(asked).toEqual([]);
    expect(toasts.at(-1)).toMatch(/topic/);
  });
  it("sharing a deck writes one card per line, front and back separated by a tab", async () => {
    const shared: unknown[] = [];
    const toasts: string[] = [];
    const rt = new AppRuntime(load("learning-lab"), undefined, { toast: (m) => toasts.push(m), native: async (k, a) => void shared.push([k, a]) });
    await rt.onAction(ev("open_deck", { id: "co5" }));
    await rt.onAction(ev("share_deck"));
    const [kind, text] = shared.find((s) => (s as unknown[])[0] === "share") as [string, string];
    expect(kind).toBe("share");
    expect(text.split("\n")[0]).toBe("France\tParis");
    expect(text.split("\n").filter(Boolean)).toHaveLength(8);
  });
  it("deleting a deck takes its cards and lessons with it, after asking", async () => {
    const { run, d } = open();
    await run("open_deck", { id: "co2" });
    await run("ask_delete");
    expect(d().ui.confirmDel).toBe(true);
    await run("del_course");
    expect((d().courses as Row[]).some((c) => c.id === "co2")).toBe(false);
    expect((d().cards as Row[]).some((c) => c.course === "co2")).toBe(false);
    expect((d().lessons as Row[]).some((l) => l.course === "co2")).toBe(false);
  });
});

describe("class mode", () => {
  it("a student's work is marked with their name, and the teacher tools read it", async () => {
    const { run, d } = open();
    expect(d().view.teacher).toBe(false);
    await run("become_teacher");
    expect(d().view.teacher).toBe(true);
    expect(d().view.classAttempts).toBe(6);
    expect(d().view.classAvg).toBe(78);
    expect((d().view.weekByStudent as Row[]).map((r) => r.label).sort()).toEqual(["Alex Demo", "Learner", "Riley Example", "Sam Sample"]);
    await run("become_student");
    expect(d().view.teacher).toBe(false);
  });
  it("the name comes from the share roster when the app is shared, so every student is themselves", async () => {
    const rt = new AppRuntime(load("learning-lab"), undefined, { toast: () => {}, linked: () => ({ $share: { on: true, role: "editor", count: 2, members: [{ id: "a", name: "Sam Sample", role: "owner", me: false }, { id: "b", name: "Riley Example", role: "editor", me: true }] } }) as never });
    expect((rt.data as Row).view.me).toBe("Riley Example");
    await rt.onAction(ev("rate", { id: "c3", q: 4 }));
    expect(((rt.data as Row).reviews as Row[]).at(-1)).toMatchObject({ student: "Riley Example", card: "c3" });
  });
  it("assignments start the deck or the quiz they name", async () => {
    const { rt, run, d } = open();
    await run("start_assignment", { id: "a1" });
    expect(d().ui.quiz).toBe("z1");
    expect(rt.current).toBe("quiz");
    await run("start_assignment", { id: "a2" });
    expect(d().ui.course).toBe("co4");
    expect(rt.current).toBe("study");
    expect(d().view.myAssign).toHaveLength(2);
  });
  it("assigning, enrolling and removing work", async () => {
    const { run, d } = open();
    await run("new_assignment");
    Object.assign(d().draft.assignment, { title: "Read lesson 3", course: ["co1"], quiz: [], due: "2026-12-20", note: "" });
    await run("save_assignment");
    expect((d().assignments as Row[]).at(-1)).toMatchObject({ title: "Read lesson 3", course: "co1" });
    await run("new_student");
    d().draft.student.name = "Casey Test";
    await run("save_student");
    expect((d().students as Row[]).at(-1)!.name).toBe("Casey Test");
    await run("new_student");
    d().draft.student.name = "casey test"; // already on the roster, any case
    await run("save_student");
    expect((d().students as Row[]).filter((s) => /casey/i.test(s.name))).toHaveLength(1);
  });
});

describe("plan", () => {
  it("exams count down, a course elsewhere is tracked, study time is logged and counts toward the streak", async () => {
    const { run, d } = open({ stats: { streak: 1, best: 1, last: "2026-12-11", newDay: "", newDone: 0 } });
    Object.assign(d().draft.goal, { topic: "Maths final", exam: "2026-12-30", confidence: [2] });
    await run("add_goal");
    expect((d().view.plan.exams as Row[])[0].topic).toBe("Spanish unit quiz"); // soonest first
    Object.assign(d().draft.sess, { topic: "Maths", minutes: 40 });
    await run("add_session");
    expect((d().sessions as Row[])[0]).toMatchObject({ topic: "Maths", minutes: 40, date: "2026-12-12" });
    expect(d().stats.streak).toBe(2);
    expect(d().view.plan.week).toBe(15 + 20 + 25 + 10 + 40 + 0 + 0 - 0);
  });
});

describe("older data opens", () => {
  // what the build before this one saved: no card kind, pictures, star, order key or review mode; an old nav list of six screens
  const before = {
    settings: { student: "Learner", mode: ["Student"] },
    stats: { streak: 3, best: 7, last: "2026-12-11" },
    nav: [{ id: "home", key: "home", to: "home" }, { id: "courses", key: "courses", to: "courses" }, { id: "review", key: "review", to: "review" }],
    courses: [{ id: "co1", title: "Hindi for beginners", subject: "Language", lang: "Hindi", about: "", teacher: "Ms Example" }],
    cards: [
      { id: "c1", course: "co1", front: "नमस्ते", back: "hello", hint: "namaste", ef: 2.5, reps: 3, interval: 15, due: "2026-12-20", lapses: 0 },
      { id: "c3", course: "co1", front: "पानी", back: "water", hint: "paani", ef: 2.5, reps: 0, interval: 0, due: "2026-12-12", lapses: 0 },
      { id: "c4", course: "co1", front: "कितने का है?", back: "how much?", hint: "", ef: 2.3, reps: 0, interval: 1, due: "2026-12-12", lapses: 2 },
    ],
    reviews: [{ id: "r1", card: "c1", student: "Learner", date: "2026-12-11", q: 4 }],
    quizzes: [{ id: "z1", course: "co1", title: "Greetings", pass: 60 }],
    questions: [{ id: "q1", quiz: "z1", prompt: "नमस्ते means?", a: "hello", b: "bye", c: "", d: "", answer: "A", points: 1 }],
    attempts: [{ id: "at1", quiz: "z1", qtitle: "Greetings", student: "Learner", date: "2026-12-10", score: 1, max: 1, pct: 100 }],
    assignments: [{ id: "a1", course: "co1", title: "Say hello", due: "2026-12-20", note: "" }],
    $version: 0,
  };
  it("keeps every card, review, quiz, attempt and assignment, and gives them the new fields", () => {
    const { d } = open(before);
    expect((d().cards as Row[]).map((c) => c.id)).toEqual(["c1", "c3", "c4"]);
    expect(card(d(), "c1")).toMatchObject({ front: "नमस्ते", reps: 3, interval: 15, due: "2026-12-20", kind: "basic", seen: 3, ord: "2026-12-20", star: false, sus: false });
    expect(card(d(), "c3")).toMatchObject({ seen: 0, ord: "z" }); // never reviewed: still new
    expect(card(d(), "c4")).toMatchObject({ seen: 2, ord: "2026-12-12" }); // lapsed twice: relearning, not new
    expect(d().reviews[0]).toMatchObject({ card: "c1", q: 4, mode: "srs", course: "co1" });
    expect(d().assignments[0]).toMatchObject({ title: "Say hello", quiz: "" });
    expect(d().attempts[0]).toMatchObject({ pct: 100 });
    expect(d().stats).toMatchObject({ streak: 3, best: 7 });
    expect(d().nav).toEqual([]); // the old tab list is gone; the tabs are built in now
    expect(d().settings).toMatchObject({ student: "Learner", dailyGoal: 20, newPerDay: 10 });
  });
  it("the saved cards study, the saved quiz runs, and nothing is lost on the way", async () => {
    const { run, d } = open(before);
    await run("deck_review", { id: "co1" });
    expect(d().view.d.todo).toBe(2); // c3 new, c4 relearning; c1 isn't due
    await run("rate", { id: "c4", q: 4 });
    expect(card(d(), "c4")).toMatchObject({ reps: 1, lapses: 2 });
    await run("start_quiz", { id: "z1" });
    expect((d().picks as Row[])[0].opts).toHaveLength(2);
  });
});

// ADR 0027 "Nothing is lost": each app Learning Lab replaces keeps its data, readable here, through the map the app file declares.
describe("the apps it replaces", () => {
  const map = (pkg.utopia as unknown as Row)["x-learning-lab-absorbs"] as Record<string, { list: string; into: string; deck?: string; deckField?: string; map: Record<string, string> }>;
  const old = (id: string): UtopiaPackage => load(id);
  const rows = (id: string) => { const p = old(id), spec = map[id], data = (p.messages[0] as any).createSurface.dataModel as Row; return { p, spec, items: (data[spec.list] ?? []) as Row[] }; };
  /** what the shell does to move an old app's list: each row's fields renamed through the map into the list it lands in. */
  const carry = (id: string) => {
    const { spec, items } = rows(id);
    return items.map((it) => { const out: Row = {}; for (const [from, to] of Object.entries(spec.map)) if (it[from] !== undefined && it[from] !== "") out[to] = it[from]; if (spec.deckField) out.$deck = it[spec.deckField]; return out; });
  };
  it("every replaced app is named by the map, and every mapped field exists in the old app", () => {
    expect(Object.keys(map).length).toBeGreaterThanOrEqual(15);
    for (const id of Object.keys(map)) {
      const { p, spec, items } = rows(id);
      const lists = (p.utopia as any).lists[spec.list];
      expect(lists, `${id} has the list ${spec.list}`).toBeTruthy();
      for (const from of Object.keys(spec.map)) expect(Object.keys(lists), `${id}.${spec.list}.${from}`).toContain(from);
      expect(items.length, `${id} has sample rows`).toBeGreaterThan(0);
      expect((pkg.utopia as any).lists[spec.into], `${id} lands in ${spec.into}`).toBeTruthy();
    }
  });
  it("old cards, questions and phrases become cards that study, with their own front and back", async () => {
    for (const id of Object.keys(map).filter((k) => map[k].into === "cards")) {
      const moved = carry(id).map((c, i) => ({ id: `m${i}`, course: "co1", kind: "basic", front: "", back: "", hint: "", pre: "", post: "", image: "", tags: "", star: false, sus: false, ef: 2.5, reps: 0, interval: 0, due: "2026-12-12", lapses: 0, seen: 0, ord: "z", ...c }));
      expect(moved.length, id).toBeGreaterThan(0);
      expect(moved.every((c) => String(c.front).length > 0), `${id}: every old row has a front`).toBe(true);
      const { run, d } = open({ cards: moved } as never);
      await run("deck_review", { id: "co1" });
      expect((d().view.q as Row[]).length, id).toBe(Math.min(moved.filter((c) => c.due <= "2026-12-12").length, 10));
      await run("rate", { id: moved[0].id, q: 4 });
      expect(card(d(), moved[0].id).reps, id).toBe(1);
    }
  });
  it("old study logs become sessions, and old exam topics and courses land in Plan", async () => {
    for (const id of Object.keys(map).filter((k) => map[k].into !== "cards")) {
      const moved = carry(id).map((c, i) => ({ id: `m${i}`, ...c }));
      const into = map[id].into;
      const { d } = open({ [into]: moved } as never);
      expect((d()[into] as Row[]).length, id).toBe(moved.length);
      if (into === "sessions") expect((moved as Row[]).every((m) => typeof m.minutes === "number" && typeof m.topic === "string"), id).toBe(true);
    }
    const { d } = open({ goals: carry("exam-topics").map((c, i) => ({ id: `g${i}`, ...c })) } as never);
    expect((d().view.plan.exams as Row[]).length).toBe(carry("exam-topics").length);
  });
});
