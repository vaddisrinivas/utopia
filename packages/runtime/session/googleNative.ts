// Google sign-in on phones: the system browser with PKCE (expo-auth-session), back to the app on its id as a URL scheme
// (dev.utopia.app:/oauth, app.config.ts). Google takes that redirect from an iOS client, and from an Android one with
// "Custom URI scheme" turned on in its advanced settings. Google gives a refresh token: kept in the Keychain / Keystore on
// this device only (never in the vault), so later rounds renew without a window.
import { AuthRequest, exchangeCodeAsync, refreshAsync, type TokenResponse } from "expo-auth-session";
import Constants from "expo-constants";
import { secret, setSecret } from "@utopia/net/secrets";

const GOOGLE = { authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth", tokenEndpoint: "https://oauth2.googleapis.com/token" };
type Kept = { refresh: string; scopes: string[] };

/** New tokens from the kept refresh token when it covers `scopes`, else null. A refused one (revoked, expired or another client's) is forgotten: only a new sign-in helps. Offline and the like keep it. */
const renew = (ids: { clientId: string; clientSecret?: string }, kept: Kept | null, scopes: string[]) =>
  kept && scopes.every((s) => kept.scopes.includes(s)) ? refreshAsync({ ...ids, refreshToken: kept.refresh }, GOOGLE).catch((e: { code?: string }) => {
    if (e.code !== "invalid_grant" && e.code !== "invalid_client") throw e;
    setSecret("googleRefresh", "");
    return null;
  }) : null;

/** A token for `scopes`: from the refresh token when it covers them, else (`ask`, a tap) Google's sign-in in the browser. */
export async function nativeToken(client: { client_id: string; client_secret?: string }, ask: boolean, scopes: string[], what: string) {
  const ids = { clientId: client.client_id, ...(client.client_secret && { clientSecret: client.client_secret }) };
  let kept: Kept | null = null;
  try { kept = JSON.parse(secret("googleRefresh")); } catch { /* none yet */ }
  const held = (t: TokenResponse, refresh = t.refreshToken) => {
    const granted = t.scope?.split(" ") ?? scopes;
    if (refresh) setSecret("googleRefresh", JSON.stringify({ refresh, scopes: granted }));
    return { token: t.accessToken, until: Date.now() + (t.expiresIn ?? 3600) * 1000, scopes: granted };
  };
  const renewed = await renew(ids, kept, scopes);
  if (renewed) return held(renewed, kept!.refresh);
  if (!ask) throw new Error(`Sign in to ${what} again`);
  const c = Constants.expoConfig, redirectUri = `${c?.ios?.bundleIdentifier ?? c?.android?.package}:/oauth`; // lands on src/app/oauth.tsx, harmlessly
  const req = new AuthRequest({ ...ids, scopes, redirectUri, extraParams: { access_type: "offline", include_granted_scopes: "true", prompt: "consent" } });
  const r = await req.promptAsync(GOOGLE);
  if (r.type !== "success") throw new Error(r.type === "error" ? `${what} sign-in failed: ${r.error?.message ?? "refused"}` : `${what} sign-in was closed`);
  return held(await exchangeCodeAsync({ ...ids, code: r.params.code, redirectUri, extraParams: { code_verifier: req.codeVerifier! } }, GOOGLE));
}
