// Quick add for a TextField (`quickAdd`): one typed line ("milk tomorrow 5pm #shop !high") becomes the fields of a new item.
// The parsing is parseText (chrono-node for the date and time, marks for #tag, @person, !priority, amounts, "every …"); this adds the words people type for a priority: !urgent and !high are 1, !medium 2, !low 3.
import { parseText } from "@utopia/util/quickadd";

const LEVEL: Record<string, number> = { urgent: 1, high: 1, medium: 2, med: 2, normal: 2, low: 3 };

/** The line as fields. `fields` (names, or an object keyed by them) limits what is filled to what the list has; without it every part found is returned. */
export function quickAdd(text: unknown, fields?: unknown, now = new Date(), locale = "en"): Record<string, unknown> {
  const line = String(text ?? "").replace(/(^|\s)!(urgent|high|medium|med|normal|low)(?=\s|$)/gi, (_, sp: string, w: string) => `${sp}!${LEVEL[w.toLowerCase()]}`);
  return parseText(line, fields, now, locale);
}
