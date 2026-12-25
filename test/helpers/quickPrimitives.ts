// Two pure primitives the folder round spends most of its time in under Node, stood in by ones with the same output (call before the app is imported):
// PBKDF2 (60,000 rounds, which every round derives again: devicesync.ts apply() → sync.ts setRoot() drops the memo) is computed once per input,
// and unb64 (bytes.ts, a callback per byte of every sealed file) is Node's own decoder.
import { vi } from "vitest";

export function quickPrimitives() {
  const derived = new Map<string, Uint8Array>();
  vi.doMock("@noble/hashes/pbkdf2.js", async (orig) => {
    const real = await orig<typeof import("@noble/hashes/pbkdf2.js")>();
    const pbkdf2: typeof real.pbkdf2 = (hash, password, salt, opts) => {
      const k = JSON.stringify([password, salt, opts]);
      let v = derived.get(k);
      if (!v) derived.set(k, (v = real.pbkdf2(hash, password, salt, opts)));
      return v.slice();
    };
    return { ...real, pbkdf2 };
  });
  vi.doMock("@utopia/util/bytes", async (orig) => ({ ...(await orig<object>()), unb64: (s: string) => new Uint8Array(Buffer.from(s.replace(/[^A-Za-z0-9+/_-]/g, ""), "base64")) }));
}
