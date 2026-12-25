// @no-shell
// Guides and skills: every whole app shown passes the checker, and every script and repo path named is there.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { check } from "@utopia/runtime/package";

const md = (dir: string) => readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => join(dir, f));
const PAGES = ["README.md", "AGENTS.md", ...["docs/guide", "docs/developer", "docs/contributor", "docs/skills", "docs/user"].flatMap(md)];
const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts as Record<string, string>;
/** Named but rightly absent here: on the tools branch, frozen old paths, a file the reader makes, a folder a build writes. */
const NOT_HERE = /^(scripts\/(tools-|build-tools)|test\/tool(s|Harness)|src\/(renderer|a2ui|utopia|profile)|packages\/kit\/components\/[Hh]ello\.)/;

describe("what the pages show and name", () => {
  it.each(PAGES)("%s", (page) => {
    const text = readFileSync(page, "utf8"), wrong: string[] = [];
    for (const [, block] of text.matchAll(/```json\n([\s\S]*?)\n```/g)) {
      let app: { messages?: unknown; utopia?: unknown };
      try { app = JSON.parse(block); } catch { continue; } // an excerpt
      if (app.messages && app.utopia) wrong.push(...check(app));
    }
    for (const [, name] of text.matchAll(/npm run (?:-s )?([\w:-]+)/g)) if (!scripts[name]) wrong.push(`npm run ${name}`);
    for (const [, path] of text.matchAll(/`((?:packages|scripts|test|src|docs)\/[\w./-]+\.(?:mts|mjs|sh|tsx|ts|md|yaml|json))`/g)) if (!existsSync(path) && !NOT_HERE.test(path)) wrong.push(path);
    expect(wrong).toEqual([]);
  });
});
