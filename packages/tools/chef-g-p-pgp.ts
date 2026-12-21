import { UserError } from "@utopia/util/say";
import { str, utf8, type Tool } from "./kit";
import { mk } from "./chef-g-p-lib";

// OpenPGP tools on `openpgp` (LGPL-3.0+). The licence forbids bundling it into our JS, so it stays its own file
// (public/tools/openpgp.min.mjs, see docs/tools/THIRD-PARTY.md) that is loaded on first use as a same-origin module script
// in the browser and the tool host's WebView, `require` under Node (tests, scripts).
type PGP = typeof import("openpgp");
let lib: Promise<PGP> | undefined;
const openpgp = () => (lib ??= typeof document === "undefined"
  ? Promise.resolve((process as unknown as { getBuiltinModule(n: string): typeof import("node:module") }).getBuiltinModule("node:module").createRequire(`${process.cwd()}/x.js`)("openpgp") as PGP)
  : new Promise<PGP>((ok, no) => { // a same-origin module script (public/tools/openpgp-load.mjs): the CSP forbids eval and blob scripts
      addEventListener("utopia-openpgp", () => ok((globalThis as unknown as { __utopiaOpenpgp: PGP }).__utopiaOpenpgp), { once: true });
      const s = Object.assign(document.createElement("script"), { type: "module", src: `${location.origin}${process.env.EXPO_BASE_URL ?? ""}/tools/openpgp-load.mjs` /* the site root, not the page: GitHub Pages serves under a base path */ });
      s.onerror = () => { lib = undefined; no(new Error("The OpenPGP library could not be loaded")); };
      document.head.append(s);
    }));

const CFG = { minRSABits: 512 }; // the old code opened any RSA key; GnuPG-made 1024-bit test keys must still work
const need = (s: unknown, what: string) => { if (!String(s ?? "").trim()) throw new UserError("Paste the {a0}", { a0: what }); return String(s); };
const pub = async (armoredKey: unknown, what: string) => (await openpgp()).readKey({ armoredKey: need(armoredKey, what) });
const priv = async (armored: unknown, pass: unknown) => {
  const o = await openpgp(), k = await o.readPrivateKey({ armoredKey: need(armored, "private key") });
  return k.isDecrypted() ? k : o.decryptKey({ privateKey: k, passphrase: String(pass ?? "") });
};

/** "Good signature from <uid> (key ID, HASH, made <iso>)" per signature, or "BAD or unverifiable ..." when it does not verify against the key. */
async function report(sigs: { keyID: { toHex(): string }; verified: Promise<boolean>; signature: Promise<{ packets: { hashAlgorithm: number | null; created: Date | null }[] }> }[], who: string | undefined) {
  if (!sigs.length) return "No signature found";
  const o = await openpgp();
  return (await Promise.all(sigs.map(async (s) => {
    const id = s.keyID.toHex().toUpperCase();
    try { await s.verified; } catch { return `BAD or unverifiable signature by key ${id}`; }  // error-ok: the cause adds nothing for the reader, the fixed sentence is the message
    const p = (await s.signature).packets[0];
    return `Good signature from ${who ?? "key " + id} (key ${id}, ${o.enums.read(o.enums.hash, p.hashAlgorithm!)!.toUpperCase()}${p.created ? ", made " + p.created.toISOString() : ""})`;
  }))).join("\n");
}

