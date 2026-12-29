import { cap } from "@utopia/util/text";
// Dates as the person reads them: "Tomorrow, 3:00 PM", "Mon, Dec 14", never "2026-12-14 15:00".
const ISO = /\b\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})|[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?(?![\d-])|\b\w{1,20}:\/\/\S+|\b[a-z][\w./-]{0,60}[-./]\d{4}-\d{2}-\d{2}/gi; // or an address, a file's name, a number like INV-2026-12-14: `when` gives those back as they are
/** A leading date (and time) then " · " then what it is for: an agenda line. */
export const AGENDA = /^\s*(\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?)\s*·\s*([^]+)$/;

/** One ISO date, with its time if it has one, in the language of `locale`: today, tomorrow and yesterday by name, the next days by weekday, else weekday and date (the year only when it is not this one). A moment with its zone, as apps store one ("…T14:20:00.447Z"), is told by the clock here. */
export const when = (iso: string, locale: string, now = new Date()): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(iso), at = /T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(iso) ? new Date(iso) : undefined;
  if (!m) return iso;
  const [y, mo, d, h, mi] = at && +at ? [at.getFullYear(), at.getMonth() + 1, at.getDate(), at.getHours(), at.getMinutes()] : [m[1], m[2], m[3], m[4], m[5]].map((x) => (x === undefined ? undefined : Number(x)));
  if (mo! < 1 || mo! > 12 || d! < 1 || d! > 31) return iso;
  try {
    const day = new Date(y!, mo! - 1, d!), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diff = Math.round((+day - +today) / 864e5);
    const date = Math.abs(diff) <= 1 ? cap(new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(diff, "day"))
      : diff > 1 && diff < 7 ? day.toLocaleDateString(locale, { weekday: "long" })
      : day.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short", ...(y !== now.getFullYear() && { year: "numeric" }) });
    return h === undefined ? date : `${date}, ${new Date(y!, mo! - 1, d!, h, mi).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" })}`;
  } catch { return iso; }
};
/** Every ISO date in a text, written as `when` does. */
export const prettyDates = (text: string, locale: string, now?: Date): string => text.replace(ISO, (all) => when(all, locale, now));
