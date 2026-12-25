// Every app built into the two watch apps is one the phone carries (watchPost.ts): else a habit ticked on the watch never reaches the phone.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const ids = (f: string) => [...(/scripts\/watch-apps\.ts([^\n\]]*)/.exec(readFileSync(f, "utf8"))?.[1] ?? "").matchAll(/[a-z][a-z0-9-]+/g)].map((m) => m[0]);

it("the apps built into the watches say they are for a watch", () => {
  const apple = ids("targets/watch/expo-target.config.js"), wear = ids("plugins/wear/build.gradle");
  expect(apple).toEqual(["habits", "todo-daily-focus"]);
  expect(wear).toEqual(apple);
  for (const id of apple) expect(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")).utopia.targets?.devices, id).toContain("watch");
});