async function encryptTo(message: string, publicKey: unknown, signer?: Awaited<ReturnType<typeof priv>>) {
  const o = await openpgp();
  return o.encrypt({ message: await o.createMessage({ binary: utf8(message) }), encryptionKeys: await pub(publicKey, "recipient's public key"), signingKeys: signer, format: "armored", config: CFG }) as Promise<string>;
}
async function open(message: unknown, privateKey: unknown, passphrase: unknown, publicKey?: unknown) {
  const o = await openpgp();
  return o.decrypt({ message: await o.readMessage({ armoredMessage: String(message) }), decryptionKeys: await priv(privateKey, passphrase), verificationKeys: publicKey ? await pub(publicKey, "sender's public key") : undefined, format: "binary", config: CFG });
}
async function sign(message: unknown, privateKey: unknown, passphrase: unknown) {
  const o = await openpgp();
  return o.sign({ message: await o.createMessage({ binary: utf8(String(message ?? "")) }), signingKeys: await priv(privateKey, passphrase), format: "armored", config: CFG }) as Promise<string>;
}
async function verify(message: unknown, publicKey: unknown) {
  const o = await openpgp(), k = await pub(publicKey, "signer's public key"), who = k.getUserIDs()[0], t = String(message);
  if (/-----BEGIN PGP SIGNED MESSAGE-----/.test(t)) { const r = await o.verify({ message: await o.readCleartextMessage({ cleartextMessage: t }), verificationKeys: k, config: CFG }); return `${await report(r.signatures, who)}\n\n${r.data}`; }
  const r = await o.verify({ message: await o.readMessage({ armoredMessage: t }), verificationKeys: k, format: "binary", config: CFG });
  return `${await report(r.signatures, who)}\n\n${str(r.data as Uint8Array)}`;
}
async function generate(kind: string, name: string, email: string, passphrase: string) {
  const o = await openpgp();
  if (!name && !email) throw new UserError("Enter a name or email");
  const g = await o.generateKey({ ...(kind === "ECC Curve25519" ? { type: "ecc" as const, curve: "ed25519Legacy" as const } : { type: "rsa" as const, rsaBits: Number(kind.replace(/\D/g, "")) }), userIDs: [email ? { name, email } : { name }], passphrase: passphrase || undefined, format: "armored", config: CFG });
  return `${g.privateKey}\n${g.publicKey}\nFingerprint: ${(await o.readKey({ armoredKey: g.publicKey })).getFingerprint().toUpperCase()}`;
}

