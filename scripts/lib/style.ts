import compact from "json-stringify-pretty-compact";

/** The new file in the old one's style: one line stays one line, a pretty file stays pretty, a hand-compacted one is compacted. */
export const styled = (text: string, was: unknown, next: unknown) => {
  const end = text.endsWith("\n") ? "\n" : "", indent = /^\{\n( +)/.exec(text)?.[1].length;
  if (!text.trimEnd().includes("\n")) return JSON.stringify(next) + end;
  if (indent && text.trimEnd() === JSON.stringify(was, null, indent)) return JSON.stringify(next, null, indent) + end;
  return compact(next, { maxLength: 160 }) + end;
};
