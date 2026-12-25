// Every answer modelProblems() gives today about a declared data model, so it can be split without changing one.
import { describe, expect, it } from "vitest";
import { modelProblems } from "@utopia/runtime/model";
import type { Shape } from "@utopia/runtime/package";

type O = Record<string, unknown>;
const SHAPES: Record<string, Shape> = {
  task: { name: "text", owner: "id", code: "number", state: "choice", done: "bool", archived: "bool", on: "date" },
  person: { name: "text", boss: "text" },
  bare: { a: "number" },
};
/** A rule here is just the list of /$row fields it reads. */
const problemsOf = (model: unknown) => modelProblems(model, (k) => SHAPES[k], (rule) => rule as string[]);
const task = (m: O) => problemsOf({ task: m });
const at = (...m: string[]) => m.map((x) => `model task${x}`);
const fields = "name, owner, code, state, done, archived, on";

describe("modelProblems", () => {
  it("the whole block and each list", () => {
    expect(problemsOf(3)).toEqual(['model must look like {"<list>": {"relations": …, "unique": …, "required": …, "checks": …, "states": …}}']);
    expect(problemsOf({ nope: {}, task: 3, person: {} })).toEqual(['model nope: "nope" is not a list with a shape; declare its fields in utopia.lists or give it a starting item', "model task: must be an object"]);
    expect(task({ extra: 1, kind: "poem" })).toEqual(at(': unknown key "extra"; use kind, relations, unique, required, checks, states', ': kind "poem" isn\'t one of ordered, set, bag'));
  });

  it("a model with nothing wrong", () => {
    expect(problemsOf({
      task: {
        kind: "set",
        relations: { owner: { to: "person", kind: "one-to-one", onDelete: "archive" }, id: { to: "person", kind: "many-to-many", onDelete: "block" } },
        unique: [{ fields: ["name", "at"], normalize: ["nfc", "space"] }, { fields: ["id"] }],
        required: ["name", "id"],
        checks: [{ fields: ["name"], message: "m", rule: ["name", "id"] }],
        states: { field: "state", start: "new", moves: { new: { open: ["name"] }, open: { shut: [] }, shut: {} } },
      },
    })).toEqual([]);
  });

  it("relations", () => {
    expect(task({ relations: 3 })).toEqual([]);
    expect(task({ relations: { nah: { to: "person", kind: "one-to-many" } } })).toEqual(at(`: a relation names "nah", which is not a field of task (${fields})`));
    expect(task({ relations: { owner: 3 } })).toEqual(at(' relation owner: "to" must name another list with a shape', " relation owner: kind must be one of one-to-one, one-to-many, many-to-many"));
    expect(task({ relations: { owner: { kind: "one-to-many" } } })).toEqual(at(' relation owner: "to" must name another list with a shape'));
    expect(task({ relations: { owner: { to: "ghost", kind: "nah", onDelete: "burn" } } })).toEqual(at(' relation owner: "to" must name another list with a shape ("ghost" has none)', " relation owner: kind must be one of one-to-one, one-to-many, many-to-many", " relation owner: onDelete must be one of block, detach, archive, cascade"));
    expect(task({ relations: { owner: { to: "person", kind: "many-to-many", onDelete: "cascade" }, state: { to: "person", kind: "many-to-many", onDelete: "archive" } } })).toEqual(at(
      " relation owner: a many-to-many can only block or detach (a row it shares isn't owned by one of them)", " relation state: a many-to-many can only block or detach (a row it shares isn't archived by one of them)"));
    expect(problemsOf({ person: { relations: { boss: { to: "person", kind: "one-to-one", onDelete: "archive" } } } })).toEqual(['model person relation boss: archive sets "archived" to true, so person needs a bool field "archived"']);
    expect(task({ relations: { code: { to: "person", kind: "one-to-many" }, name: { to: "person", kind: "one-to-many" } } })).toEqual(at(' relation code: a field holding an id should be type "id", not "number"'));
  });

  it("unique", () => {
    expect(task({ unique: "name" })).toEqual(at(' unique 0: needs {"fields": ["<field>", …]}'));
    expect(task({ unique: [3, {}, { fields: "a" }, { fields: [] }] })).toEqual(at(...[0, 1, 2, 3].map((i) => ` unique ${i}: needs {"fields": ["<field>", …]}`)));
    expect(task({ unique: [{ fields: ["code", "nah", 4], normalize: ["upper"] }, { fields: ["name"], normalize: "nfc" }] })).toEqual(at(
      `: unique 0 names "nah", which is not a field of task (${fields})`, `: unique 0 names "4", which is not a field of task (${fields})`,
      ' unique 0: normalize "upper" isn\'t one of trim, case, nfc, space', ' unique 0: code is a number; use type "id" for codes so they are compared as written'));
  });

  it("required and checks", () => {
    expect(task({ required: "name" })).toEqual(at(`: required names "null", which is not a field of task (${fields})`));
    expect(task({ required: ["nah"] })).toEqual(at(`: required names "nah", which is not a field of task (${fields})`));
    const need = ' needs "fields" (where the error shows), "rule" (an expression over /$row/<field>) and "message"';
    const c = (over: O) => ({ fields: ["name"], message: "m", rule: [], ...over });
    expect(task({ checks: {} })).toEqual(at(` check 0:${need}`));
    expect(task({ checks: [1, c({ fields: 1 }), c({ fields: [] }), c({ message: 2 }), c({ message: "" }), c({ rule: undefined })] })).toEqual(at(...[0, 1, 2, 3, 4, 5].map((i) => ` check ${i}:${need}`)));
    expect(task({ checks: [c({ fields: ["nah"], rule: ["ghost", "name"] })] })).toEqual(at(`: check 0 names "nah", which is not a field of task (${fields})`, " check 0: the rule reads /$row/ghost, which is not a field of task"));
  });

  it("states", () => {
    const need = ' states: needs {"field": "<field>", "start": "<state>", "moves": {"<state>": {"<next state>": ["<required field>", …]}}}';
    const s = { field: "state", start: "a", moves: {} };
    expect(task({ states: 1 })).toEqual(at(need));
    expect(task({ states: { ...s, field: "nah" } })).toEqual(at(`: states field names "nah", which is not a field of task (${fields})`, need));
    expect(task({ states: { ...s, start: 1 } })).toEqual(at(need));
    expect(task({ states: { ...s, moves: 1 } })).toEqual(at(need));
    expect(task({ states: { field: "code", start: "a", moves: { a: { b: "name" }, c: { d: [] }, b: 5 } } })).toEqual(at(
      `: the move a → b names "null", which is not a field of task (${fields})`, ' states: "c" can\'t be reached from "a"', ' states: "d" can\'t be reached from "a"', " states: code should be a text or choice field"));
    expect(task({ states: { field: "id", start: "a", moves: { a: { a: ["nah"] } } } })).toEqual(at(`: the move a → a names "nah", which is not a field of task (${fields})`));
    expect(task({ states: { ...s, field: "name" } })).toEqual([]);
  });
});