// ---------- Fixtures (made with GnuPG 2.5) ----------
const ED_PUB = `-----BEGIN PGP PUBLIC KEY BLOCK-----

mDMEaxXmQBYJKwYBBAHaRw8BAQdArSicH+gnLc4XhrRZO8trNYmPIKJMnUel7JmE
saISRKK0HFRlc3QgVXNlciA8dGVzdEBleGFtcGxlLmNvbT6IrwQTFgoAVxYhBBf4
q/QtG2EtKI5hAXTEVUC0oekdBQJrFeZAGxSAAAAAAAQADm1hbnUyLDIuNSsxLjEy
LDAsMwIbAwULCQgHAgIiAgYVCgkICwIEFgIDAQIeBwIXgAAKCRB0xFVAtKHpHZ3x
AQD3nCR+EUgGcgZwu349wiHHiY1JWK32GthtF9IUFRsI8wD/U1a46w6x49KMcUqj
wk9XOfTjlLsymWMl2mYvVToMKw24OARrFeZAEgorBgEEAZdVAQUBAQdAmo6riu9x
f/ERffHRek8RUyGFDISfHXTw7fw4uA49UBADAQgHiJQEGBYKADwWIQQX+Kv0LRth
LSiOYQF0xFVAtKHpHQUCaxXmQBsUgAAAAAAEAA5tYW51MiwyLjUrMS4xMiwwLDMC
GwwACgkQdMRVQLSh6R3WYgEA3D7IVvbMqdM7jObrhZgmkSsO1oLkmCj7haqJDDzR
5SsBAL5Hv4/QWNR1KU/sEyuUJDi0g6NmznUDMoQx5y76Q30O
=Qpx/
-----END PGP PUBLIC KEY BLOCK-----`;
const ED_SEC = `-----BEGIN PGP PRIVATE KEY BLOCK-----

lFgEaxXmQBYJKwYBBAHaRw8BAQdArSicH+gnLc4XhrRZO8trNYmPIKJMnUel7JmE
saISRKIAAQCz0DolWGHCuH/R8vPZ5Dx3nsY6MrbYJFZ5+6z+P4lVDRHbtBxUZXN0
IFVzZXIgPHRlc3RAZXhhbXBsZS5jb20+iK8EExYKAFcWIQQX+Kv0LRthLSiOYQF0
xFVAtKHpHQUCaxXmQBsUgAAAAAAEAA5tYW51MiwyLjUrMS4xMiwwLDMCGwMFCwkI
BwICIgIGFQoJCAsCBBYCAwECHgcCF4AACgkQdMRVQLSh6R2d8QEA95wkfhFIBnIG
cLt+PcIhx4mNSVit9hrYbRfSFBUbCPMA/1NWuOsOsePSjHFKo8JPVzn045S7Mplj
JdpmL1U6DCsNnF0EaxXmQBIKKwYBBAGXVQEFAQEHQJqOq4rvcX/xEX3x0XpPEVMh
hQyEnx108O38OLgOPVAQAwEIBwAA/1vD7w2J7mVn3FZL1+Vuq+jlAODv2MX7lczV
Tq1JGGbgFLqIlAQYFgoAPBYhBBf4q/QtG2EtKI5hAXTEVUC0oekdBQJrFeZAGxSA
AAAAAAQADm1hbnUyLDIuNSsxLjEyLDAsMwIbDAAKCRB0xFVAtKHpHdZiAQDcPshW
9syp0zuM5uuFmCaRKw7WguSYKPuFqokMPNHlKwEAvke/j9BY1HUpT+wTK5QkOLSD
o2bOdQMyhDHnLvpDfQ4=
=yM2p
-----END PGP PRIVATE KEY BLOCK-----`;
const RSA_PUB = `-----BEGIN PGP PUBLIC KEY BLOCK-----

mI0EaxXmZAEEAN/oILBybRlQGtXGJ9vNwmb/1bKZlKuTNYkUgzVgleGN9uYF0c0f
O4xgKM0EbLuscNLNqGYB7+OYPgrVIUDDH54uHPSwJ+HtylqVGIDShjVWYCHe/lkF
AaN2mQzlrMWrnB9JxDgCFZX6z5swyW6dPnXQvtLG+ASV1jGTsMLRJWfpABEBAAG0
GlJTQSBVc2VyIDxyc2FAZXhhbXBsZS5jb20+iO0EEwEIAFcWIQRK7wodInrmyv7Q
UOkZ+8xW1Q011QUCaxXmZBsUgAAAAAAEAA5tYW51MiwyLjUrMS4xMiwwLDMCGwMF
CwkIBwICIgIGFQoJCAsCBBYCAwECHgcCF4AACgkQGfvMVtUNNdVeewQAp32Tyjt4
EYS6c2ZUbOTlu93KgTiqLkyEQ+5QB5y2HWkeNf3Uj+FDw3oiqEp9tM7A7NAtA6rg
n0ZStryx/m0rVia8wyTp6L79eexyRwqegp5DTalwNDoUVrJnwJl1InkarB7Hc2Nn
ghbebgT4XFW3SedQpIiDyNjUWJioVR5d9yS4jQRrFeZkAQQA9YeOQoR8z56sJhKi
rd68ecKbZ8n76/h3OcQxDLlVZB8bu0Dg5iAwUqJVO6fi+0y38CBOuA6uqK3M1gkS
abuoIOjaqtYy4/+tPez6LmltJOBLs3V4KxlQlBTWdyrODmo6+Z7KczLHsp1ejlMW
ffq6mTDUcEaOLG7tOKmyou0IMVcAEQEAAYjSBBgBCAA8FiEESu8KHSJ65sr+0FDp
GfvMVtUNNdUFAmsV5mQbFIAAAAAABAAObWFudTIsMi41KzEuMTIsMCwzAhsMAAoJ
EBn7zFbVDTXVG4UEAKk/ecHAUOSzoWDrKI6c84CMEqh4YSXtNfNaGXmIsvqavxsH
tPc4AyraFyW2i12TTvR1AXn6nC2QtvDmC/1HXypIFc8hYXvpQv8Uw/rf0zytR5Ig
8LzXgE8uWrTOKvzLT6J9K4FEZT55BMCWn400OafmTsdcmX9jtUW9UkQxRzxA
=MIPG
-----END PGP PUBLIC KEY BLOCK-----`;
const RSA_SEC = `-----BEGIN PGP PRIVATE KEY BLOCK-----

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
=iovC
-----END PGP PRIVATE KEY BLOCK-----`;
const MSG_ED = `-----BEGIN PGP MESSAGE-----

hF4Da83fwQ4XDMcSAQdAF0byEnYwgvfS24Ue89WU6/+LXm7izCi88x/gJwZakQEw
tU9kE2ijcD+mkUmr7clkxQaEBHyJ3ntrvYHcestHj5lKbpdze3vjuuggWIv4FWDH
1FMBCQIQKby8vwOZ9qdJTJwNGvBXoh77Rg4rVfEtiJ6dn5z0agxw4iwUQGp+8v34
beHTD53XRoj/WauOUbXeY6XleDt72C6JMXIkcM1/Wcrm70/m9Q==
=Km0A
-----END PGP MESSAGE-----`;
const MSG_RSA = `-----BEGIN PGP MESSAGE-----

hIwD+FzbxsMqGz8BA/9SbtJqnvd0iw05p108S8k7XkyO9W7QI7nUdn5ydXisZ10H
K0bVu4OhUUpbwRVNkZc4AP75zosXkSW1QXmZQKlHQCObqXRBQ5FyGnWCNhgKiF/o
GXnUVhHpMtknmwcI0siLyVMG66zHX7khZp+W49O/zIFI/iloZOX+cy56bxNT3dRT
AQkCEOCyth2IbVjoR3ORBjuEtbRArbIF7Ln4Fl5zjyUR0wOkIzrEliwxjRYqh31h
oNOtXCqHDCk/5jvHgj8V4M1kHp/b+4zKaSWmjfeMI5JkeCY=
=iwzk
-----END PGP MESSAGE-----`;
const MSG_SIGNED = `-----BEGIN PGP MESSAGE-----

owGbwMvMwCVWciTUYcvCl7KMa0SSWHP1SipKskWfhWek5uTkKxSkF3QsZmEQ42Lw
FlNkEf+x+ouudKKuRl8iI0wXKxNItbRIAwMQsDDw5SbmlRrpGOmZahvqGRrpGOgY
C8qUpBaXOKRWJOYW5KTqJefnMnBxCsD0/2Bj+MN7c5X0t90L7qv8nSlzUFDgeOW7
WbsPf/02I8057Kvf5O++jAwbSk68vj7XWCiTYeavC9XTap1XnpYvWcxgncK3xtXZ
+wMLAA==
=jOMu
-----END PGP MESSAGE-----`;
const MSG_CLEAR = `-----BEGIN PGP SIGNED MESSAGE-----
Hash: SHA512

hello pgp
-----BEGIN PGP SIGNATURE-----

iKMEARYKAEsWIQQX+Kv0LRthLSiOYQF0xFVAtKHpHQUCaxXmVxsUgAAAAAAEAA5t
YW51MiwyLjUrMS4xMiwwLDMRHHRlc3RAZXhhbXBsZS5jb20ACgkQdMRVQLSh6R0B
0gEA8T2dU0hRw53UgsjUzWLKu0rBswsR8jJXZl7Pr5q4bp4A/jkWbWKw6uv6LBhP
XRhRvto43M2SN4EWRcuRxVmvktYA
=q4WU
-----END PGP SIGNATURE-----`;
const MSG_ENCSIG = `-----BEGIN PGP MESSAGE-----

hF4Da83fwQ4XDMcSAQdAsHRNz34R8vtqvkDM1S0gXBxpJ0GwbxhyFnlFJj1mi1cw
sfgC4eOahxrbIgSZcVyCsQOWn+bP+G0SQbH0m9P7ffZo0AqslNtcGko0Q6IimIyK
1MB9AQkCEC4GukKo/DvvZ8u9GHr8awPD9dYypyYpkFajhziVtohTTmZz3resozVZ
FZNTGefDIFFpgCn2JXGRPKZI+DMJ7NAmBksk5BZYdNt7eLpeMjCRl9QjEZARAOhn
HGq6PK6EiyvwxxYfqKCOXb2weoKxIVmOAljtvkQZV3LWg13sVCznOt0615gf0bzX
4KWyDAHStB9lZ1mOI5o1TY7ZJXHJM3WI8w95PJ0csRvUYjJu6vkpwlZoGw7UuAja
cLCAd5wn5+JlFf8QS/ifzecT2F7I2xdoVcEWEMwyPe12BAabl8JyN7fjikZ6+TnG
pI0k0EUi4gW7frqECSMjk9UTsMXcfFImBXg5kjwuK9yGdOC2W4wIax4yGVYfHID9
GaUjvctLoPBRleRaP+DhH52hPzmRx+nV1vqp5yWA4Yw=
=5M+o
-----END PGP MESSAGE-----`;

