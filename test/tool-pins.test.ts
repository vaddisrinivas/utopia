// ADR 0068 / L24: the registry client keeps its pin between runs.
import { beforeEach, expect, it, vi } from "vitest";
import { acceptIndex, loadPin } from "../packages/tools/pins";
import { certify, emptyIndex, keypair, signIndex } from "../relay/registry/index";

beforeEach(() => { const m = new Map<string, string>(); vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }); });

it("the registry client keeps its pin: an older index is refused after a restart", () => {
    const root = keypair(), ci = keypair(), now = 1000, cert = certify(root.secret, { key: ci.key, epoch: 1, expires: 9999, revokes: [] });
    const at = (seq: number) => signIndex({ ...emptyIndex(5000), seq }, ci.secret, cert);
    expect(acceptIndex(at(5), root.key, now)).toMatchObject({ ok: true });
    expect(loadPin()).toEqual({ seq: 5, epoch: 1 });
    expect(acceptIndex(at(4), root.key, now)).toMatchObject({ ok: false, reason: expect.stringContaining("rollback") });
    expect(acceptIndex(at(6), root.key, now)).toMatchObject({ ok: true });
});
