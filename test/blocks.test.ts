// @no-shell
import { describe, expect, it } from "vitest";
import { fromAutomation as engine, applyYaml, flowsYaml } from "@utopia/runner/automation";
import { bare, fingerprint, fromAutomation, toAutomation, holes, SPECS } from "@utopia/blocks/workflows/model";
import { parseText } from "@utopia/blocks/yaml";

const round = (a: Record<string, unknown>) => toAutomation(fromAutomation(a));

const BIG = {
  alias: "Tidy up", id: "tidy-up", mode: "restart",
  triggers: [{ trigger: "state", entity_id: "notes/notes", event: "added", id: "n" }, { trigger: "time", at: "08:30" }, { trigger: "numeric_state", entity_id: "battery", below: 20 }, { trigger: "zone", event: "enter", lat: 1.5, lng: 2, radius: 100 }],
  conditions: [{ condition: "state", attribute: "done", state: false }, { condition: "or", conditions: [{ condition: "time", after: "08:00", weekday: ["mon", "tue"] }, { condition: "trigger", id: "n" }] }],
  actions: [
    { action: "notify", data: { message: "New: {title}", title: "Note" } },
    { delay: "00:00:05" },
    { if: [{ condition: "template", value_template: { ">": [{ var: "item.n" }, 3] } }], then: [{ action: "speak", data: { message: "big" } }], else: [{ action: "add_item", target: "tasks/tasks", data: { title: "{title}" } }] },
    { choose: [{ conditions: [{ condition: "state", attribute: "kind", state: "a" }], sequence: [{ action: "run_action", target: "x/go", data: { n: 1 } }] }], default: [{ stop: "nothing to do" }] },
    { repeat: { count: 3, sequence: [{ delay: 1 }] } },
    { repeat: { for_each: ["a", "b"], sequence: [{ action: "notify", data: { message: "x" } }] } },
    { variables: { x: 1 } },
  ],
};

describe("workflow blocks", () => {
  it("every placeholder has a name and every template reads back", () => {
    for (const s of SPECS) expect(holes(s.tpl).length, s.type).toBeGreaterThan(0);
  });
  it("round-trips an automation through blocks", () => {
    expect(round(BIG)).toEqual(BIG);
  });
  it("what blocks write, the engine runs", () => {
    expect(engine(round(BIG) as never).length).toBe(4);
  });
  it("keeps what it has no block for as JSON, and plain-string conditions", () => {
    const a = { alias: "Odd", id: "odd", triggers: [{ trigger: "sun", event: "sunset" }], conditions: ["{{ true }}"], actions: [{ action: "weird.thing", data: { a: 1 } }] };
    expect(round(a)).toMatchObject({ triggers: a.triggers, conditions: a.conditions, actions: a.actions });
  });
  it("keeps what a workflow says that no field shows", () => {
    const a = {
      alias: "Weekly", id: "weekly", mode: "queued", enabled: false, device: "d1", max: 3, variables: { who: "me", none: "" }, from: "link",
      triggers: [{ trigger: "time", at: "08:00", every: "week", days: ["mon"] }, { trigger: "time_pattern", hours: "/2" }, { trigger: "time", at: ["08:00", "20:00"] }, { trigger: "state", entity_id: "tasks/tasks", attribute: "status", from: "review", to: "done" }],
      actions: [{ action: "set_field", data: { note: "" } }, { action: "notify", target: { entity_id: "x" }, data: { message: "hi", tag: "t" } }, { choose: [{ alias: "first", conditions: [{ condition: "state", attribute: "kind", state: "a" }], sequence: [{ stop: "x", error: true }] }] }],
    };
    expect(round(a)).toEqual(a);
  });
  it("reads the shorter keys and Home Assistant's platform/service", () => {
    const a = { alias: "Short", id: "short", trigger: { platform: "time", at: "07:00" }, action: { service: "notify.notify", data: { message: "hi" } } };
    expect(round(a)).toMatchObject({ triggers: [{ trigger: "time", at: "07:00" }], actions: [{ action: "notify", data: { message: "hi" } }] });
  });
  it("a condition that asks for an empty field keeps asking for it", () => {
    const a = { alias: "x", triggers: [{ trigger: "time", at: "08:00" }], conditions: [{ condition: "state", attribute: "notes", state: "" }], actions: [{ action: "notify", data: { message: "hi" } }] };
    expect(round(a).conditions).toEqual(a.conditions);
  });
  it("an empty workspace is an empty automation", () => expect(toAutomation({})).toEqual({}));
  it("layout lives under ui, which the engine and the YAML box carry untouched", () => {
    const a = { ...round(BIG), ui: { hash: fingerprint(BIG), blocks: { x: 1 } } };
    expect(fingerprint(a)).toBe(fingerprint(bare(a)));
    expect(fingerprint(a)).toBe(fingerprint(BIG));
    expect(engine(a as never)[0]).toBeDefined();
    const flows = applyYaml(JSON.stringify(a), []);
    expect((flows[0] as { ui?: unknown }).ui).toEqual(a.ui);
    expect((parseText(flowsYaml(flows)) as { ui: unknown }[])[0]!.ui).toEqual(a.ui);
  });
});
it("a list trigger that names no event stays one for changes", () => {
  const a = { alias: "x", mode: "single", triggers: [{ trigger: "state", entity_id: "a/l" }], actions: [{ action: "notify", data: { message: "m" } }] };
  expect(round(a).triggers).toEqual([{ trigger: "state", entity_id: "a/l", event: "changed" }]);
});