// ---------- Tools ----------
const msgIn = { name: "message", kind: "long" as const };
const BLOCK = (kind: string) => new RegExp(`-----BEGIN PGP ${kind} KEY BLOCK-----[\\s\\S]*?-----END PGP ${kind} KEY BLOCK-----`);
export const tools: Tool[] = [
  mk({
    id: "generate-pgpkey-pair", name: "Generate PGP Key Pair", summary: "Create an OpenPGP key pair (Ed25519/Curve25519 or RSA) with an optional passphrase.", group: "crypto",
    in: [{ name: "type", kind: "choice", options: ["ECC Curve25519", "RSA 2048", "RSA 3072", "RSA 4096"], value: "ECC Curve25519" }, { name: "name" }, { name: "email" }, { name: "passphrase", kind: "secret" }],
    run: (i) => generate(String(i.type), String(i.name ?? ""), String(i.email ?? ""), String(i.passphrase ?? "")),
    tests: [
      [{ name: "Ada", email: "ada@example.com" }, async (o) => { const s = String(o), pk = s.match(BLOCK("PUBLIC"))![0], sec = s.match(BLOCK("PRIVATE"))![0], m = str((await open(await encryptTo("hi", pk), sec, "")).data as Uint8Array); return (await pub(pk, "key")).getUserIDs()[0] === "Ada <ada@example.com>" && m === "hi"; }],
      [{ name: "Bob", passphrase: "pw" }, async (o) => { const sec = String(o).match(BLOCK("PRIVATE"))![0]; try { await priv(sec, "nope"); return false; } catch { return (await priv(sec, "pw")).isDecrypted(); } }],
    ],
  }),
  mk({
    id: "pgpencrypt", name: "PGP Encrypt", summary: "Encrypt a message to an OpenPGP public key (armored output).", group: "crypto",
    in: [msgIn, { name: "publicKey", label: "Recipient public key", kind: "long" }],
    run: (i) => encryptTo(String(i.message ?? ""), i.publicKey),
    tests: [
      [{ message: "secret note", publicKey: ED_PUB }, async (o) => String(o).startsWith("-----BEGIN PGP MESSAGE-----") && str((await open(o, ED_SEC, "")).data as Uint8Array) === "secret note"],
      [{ message: "to rsa", publicKey: RSA_PUB }, async (o) => str((await open(o, RSA_SEC, "secret pass")).data as Uint8Array) === "to rsa"],
    ],
  }),
  mk({
    id: "pgpdecrypt", name: "PGP Decrypt", summary: "Decrypt an OpenPGP message with your private key (and its passphrase).", group: "crypto",
    in: [msgIn, { name: "privateKey", label: "Private key", kind: "long" }, { name: "passphrase", kind: "secret" }],
    run: async (i) => str((await open(i.message, i.privateKey, i.passphrase)).data as Uint8Array),
    tests: [[{ message: MSG_ED, privateKey: ED_SEC }, "hello pgp"], [{ message: MSG_RSA, privateKey: RSA_SEC, passphrase: "secret pass" }, "hello pgp"]],
  }),
  mk({
    id: "pgpsign", name: "PGP Sign", summary: "Sign a message with your OpenPGP private key (armored signed message).", group: "crypto",
    in: [msgIn, { name: "privateKey", label: "Private key", kind: "long" }, { name: "passphrase", kind: "secret" }],
    run: (i) => sign(i.message, i.privateKey, i.passphrase),
    tests: [
      [{ message: "signed text", privateKey: ED_SEC }, async (o) => { const v = await verify(o, ED_PUB); return v.startsWith("Good signature") && v.endsWith("signed text"); }],
      [{ message: "rsa signed", privateKey: RSA_SEC, passphrase: "secret pass" }, async (o) => (await verify(o, RSA_PUB)).startsWith("Good signature")],
    ],
  }),
  mk({
    id: "pgpverify", name: "PGP Verify", summary: "Verify a signed or clear-signed OpenPGP message against the signer's public key.", group: "crypto",
    in: [msgIn, { name: "publicKey", label: "Signer's public key", kind: "long" }],
    run: (i) => verify(i.message, i.publicKey),
    tests: [
      [{ message: MSG_SIGNED, publicKey: ED_PUB }, (o) => String(o).startsWith("Good signature from Test User <test@example.com> (key 74C45540B4A1E91D, SHA512") && String(o).endsWith("hello pgp")],
      [{ message: MSG_CLEAR, publicKey: ED_PUB }, (o) => String(o).startsWith("Good signature from Test User") && String(o).endsWith("hello pgp")],
      [{ message: MSG_SIGNED, publicKey: RSA_PUB }, (o) => String(o).startsWith("BAD or unverifiable signature by key 74C45540B4A1E91D")],
    ],
  }),
  mk({
    id: "pgpencrypt-and-sign", name: "PGP Encrypt and Sign", summary: "Sign with your private key and encrypt to a recipient's public key in one message.", group: "crypto",
    in: [msgIn, { name: "privateKey", label: "Your private key", kind: "long" }, { name: "passphrase", kind: "secret" }, { name: "publicKey", label: "Recipient public key", kind: "long" }],
    run: async (i) => encryptTo(String(i.message ?? ""), i.publicKey, await priv(i.privateKey, i.passphrase)),
    tests: [[{ message: "both", privateKey: ED_SEC, publicKey: RSA_PUB }, async (o) => { const m = await open(o, RSA_SEC, "secret pass", ED_PUB); return str(m.data as Uint8Array) === "both" && m.signatures.length === 1 && (await m.signatures[0].verified); }]],
  }),
  mk({
    id: "pgpdecrypt-and-verify", name: "PGP Decrypt and Verify", summary: "Decrypt a message and check the sender's signature inside it.", group: "crypto",
    in: [msgIn, { name: "privateKey", label: "Your private key", kind: "long" }, { name: "passphrase", kind: "secret" }, { name: "publicKey", label: "Sender's public key", kind: "long" }],
    run: async (i) => { const m = await open(i.message, i.privateKey, i.passphrase, need(i.publicKey, "sender's public key")); return `${m.signatures.length ? await report(m.signatures, (await pub(i.publicKey, "sender's public key")).getUserIDs()[0]) : "The message is not signed"}\n\n${str(m.data as Uint8Array)}`; },
    tests: [
      [{ message: MSG_ENCSIG, privateKey: ED_SEC, publicKey: RSA_PUB }, (o) => String(o).startsWith("Good signature from RSA User <rsa@example.com>") && String(o).endsWith("hello pgp")],
      [{ message: MSG_ED, privateKey: ED_SEC, publicKey: RSA_PUB }, "The message is not signed\n\nhello pgp"],
    ],
  }),
];
