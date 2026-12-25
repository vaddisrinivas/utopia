// What gameProblems() says about every kind of rule effect today.
import { describe, expect, it } from "vitest";
import { gameProblems } from "@utopia/blocks/gameDef";

type O = Record<string, unknown>;
const full: O = { values: { n: 0 }, templates: { dot: { x: 1 } }, sounds: { beep: { hz: 440 } }, levels: [{}, {}], entities: [{ id: "a", tags: ["t"] }] };
const run = (then: unknown, over: O = {}, rule: O = { every: "tick" }) => gameProblems({ ...full, ...over, rules: [{ ...rule, then }] });
const bare = { values: {}, templates: {}, sounds: {}, levels: undefined };

describe("a rule's effects", () => {
  it("accepts every effect written well", () => {
    expect(run([{ set: "/v/n", to: 1 }, { inc: "/score", by: 1 }, { set: "/level", to: 1 }, { set: "/e/a/x", to: 1 }, { spawn: "dot" }, { spawn: { x: 1, tags: ["new"] }, with: {}, count: 2 }, { remove: "a1" }, { remove: { tag: "new" } },
      { sound: "beep" }, { score: 1 }, { win: true }, { lose: false }, { level: "next" }, { level: 1 }, { if: true, then: [{ score: 1 }], else: [{ score: 2 }] }, { if: true, then: [] }])).toEqual([]);
    expect(run([{ set: "/self/x", to: 1 }, { remove: "self" }], {}, { every: "tick", for: "t" })).toEqual([]);
    expect(run([{ set: "/a/x", to: 1 }, { inc: "/b", by: 1 }, { remove: "a" }, { remove: "b" }], {}, { on: "collide", tags: ["t", "t"] })).toEqual([]);
    expect(run([{ level: 0 }], { levels: undefined })).toEqual([]);
  });

  it("the list and the shape of one effect", () => {
    expect(run(1)).toMatchInlineSnapshot(`
      [
        "rules[0].then: must be a list of effects like [{"inc": "/score", "by": 1}]",
      ]
    `);
    expect(run(Array(33).fill({ score: 1 }))).toMatchInlineSnapshot(`
      [
        "rules[0].then: at most 32 effects",
      ]
    `);
    expect(run([1, {}, { zap: 1 }, { set: "/v/n", inc: "/v/n" }, { remove: "self", to: 1 }, { set: "/v/n", by: 1 }])).toMatchInlineSnapshot(`
      [
        "rules[0].then[0]: an effect is an object like {"score": 10}",
        "rules[0].then[1]: has no known effect (empty); one effect per object, from set, inc, spawn, remove, sound, score, win, lose, level, if",
        "rules[0].then[2]: has no known effect (zap); one effect per object, from set, inc, spawn, remove, sound, score, win, lose, level, if; use set, inc, spawn, remove, sound, score, win, lose, level, if",
        "rules[0].then[3]: has several effects; one effect per object, from set, inc, spawn, remove, sound, score, win, lose, level, if; use set, inc, spawn, remove, sound, score, win, lose, level, if",
        "rules[0].then[4]: "remove" takes no other keys, not "to"",
        "rules[0].then[4]: "self" isn't there in this rule",
        "rules[0].then[5]: "set" takes to, not "by"",
      ]
    `);
  });

  it("set and inc need a path you may write", () => {
    expect(run([{ set: 1 }, { inc: "/time" }, { set: "/v/m" }, { set: "/self/x" }, { set: "/a/x" }, { inc: "/b/x" }])).toMatchInlineSnapshot(`
      [
        "rules[0].then[0]: set needs a path you may write: /v/<value>, /self/<field>, /a/<field>, /b/<field>, /e/<id>/<field>, /score or /level; not 1",
        "rules[0].then[1]: inc needs a path you may write: /v/<value>, /self/<field>, /a/<field>, /b/<field>, /e/<id>/<field>, /score or /level; not "/time"",
        "rules[0].then[2]: no game value "m"; use n",
        "rules[0].then[3]: /self is only there in a rule with "for": "<tag>"",
        "rules[0].then[4]: /a and /b are only there in an "on": "collide" rule",
        "rules[0].then[5]: /a and /b are only there in an "on": "collide" rule",
      ]
    `);
    expect(run([{ set: "/v/m" }], bare)).toMatchInlineSnapshot(`
      [
        "rules[0].then[0]: no game value "m"; declare it in "values"",
      ]
    `);
  });

  it("spawn and remove", () => {
    expect(run([{ spawn: "nah" }, { spawn: 1 }, { spawn: { nah: 1 } }, { remove: { tag: "nah" } }, { remove: 1 }, { remove: "self" }, { remove: "a" }, { remove: "b" }])).toMatchInlineSnapshot(`
      [
        "rules[0].then[0]: no template "nah"; use dot",
        "rules[0].then[1]: spawn is a template name or an entity object",
        "rules[0].then[2].spawn: unknown key "nah"; use id, tags, sprite, x, y, vx, vy, w, h, angle, z, body, values, label",
        "rules[0].then[3].remove.tag: no entity has the tag "nah"; use t",
        "rules[0].then[4]: remove is "self", "a", "b", an entity id or {"tag": "<tag>"}",
        "rules[0].then[5]: "self" isn't there in this rule",
        "rules[0].then[6]: "a" isn't there in this rule",
        "rules[0].then[7]: "b" isn't there in this rule",
      ]
    `);
    expect(run([{ spawn: "nah" }, { remove: { tag: "x" } }], { ...bare, entities: [] })).toMatchInlineSnapshot(`
      [
        "rules[0].then[0]: no template "nah"; declare it in "templates"",
        "rules[0].then[1].remove.tag: no entity has the tag "x", and no entity has tags yet",
      ]
    `);
  });

  it("sound and level", () => {
    expect(run([{ sound: "nah" }, { sound: 1 }, { level: 2 }, { level: -1 }, { level: 0.5 }, { level: "x" }])).toMatchInlineSnapshot(`
      [
        "rules[0].then[0]: no sound "nah"; use beep",
        "rules[0].then[1]: no sound 1; use beep",
        "rules[0].then[2]: level is "next" or a number from 0 to 1, not 2",
        "rules[0].then[3]: level is "next" or a number from 0 to 1, not -1",
        "rules[0].then[4]: level is "next" or a number from 0 to 1, not 0.5",
        "rules[0].then[5]: level is "next" or a number from 0 to 1, not "x"",
      ]
    `);
    expect(run([{ sound: "nah" }, { level: 1 }], bare)).toMatchInlineSnapshot(`
      [
        "rules[0].then[0]: no sound "nah"; declare it in "sounds"",
        "rules[0].then[1]: level is "next" or a number from 0 to 0, not 1",
      ]
    `);
  });

  it("if, and the values each effect reads", () => {
    const bad = { "@call": "nah" };
    expect(run([{ if: bad, then: [{ score: bad }], else: 1, to: bad }, { set: "/v/n", to: bad }, { inc: "/v/n", by: bad }, { spawn: "dot", with: bad, count: bad }, { score: bad }, { win: bad }, { lose: bad }])
      .map((m) => m.slice(0, m.indexOf(":")))).toMatchInlineSnapshot(`
        [
          "rules[0].then[0]",
          "rules[0].then[0].if",
          "rules[0].then[0].then[0].score",
          "rules[0].then[0].else",
          "rules[0].then[1].to",
          "rules[0].then[2].by",
          "rules[0].then[3].with",
          "rules[0].then[3].count",
          "rules[0].then[4].score",
          "rules[0].then[5].win",
          "rules[0].then[6].lose",
        ]
      `);
  });
});
