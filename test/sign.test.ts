// @no-shell
// @isolate: reads module-level state other files change when files share a worker (the key ring; natives other tests register; globalThis.location), so it gets its own module graph (vitest.config.mts DIRTY)
// Signed packages: tampering is caught, and updates must come from the same publisher.
import { vi } from "vitest";
vi.hoisted(() => { const m = new Map<string, string>(); Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() } }); }); // the key ring is stored by device.ts, which package.ts pulls in
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { ed25519 } from "@noble/curves/ed25519.js";
import { bytesToHex, hexToBytes } from "@noble/curves/utils.js";
import { catalogFile, parsePackage } from "@utopia/runtime/package";
import { v1to2, v2to1 } from "@utopia/spec/src/v1to2";
import { admit, follows, keygen, keyOf, learn, moveNote, recoveryNote, rev, revOf, ring, sign, stolen, verify, type Signed } from "@utopia/spec/sign";
import { canon } from "@utopia/util/json";

const app = (): Signed => JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"));

describe("signatures", () => {
  const me = keygen(), stranger = keygen();

  it("verifies, and catches any change after signing", () => {
    const signed = sign(app(), me.secret);
    expect(verify(signed)).toBe(me.key);
    expect(verify({ ...signed, name: "Habits (totally legit)" })).toBe(false);
    expect(verify(app())).toBeNull();
  });

  it("pins the first publisher; refuses tampered apps and other publishers' updates", () => {
    const pinned = admit(sign(app(), me.secret), "");
    expect(pinned).toBe(me.key);
    expect(admit(sign({ ...app(), description: "v2" }, me.secret), pinned)).toBe(me.key); // a real update
    expect(() => admit(sign({ ...app(), description: "evil" }, stranger.secret), pinned)).toThrow(/isn't from the publisher/);
    expect(() => admit(app(), pinned)).toThrow(/isn't from the publisher/); // unsigned downgrade
    expect(() => admit({ ...sign(app(), me.secret), name: "x" }, "")).toThrow(/changed after it was signed/);
    expect(admit(app(), "")).toBe(""); // unsigned, never pinned: allowed, shown as unsigned
  });
});

beforeEach(() => ring.write({})); // every test starts with an empty key ring
describe("moving to a new key, and a stolen one", () => {
  const recovery = keygen(), thief = keygen();

  it("follows a move signed by the recovery key; the new key's apps update pinned ones", () => {
    const old = keygen(), next = keygen();
    const notes = [recoveryNote(old.secret, recovery.key), moveNote(recovery.secret, old.key, next.key, false, 1)];
    expect(() => admit(sign(app(), next.secret), old.key)).toThrow(/isn't from the publisher/); // no notes: refused
    expect(admit(sign(app(), next.secret, [...notes].reverse()), old.key)).toBe(next.key); // any order
    expect(admit(sign(app(), old.secret), old.key)).toBe(old.key); // a planned move: old files stay good
    expect(follows(old.key, next.key) && !follows(next.key, old.key)).toBe(true);
  });

  it("a stolen key is refused once revoked; the thief can't move the publisher", () => {
    const old = keygen(), next = keygen();
    learn([recoveryNote(old.secret, recovery.key)]);
    learn([recoveryNote(old.secret, thief.key), moveNote(thief.secret, old.key, thief.key, false, 2)]); // the first recovery key wins
    expect(follows(old.key, thief.key)).toBe(false);
    expect(() => admit(sign(app(), thief.secret), old.key)).toThrow(/isn't from the publisher/);
    const revoke = moveNote(recovery.secret, old.key, next.key, true, 3);
    expect(admit(sign(app(), next.secret, [revoke]), old.key)).toBe(next.key);
    expect(stolen(old.key)).toBe(true);
    expect(() => admit(sign(app(), old.secret), old.key)).toThrow(/reported stolen/);
    expect(() => admit(sign(app(), old.secret), "")).toThrow(/reported stolen/);
    learn([{ ...revoke, to: thief.key }]); // a changed note doesn't verify
    expect(ring.read()[old.key].next).toBe(next.key);
    expect(follows(old.key, thief.key)).toBe(false);
  });

  it("signs an index like an app; the notes ride outside the signed body", () => {
    const me = keygen(), idx = sign({ name: "x", at: 5, apps: [] as unknown[] }, me.secret, [recoveryNote(me.secret, recovery.key)]);
    expect(verify(idx)).toBe(me.key);
    expect(verify({ ...idx, at: 4 })).toBe(false);
    expect(verify({ ...idx, signature: { ...idx.signature, keys: [] } })).toBe(me.key);
  });
});

describe("the published catalog while it is still spec 1", () => {
  const me = keygen(), v1 = (): Signed => v2to1(app() as never) as never;
  /** What the old publisher did: signed the spec 1 file as it was, byte for byte. */
  const oldSigned = (f: object, secret = me.secret) => ({ ...f, signature: { key: keyOf(secret), sig: bytesToHex(ed25519.sign(new TextEncoder().encode(canon(f)), hexToBytes(secret))) } }) as Signed;

  it("installs when the signature holds on the file as published; the installed copy verifies and keeps its rev", () => {
    const file = oldSigned(v1()), got = catalogFile(file, me.key);
    expect(got.signer).toBe(me.key);
    expect(verify(got.app as Signed)).toBe(me.key);
    expect(admit(got.app as Signed, "")).toBe(me.key);
    expect(got.rev).toBe(revOf(v1())); // the listing's rev is over the file exactly, not a conversion of it
  });
  it("refuses an unsigned or altered spec 1 file; a pasted one stays refused", () => {
    expect(() => catalogFile(v1())).toThrow(/old format/);
    expect(() => catalogFile({ ...oldSigned(v1()), name: "evil" }, me.key)).toThrow(/old format/);
    expect(() => parsePackage(oldSigned(v1()))).toThrow(/old format/);
  });
  it("a spec 2 file is verified on its own bytes, even where converting it and back would not give them", () => {
    const file = sign({ ...app(), utopia: { ...app().utopia, triggers: { foo: 1 } } } as never, me.secret) as Signed; // a key the converter would move
    const got = catalogFile(file);
    expect(got.signer).toBe(me.key);
    expect(verify(got.app as Signed)).toBe(me.key);
    expect(rev(got.app as Signed)).toBe(revOf(file));
  });
  it("a self-signed spec 1 file is refused: only the key that signed the catalog's index may publish spec 1", () => {
    const thief = keygen(), file = oldSigned(v1(), thief.secret);
    expect(() => catalogFile(file)).toThrow(/old format/);
    expect(() => catalogFile(file, me.key)).toThrow(/old format/);
    expect(catalogFile(file, thief.key).signer).toBe(thief.key);
  });
  it("a signed spec 2 file can't be swapped for a spec 1 file that converts to the same spec 2 file", () => {
    const v1 = JSON.parse(JSON.stringify(v2to1(app() as never))) as Signed & { utopia: { actions: Record<string, unknown[]> } };
    v1.utopia.actions.zz = [{ set: "/a", to: 1 }];
    const file = sign(v1to2(v1 as never) as never, me.secret) as Signed; // a publisher signs the spec 2 file
    expect(verify({ ...v1, signature: file.signature } as Signed)).toBe(me.key); // exactly what compiling the signed file gives
    v1.utopia.actions.zz = [{ set: "/a", to: 1, path: "/a" }]; // converts to the very same spec 2 file
    expect(canon(v1to2(v1 as never))).toBe(canon(v1to2({ ...v1, utopia: { ...v1.utopia, actions: { ...v1.utopia.actions, zz: [{ set: "/a", to: 1 }] } } } as never)));
    expect(verify({ ...v1, signature: file.signature } as Signed)).toBe(false);
  });
  it("a rev added after signing is not part of the signature (restore, untrash, history, sync)", () => {
    const signed = sign(app(), me.secret) as Signed, stored = JSON.parse(JSON.stringify({ ...v2to1(signed as never), signature: signed.signature })) as Signed; // as stored: compiled, no file memory
    stored.utopia.rev = revOf(signed);
    expect(verify(stored)).toBe(me.key);
    expect(admit(parsePackage(stored, false, true) as Signed, "")).toBe(me.key);
    stored.name = "changed";
    expect(verify(stored)).toBe(false);
  });
  it("spec 2 grants use W3C names: \"location\" is refused so the stored copy keeps verifying", () => {
    const f = JSON.parse(JSON.stringify(app())) as Record<string, any>;
    f.permissions = { ...f.permissions, grants: ["location"] };
    expect(() => parsePackage(f)).toThrow(/geolocation/);
    f.permissions.grants = ["geolocation"];
    expect(() => parsePackage(f)).not.toThrow();
  });
});
