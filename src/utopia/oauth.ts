// Signing in to a connector with OAuth 2 + PKCE (auth.oauth, docs/design/connectors.md). Web: a popup on the service's
// page that comes back to /oauth (src/app/oauth.tsx), which hands the code over a BroadcastChannel (a provider's COOP
// header can cut window.opener). Phones: the browser, back through utopia://oauth to the same route. No secret anywhere.
import { CryptoDigestAlgorithm, digest } from "expo-crypto";
import { Linking, Platform } from "react-native";
import { authorizeUrl, exchangeCode, pkce, type Connector, type Cred } from "./connector";
import { link } from "../brand";

type Back = { code?: string; state?: string; error?: string; error_description?: string };
const web = Platform.OS === "web", CHANNEL = "utopia-oauth";
let waiting: { state: string; done: (b: Back) => void } | undefined; // memory only: the verifier never touches storage

/** The redirect URI to register with the service: this site's /oauth, or utopia://oauth on phones. */
export const redirectUri = () => (web ? `${globalThis.location.origin}${process.env.EXPO_BASE_URL ?? ""}/oauth` : link("oauth"));

/** /oauth: the service sent the person back. Hand the answer to the sign-in waiting for it (here, or in the window that opened this one). */
export function oauthBack(b: Back) {
  if (waiting) return waiting.done(b);
  if (web && typeof BroadcastChannel !== "undefined") {
    const ch = new BroadcastChannel(CHANNEL);
    ch.postMessage(b);
    ch.close();
  }
}

/** Sign in on the service's own page, then trade the code for tokens: the Cred to keep. Fails if you close it or say no. */
export async function signIn(c: Connector, clientId: string, f?: typeof fetch): Promise<Cred> {
  const { verifier, challenge } = await pkce(web ? undefined : (d) => digest(CryptoDigestAlgorithm.SHA256, d as Uint8Array<ArrayBuffer>));
  const state = [...globalThis.crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, "0")).join(""), to = redirectUri();
  const ch = web && typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL) : undefined;
  const back = new Promise<Back>((done) => {
    waiting = { state, done };
    if (ch) ch.onmessage = (e: MessageEvent<Back>) => done(e.data);
  });
  try {
    const url = authorizeUrl(c, clientId, to, state, challenge);
    if (web) {
      if (!globalThis.open(url, CHANNEL, "popup,width=520,height=720")) throw new Error("Allow pop-ups for this site, then sign in again");
    } else await Linking.openURL(url);
    const b = await Promise.race([back, new Promise<Back>((done) => setTimeout(() => done({ error: "timed out" }), 5 * 60_000))]);
    if (b.state !== state || !b.code) throw new Error(b.error === "access_denied" ? `${c.name} sign-in was cancelled` : `${c.name} sign-in failed${b.error ? `: ${b.error_description ?? b.error}` : ""}`);
    return await exchangeCode(c, clientId, b.code, verifier, to, f);
  } finally {
    waiting = undefined;
    ch?.close();
  }
}
