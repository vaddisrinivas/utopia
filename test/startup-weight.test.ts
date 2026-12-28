// AUDIT285-25: what only phones or the checking scripts need stays out of the web's start-up download.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

it("the language code the app starts with reads no word list", () => {
  for (const f of ["index.ts", "pack.ts"]) expect(readFileSync(`src/shell/strings/${f}`, "utf8")).not.toMatch(/words\/|"[^"]*strings-audit"/);
});

it("the web build resolves the phone-only libraries to nothing, and a phone keeps them", () => {
  const load = createRequire(`${process.cwd()}/metro.config.js`), config = load("./metro.config.js");
  const next = vi.fn(() => ({ type: "sourceFile" }));
  const at = (name: string, platform: string) => config.resolver.resolveRequest({ resolveRequest: next, originModulePath: "/x" }, name, platform).type;
  for (const name of ["@formatjs/intl-pluralrules/polyfill.js", "@formatjs/intl-pluralrules/locale-data/en.js", "@kingstinct/react-native-healthkit"]) {
    expect(at(name, "web")).toBe("empty");
    expect(at(name, "ios")).not.toBe("empty");
  }
});

it("only a web build writes real letters instead of codes; a phone's bundle stays as it was", () => {
  const codes = (...args: string[]) => JSON.parse(execFileSync(process.execPath, ["-e", "console.log(JSON.stringify(require('./metro.config.js').transformer.minifierConfig.output.ascii_only))", "--", ...args], { encoding: "utf8" })) as boolean;
  expect([codes("export", "-p", "web"), codes("export", "--platform=web")]).toEqual([false, false]);
  expect([codes("export", "--platform", "ios", "--platform", "android", "--no-bytecode"), codes("export", "-p", "web", "-p", "ios"), codes("start")]).toEqual([true, true, true]);
});
