// A book's page count. The number field saves what was typed, so people's saved books hold it as text ("300").
import { evaluate, ROOT_SCOPE } from "@utopia/a2ui/expressions";
import { expect, it } from "vitest";
import { open, shipped } from "./support/families";

type Part = { id: string; text?: unknown; max?: unknown };
const books = (pages: unknown) => ({ books: [{ id: "a", title: "Emma", author: "Austen", shelf: "Reading", pages, page: 150, rating: 0 }] });
const see = (id: string, part: string, key: "text" | "max", pages: unknown) => {
  const pkg = shipped(id), a = open(pkg, books(pages));
  a.set("/ui/book", "a");
  const c = pkg.messages.flatMap((m) => (m as { createSurface?: { components: Part[] } }).createSurface?.components ?? []).find((x) => x.id === part)!;
  const base = part.startsWith("bk_") ? ["books", "0"] : [];
  return evaluate(c[key], { data: a.rt.data, scope: { ...ROOT_SCOPE, base }, functions: (a.rt as unknown as { fns: never }).fns } as never);
};

it.each([["book-notes", "v_prog"], ["reading-log", "v_prog"], ["notes", "v_prog"], ["notes", "bk_prog"]])("%s %s: 300 pages typed as text is the end of the bar", (id, part) => {
  for (const pages of [300, "300"]) expect(Number(see(id, part, "max", pages))).toBe(300);
  for (const none of [0, "0", "", undefined]) expect(see(id, part, "max", none)).toBe(1);
});

it.each(["book-notes", "reading-log"])("%s: the shelf line shows how far in you are", (id) => {
  for (const pages of [300, "300"]) expect(see(id, "bk_meta", "text", pages)).toBe("Austen · Reading · 50%");
  for (const none of [0, "0", ""]) expect(see(id, "bk_meta", "text", none)).toBe("Austen · Reading");
});
