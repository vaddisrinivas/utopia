/** What the scan screen (src/app/scan.tsx) does with each code it reads: a code is the whole text. */
export const qrCollector = () => (s: string): { done?: string; have: number; of: number } => ({ done: s, have: 1, of: 1 });
