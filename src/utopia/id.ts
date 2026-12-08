/** 16 random hex characters; secure where `crypto.getRandomValues` exists (polyfilled in _layout), else Math.random. */
export function newId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.getRandomValues) return Array.from(c.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
  let s = "";
  while (s.length < 16) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}
