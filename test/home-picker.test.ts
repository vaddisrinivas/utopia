// Home's picker offers only blocks a person can then fill: a new Links or List block has no way to say where or what.
import { expect, it } from "vitest";
import start from "../apps/system/start.utopia.json";

it("offers no Links or List block", () => {
  const offered = [...JSON.stringify(start).matchAll(/"name":"pgBlock","context":\{"type":"(\w+)"/g)].map((m) => m[1]);
  expect(offered).toEqual(["heading", "text", "checklist", "quote", "divider", "columns"]);
});
