// The pure rule behind test/setup/quarantine.ts: which entry (if any) applies to a test file, and whether it has expired.
export type Entry = { file: string; retry: number; timeout?: number; until?: string };
export type Verdict = { entry: Entry } | { expired: Entry } | null;

export function quarantineFor(files: Entry[], path: string, now: number): Verdict {
  const entry = files.find((f) => path.endsWith(`/${f.file}`));
  if (!entry) return null;
  return entry.until && !(now < Date.parse(entry.until)) ? { expired: entry } : { entry };
}
