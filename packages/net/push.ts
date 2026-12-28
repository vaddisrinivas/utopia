// End-to-end encrypted push (ADR 0069): the sender seals the text to the device's public id (hookbox sealTo), the relay only forwards that
// ciphertext to Web Push (VAPID), APNs or FCM. Pure: transports are injected. APNs/FCM credentials are the owner's, named "$secret:NAME"
// (the L53 pattern), optional: with none, only web subscriptions are served. A subscription the service reports gone is pruned.
import { createPrivateKey, createSign, sign as edSign } from "node:crypto";

export type Sub = { kind: "web"; endpoint: string; keys: { p256dh: string; auth: string } } | { kind: "apns" | "fcm"; token: string };
/** Quiet hours as local hours [from, to) (may wrap midnight) and the device's UTC offset in minutes. */
export type Quiet = { from: number; to: number; tz?: number };
export type Device = { subs: Sub[]; quiet?: Quiet };
export type Creds = { apns?: { key: string; keyId: string; teamId: string; topic: string; host?: string }; fcm?: { project: string; account: string } };
export type Verdict = "ok" | "gone" | "fail";
export type Transport = (sub: Sub, box: string) => Promise<Verdict>;
export type Result = { device: Device; sent: number; pruned: number; skipped?: "quiet" | "none"; unconfigured: number };


export const quietNow = (q: Quiet | undefined, now: number) => {
  if (!q || q.from === q.to) return false;
  const h = Math.floor((((now / 6e4 + (q.tz ?? 0)) % 1440) + 1440) % 1440 / 60);
  return q.from < q.to ? h >= q.from && h < q.to : h >= q.from || h < q.to;
};
/** `$secret:NAME` -> its value; anything else as it is. Throws when a named secret isn't set. */
export const resolve = (v: string, secret: (n: string) => string | undefined) => v.replace(/\$secret:([A-Za-z0-9_.-]+)/g, (_, n) => { const s = secret(n); if (s === undefined) throw new Error(`secret ${n} isn't set`); return s; });

/** Forward `box` to each subscription. `urgent` ignores quiet hours. Gone subscriptions are dropped from the returned device. */
export async function deliver(dev: Device, box: string, send: { web?: Transport; apns?: Transport; fcm?: Transport }, o: { now?: number; urgent?: boolean } = {}): Promise<Result> {
  if (!dev.subs.length) return { device: dev, sent: 0, pruned: 0, skipped: "none", unconfigured: 0 };
  if (!o.urgent && quietNow(dev.quiet, o.now ?? Date.now())) return { device: dev, sent: 0, pruned: 0, skipped: "quiet", unconfigured: 0 };
  let sent = 0, unconfigured = 0;
  const keep: Sub[] = [];
  await Promise.all(dev.subs.map(async (s) => {
    const t = send[s.kind];
    if (!t) { unconfigured++; keep.push(s); return; }
    const v = await t(s, box).catch((): Verdict => "fail");
    if (v === "ok") sent++;
    if (v !== "gone") keep.push(s);
  }));
  const order = dev.subs.filter((s) => keep.includes(s));
  return { device: { ...dev, subs: order }, sent, pruned: dev.subs.length - keep.length, unconfigured };
}

const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const status = (s: number, gone: number[]): Verdict => (s >= 200 && s < 300 ? "ok" : gone.includes(s) ? "gone" : "fail");

/** Web Push: `sendNotification` is web-push's (VAPID); 404 and 410 mean the subscription expired. */
export const webTransport = (send: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string) => Promise<{ statusCode: number }>): Transport => async (s, box) => {
  if (s.kind !== "web") return "fail";
  try { return status((await send(s, box)).statusCode, [404, 410]); } catch (e) { return status((e as { statusCode?: number }).statusCode ?? 0, [404, 410]); }
};
/** APNs (HTTP/2 via the injected fetch, e.g. undici with allowH2): a provider JWT (ES256) signed with the owner's .p8; 410 is gone, and so is what both Apple's live and test server call a BadDeviceToken. */
export const apnsTransport = (c: NonNullable<Creds["apns"]>, secret: (n: string) => string | undefined, http: typeof fetch, now = () => Date.now()): Transport => {
  let jwt = { t: "", at: 0 };
  return async (s, box) => {
    if (s.kind !== "apns") return "fail";
    if (now() - jwt.at > 40 * 60e3) {
      const h = b64u(JSON.stringify({ alg: "ES256", kid: resolve(c.keyId, secret) })), p = b64u(JSON.stringify({ iss: resolve(c.teamId, secret), iat: Math.floor(now() / 1000) }));
      jwt = { t: `${h}.${p}.${b64u(edSign("sha256", Buffer.from(`${h}.${p}`), { key: createPrivateKey(resolve(c.key, secret)), dsaEncoding: "ieee-p1363" }))}`, at: now() };
    }
    const live = "api.push.apple.com", test = "api.sandbox.push.apple.com", first = c.host ?? live;
    const post = (host: string) => http(`https://${host}/3/device/${s.token}`, { method: "POST", headers: { authorization: `bearer ${jwt.t}`, "apns-topic": resolve(c.topic, secret), "apns-push-type": "alert" }, body: JSON.stringify({ aps: { alert: { title: "Utopia" }, "mutable-content": 1 }, box }) });
    const bad = async (r: Response) => r.status === 400 && /"BadDeviceToken"/.test(await r.clone().text());
    const r = await post(first);
    if (!(await bad(r))) return status(r.status, [410]);
    const other = first === live ? test : first === test ? live : "", r2 = other ? await post(other) : undefined; // a good address is refused the same way by the wrong server: only both refusing it means it is dead
    return !r2 ? "fail" : (await bad(r2)) ? "gone" : status(r2.status, []);
  };
};
/** FCM HTTP v1: a service-account JWT (RS256) swapped for an access token; 404 UNREGISTERED is gone. */
export const fcmTransport = (c: NonNullable<Creds["fcm"]>, secret: (n: string) => string | undefined, http: typeof fetch, now = () => Date.now()): Transport => {
  let tok = { t: "", exp: 0 };
  return async (s, box) => {
    if (s.kind !== "fcm") return "fail";
    if (now() >= tok.exp) {
      const acct = JSON.parse(resolve(c.account, secret)) as { client_email: string; private_key: string; token_uri?: string };
      const uri = acct.token_uri ?? "https://oauth2.googleapis.com/token", iat = Math.floor(now() / 1000);
      const h = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" })), p = b64u(JSON.stringify({ iss: acct.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: uri, iat, exp: iat + 3600 }));
      const sig = createSign("RSA-SHA256").update(`${h}.${p}`).sign(acct.private_key).toString("base64url");
      const r = await http(uri, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${h}.${p}.${sig}` });
      if (!r.ok) return "fail";
      tok = { t: ((await r.json()) as { access_token: string }).access_token, exp: now() + 50 * 60e3 };
    }
    const r = await http(`https://fcm.googleapis.com/v1/projects/${resolve(c.project, secret)}/messages:send`, { method: "POST", headers: { authorization: `Bearer ${tok.t}`, "content-type": "application/json" }, body: JSON.stringify({ message: { token: s.token, data: { box } } }) });
    return status(r.status, [404]);
  };
};
