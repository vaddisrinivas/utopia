import notes from "./whatsnew.json";

export type News = { icon: string; title: string; text: string };
const num = (v: string) => v.split(".").map((n) => +n || 0);
const cmp = (a: string, b: string) => { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0); return 0; };
/** The newest notes at or before `version`: the release key they were written for and its lines (3 or 4 per version, data not code). */
export function whatsNew(version: string, data: Record<string, News[]> = notes): { release: string; items: News[] } {
  const release = Object.keys(data).filter((k) => cmp(k, version) <= 0).sort(cmp).pop() ?? Object.keys(data).sort(cmp)[0] ?? "";
  return { release, items: data[release] ?? [] };
}
