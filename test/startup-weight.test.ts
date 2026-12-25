// AUDIT285-25: what only phones or the checking scripts need stays out of the web's start-up download.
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
