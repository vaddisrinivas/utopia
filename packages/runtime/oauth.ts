// Signing in to a connector with OAuth 2 + PKCE (auth.oauth, docs/design/connectors.md): expo-auth-session on every platform
// (a popup on the web that comes back to /oauth, src/app/oauth.tsx; the system's auth session on phones). No secret anywhere.
import type { TokenResponse } from "expo-auth-session";
import { Platform } from "react-native";
import type { Connector, Cred } from "./connector";
import { link } from "@utopia/util/brand";

/** The redirect URI to register with the service: this site's /oauth, or utopia://oauth on phones. */
export const redirectUri = () => (Platform.OS === "web" ? `${globalThis.location.origin}${process.env.EXPO_BASE_URL ?? ""}/oauth` : link("oauth"));

/** The tokens as the account's Cred (a service that doesn't send a refresh token keeps `old`'s). */
const credOf = (t: TokenResponse, clientId: string, old?: Cred): Cred => {
  const refresh = t.refreshToken ?? old?.refresh;
  return { oauth: true, user: clientId, token: t.accessToken, ...(refresh && { refresh }), ...(t.expiresIn && t.expiresIn > 0 && { until: Date.now() + t.expiresIn * 1000 }) };
};

/** Sign in on the service's own page, then trade the code for tokens: the Cred to keep. Fails if you close it or say no. */
export async function signIn(c: Connector, clientId: string): Promise<Cred> {
  const { AuthRequest, exchangeCodeAsync } = await import("expo-auth-session"); // on demand: not loaded until someone signs in
  const o = c.auth.oauth!, discovery = { authorizationEndpoint: o.authorize, tokenEndpoint: o.token }, to = redirectUri();
  const scope: Record<string, string> = o.scopes?.length ? { scope: o.scopes.join(o.separator ?? " ") } : {}; // `separator`: Linear wants commas
  const req = new AuthRequest({ clientId, redirectUri: to, extraParams: { ...o.params, ...scope } });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`${c.name} sign-in failed: timed out`)), 5 * 60_000); }); // nobody finished in 5 minutes
  const r = await Promise.race([req.promptAsync(discovery), wait]).finally(() => clearTimeout(timer));
  if (r.type === "success") {
    try {
      return credOf(await exchangeCodeAsync({ clientId, code: r.params.code, redirectUri: to, extraParams: { code_verifier: req.codeVerifier! } }, discovery), clientId);
    } catch (e) {
      throw new Error(`${c.name} sign-in failed: ${(e as Error).message}`);
    }
  }
  const why = r.type === "error" ? r.error?.description ?? r.params.error_description ?? r.params.error : "";
  throw new Error(r.type === "error" && why ? `${c.name} sign-in failed: ${why}` : r.type === "error" || r.type === "dismiss" || r.type === "cancel" ? `${c.name} sign-in was cancelled` : `${c.name} sign-in failed`);
}
