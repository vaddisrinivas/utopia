// @no-shell
// Sign-in on expo-auth-session (packages/runtime/oauth.ts): the library does PKCE and the code trade; we map its answer to a Cred.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Connector } from "@utopia/runtime/connector";
import { signIn } from "@utopia/runtime/oauth";

const req = vi.hoisted(() => ({ cfg: undefined as Record<string, unknown> | undefined, result: { type: "success", params: { code: "c1" } } as Record<string, unknown>, trade: vi.fn(), disc: undefined as unknown }));
vi.mock("expo-auth-session", () => ({
  AuthRequest: class { codeVerifier = "ver1"; constructor(c: Record<string, unknown>) { req.cfg = c; } promptAsync(d: unknown) { req.disc = d; return Promise.resolve(req.result); } },
  exchangeCodeAsync: (...a: unknown[]) => req.trade(...a),
}));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "ios" } })) }));
vi.mock("@utopia/util/brand", async (orig) => ({ ...(await orig<typeof import("@utopia/util/brand")>()), ...(({ link: (p: string) => `utopia://${p}` })) }));

const lin = { id: "linear", name: "Linear", base: "https://api.linear.app", auth: { type: "oauth", oauth: { authorize: "https://linear.app/oauth/authorize", token: "https://api.linear.app/oauth/token", clientId: "ask", scopes: ["read", "issues:create"], separator: ",", params: { prompt: "consent" } } }, ops: {} } as unknown as Connector;
beforeEach(() => { req.result = { type: "success", params: { code: "c1" } }; req.trade.mockReset(); });

describe("signIn", () => {
  it("asks the service's page with the client id, redirect, joined scopes and params, then trades the code with the verifier", async () => {
    req.trade.mockResolvedValue({ accessToken: "at1", refreshToken: "rt1", expiresIn: 3600 });
    const c = await signIn(lin, "app-1");
    expect(req.cfg).toEqual({ clientId: "app-1", redirectUri: "utopia://oauth", extraParams: { prompt: "consent", scope: "read,issues:create" } });
    expect(req.disc).toEqual({ authorizationEndpoint: lin.auth.oauth!.authorize, tokenEndpoint: lin.auth.oauth!.token });
    expect(req.trade.mock.calls[0][0]).toEqual({ clientId: "app-1", code: "c1", redirectUri: "utopia://oauth", extraParams: { code_verifier: "ver1" } });
    expect(c).toMatchObject({ oauth: true, user: "app-1", token: "at1", refresh: "rt1" });
    expect(c.until! - Date.now()).toBeGreaterThan(3_590_000);
  });
  it("says so when closed, refused, or the code trade fails", async () => {
    req.result = { type: "dismiss" };
    await expect(signIn(lin, "a")).rejects.toThrow("Linear sign-in was cancelled");
    req.result = { type: "error", params: { error: "access_denied" }, error: null };
    await expect(signIn(lin, "a")).rejects.toThrow("Linear sign-in failed: access_denied");
    req.result = { type: "success", params: { code: "x" } };
    req.trade.mockRejectedValue(new Error("Bad code"));
    await expect(signIn(lin, "a")).rejects.toThrow("Linear sign-in failed: Bad code");
  });
  it("gives up after 5 minutes with nobody answering", async () => {
    vi.useFakeTimers();
    try {
      req.result = new Promise(() => {}) as never;
      const got = expect(signIn(lin, "a")).rejects.toThrow("Linear sign-in failed: timed out");
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      await got;
    } finally { vi.useRealTimers(); }
  });
});
