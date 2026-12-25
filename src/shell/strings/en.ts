import words from "./table/en.json";

/** A string, or one per plural form (Intl.PluralRules: zero one two few many other), picked by `{n}`. */
export type Str = string | Readonly<Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }>;

/** The shell's words in English (table/en.json): the key list every other language follows. `{name}` is filled in by t(). A new one is a line above the last "" line. */
const { "": _end, ...rest } = words;
export const en = rest satisfies Record<string, Str>;
export type StringKey = keyof typeof en;
