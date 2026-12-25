// An app that uses a feature the release counted from doesn't have says so in `needs`, without anybody remembering it.
import { expect, it } from "vitest";
import { newer, withNeeds } from "../scripts/app-needs.mjs";

const app = (call: string) => ({ utopia: { v: 1, id: "a" }, messages: [{ updateComponents: { components: [{ id: "root", component: "Text", text: { call, args: {} } }] } }] });

it("names a newer function, and nothing the older release has", () => {
  expect(newer(app("counted"))).toEqual(["function:counted"]);
  expect(newer(app("today"))).toEqual([]);
});
it("adds to what an app already names, and leaves a complete one untouched", () => {
  const named = withNeeds({ ...app("counted"), utopia: { v: 1, id: "a", needs: ["component:Map"] } });
  expect(named.utopia.needs).toEqual(["component:Map", "function:counted"]);
  expect(withNeeds(named)).toBe(named);
});
// an older Utopia runs a known function and drops the argument it never heard of: the app then keeps or shows the wrong thing
it("names a newer argument of an older function", () => {
  const app = (call: string, args: object) => ({ utopia: { v: 1, id: "a" }, x: { call, args } });
  expect(newer(app("importIcs", { list: [], text: "", title: "name", date: "date" }))).toEqual(["arg:importIcs.date", "arg:importIcs.title"]);
  expect(newer(app("statement", { text: "", skipped: true }))).toEqual(["arg:statement.skipped"]);
  expect(newer(app("statement", { text: "" }))).toEqual([]);
});
