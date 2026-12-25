// Hermes (the phones' engine) has no Intl.RelativeTimeFormat, and a screen that says "2 hours ago" went down on it (Settings, once a sync has run).
// The same words in English, as `numeric: "auto"` gives them; an engine that has its own keeps it.
type Unit = "second" | "minute" | "hour" | "day" | "month" | "year";
class English {
  format(n: number, unit: Unit): string {
    if (unit === "day" && Math.abs(n) <= 1) return ["yesterday", "today", "tomorrow"][n + 1]!;
    if (!n) return unit === "second" ? "now" : `this ${unit}`;
    const a = Math.abs(n), x = `${a} ${unit}${a === 1 ? "" : "s"}`;
    return n < 0 ? `${x} ago` : `in ${x}`;
  }
}
(Intl as { RelativeTimeFormat?: unknown }).RelativeTimeFormat ??= English;
