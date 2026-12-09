import RC2Encrypt from "cyberchef/src/core/operations/RC2Encrypt.mjs";
import RC2Decrypt from "cyberchef/src/core/operations/RC2Decrypt.mjs";
import RC4 from "cyberchef/src/core/operations/RC4.mjs";
import RC4Drop from "cyberchef/src/core/operations/RC4Drop.mjs";
import RC6Encrypt from "cyberchef/src/core/operations/RC6Encrypt.mjs";
import RC6Decrypt from "cyberchef/src/core/operations/RC6Decrypt.mjs";
import SM4Encrypt from "cyberchef/src/core/operations/SM4Encrypt.mjs";
import SM4Decrypt from "cyberchef/src/core/operations/SM4Decrypt.mjs";
import TEAEncrypt from "cyberchef/src/core/operations/TEAEncrypt.mjs";
import TEADecrypt from "cyberchef/src/core/operations/TEADecrypt.mjs";
import XTEAEncrypt from "cyberchef/src/core/operations/XTEAEncrypt.mjs";
import XTEADecrypt from "cyberchef/src/core/operations/XTEADecrypt.mjs";
import XXTEAEncrypt from "cyberchef/src/core/operations/XXTEAEncrypt.mjs";
import XXTEADecrypt from "cyberchef/src/core/operations/XXTEADecrypt.mjs";
import Rabbit from "cyberchef/src/core/operations/Rabbit.mjs";
import Salsa20 from "cyberchef/src/core/operations/Salsa20.mjs";
import XSalsa20 from "cyberchef/src/core/operations/XSalsa20.mjs";
import TwofishEncrypt from "cyberchef/src/core/operations/TwofishEncrypt.mjs";
import TwofishDecrypt from "cyberchef/src/core/operations/TwofishDecrypt.mjs";
import TripleDESEncrypt from "cyberchef/src/core/operations/TripleDESEncrypt.mjs";
import TripleDESDecrypt from "cyberchef/src/core/operations/TripleDESDecrypt.mjs";
import RSAEncrypt from "cyberchef/src/core/operations/RSAEncrypt.mjs";
import RSADecrypt from "cyberchef/src/core/operations/RSADecrypt.mjs";
import SM2Encrypt from "cyberchef/src/core/operations/SM2Encrypt.mjs";
import SM2Decrypt from "cyberchef/src/core/operations/SM2Decrypt.mjs";
import SUB from "cyberchef/src/core/operations/SUB.mjs";
import XOR from "cyberchef/src/core/operations/XOR.mjs";
import XORBruteForce from "cyberchef/src/core/operations/XORBruteForce.mjs";
import { chef } from "./cc";
import { b64, hex, unhex, utf8, type Field, type Inputs, type Out, type Tool } from "./kit";
import { binIn, bytesOf, ch, emit, keyIn, latin1, outIn, read, T, unlatin1 } from "./chef-q-z";

// Ciphers: CyberChef ops (hex in, hex out) behind the tool inputs.

const tog = (b: Uint8Array) => ({ string: hex(b), option: "Hex" });
const errOut = async (f: () => Promise<Out>): Promise<Out> => { try { return await f(); } catch (e) { return `Error: ${(e as Error).message}`; } };
/** Runs one CyberChef cipher on the hex of the input and shapes its hex output. */
const cipher = (Op: unknown, i: Inputs, name: string, a: Record<string, unknown>) => errOut(async () => emit(unhex(await ch(Op, hex(read(i)), { Input: "Hex", Output: "Hex", ...a })), i, name));
const MODES = ["CBC", "ECB", "CFB", "OFB", "CTR"];
/** An encrypt/decrypt pair of tools for a block cipher; `args` adds the cipher's own arguments. */
function blockPair(id: string, name: string, ops: [unknown, unknown], size: number, args: (i: Inputs) => Record<string, unknown>, tests: [Tool["tests"], Tool["tests"]], extra: Field[] = []): Tool[] {
  return (["encrypt", "decrypt"] as const).map((dir, d) => T({
    id: id.replace("$", dir), name: `${name} ${dir === "encrypt" ? "Encrypt" : "Decrypt"}`, group: "crypto",
    summary: `${dir === "encrypt" ? "Encrypt" : "Decrypt"} data with ${name} (ECB, CBC, CFB, OFB or CTR).`,
    in: [...binIn("input", d ? "Hex" : "UTF-8"), ...keyIn("key", "Hex"), ...keyIn("iv", "Hex"), { name: "mode", kind: "choice", options: MODES, value: "CBC" }, { name: "padding", kind: "bool", value: true, label: "PKCS#7 padding (ECB/CBC)" }, ...extra, outIn(d ? "UTF-8" : "Hex")],
    run: (i) => {
      const iv = bytesOf(i.iv, i.ivFormat);
      return cipher(ops[d], i, `${dir}ed.bin`, { Key: tog(bytesOf(i.key, i.keyFormat)), IV: tog(iv.length ? iv : new Uint8Array(size)), Mode: i.mode, Padding: i.padding === false ? "NO" : "PKCS5", ...args(i) });
    },
    tests: tests[d],
  }));
}
const noPad = (i: Inputs) => (i.padding === false && (i.mode === "CBC" || i.mode === "ECB") ? `${i.mode}/NoPadding` : i.mode);
const stream = (Op: unknown, i: Inputs, name: string, a: Record<string, unknown> = {}) => cipher(Op, i, name, { Key: tog(bytesOf(i.key, i.keyFormat)), ...a });
const rc4 = (Op: unknown, i: Inputs, a: Record<string, unknown> = {}) => stream(Op, i, "rc4.bin", { Passphrase: tog(bytesOf(i.key, i.keyFormat)), "Input format": "Hex", "Output format": "Hex", ...a });
const streamIn = (keyFmt = "Hex"): Field[] => [...keyIn("key", keyFmt)];
const sym = (Op: unknown, i: Inputs, a: Record<string, unknown>) => errOut(async () => emit((await chef(Op as never, read(i), a)) as Uint8Array, i, "out.bin"));

// Test-only throwaway RSA-1024 key (generated with OpenSSL for these tests; protects nothing).
const TEST_RSA = `-----BEGIN PRIVATE KEY-----
MIICdgIBADANBgkqhkiG9w0BAQEFAASCAmAwggJcAgEAAoGBANtHfoO+Kh74iI2O
EJDeh38Dwctc+8Xvs/oVxliYdIm63clKeZGjfM+9thWxG2D5k1tbU/aJMh/M968B
6AwD40CVnJ+nf7ax4tRvVlrVlwOzm3se27kS+VmB0R8MIE4pCUHCQEHl+faXxRqI
oaoVWg4OpXhSm3h6nV+je0CfbpvnAgMBAAECgYBlf1dJJbmbclDKrOpwFADFwvht
6FFF0mkNJg0ULyUqJ0vHg2h4CCOaiOaCbeMNZRhXHhPkNqbz30z6Pbip7xa9j+UZ
JmYXMJ9Rb9ALJzXpAn0mzYdhgimKPd16jjLOM0CVYkLovseBLd7qdDOpn0Mfv0/e
3OD+mgFWxJ8IZZfDaQJBAPDMBr9I/QmmmaeEir730upY9/ZQeEodTTeiqv0CaeHC
62plUt0nWpDtXKcXY4TPDOA+psYgYeTCgABfgW3a1QMCQQDpH64AKXIP8o5IyCRV
bvnlGVo27lpiXcdhkYzUnSiKsk9mLIOxGJ7eFuwo97lJTWHbGj/ISA2ON9UHj4XN
ci5NAkEA56QN1ZPcP51x8PGTG1SCJIiDuQL+RKXdc2jbvlrFCrYdC5P/W9oQyJxe
ZiscxFT92PbMLopWQd9NjY5SjyBViwJAPGHfQN17VNQftIxalOJkyclyS44bTSU7
MnNvxdZbHOmolS9sgN9+rsnDK61Wib0IXqcC5E59bFvbytSK9LbhdQJAU/Yl3sSz
4u38XinNiJR305v9XZ5wSS8GCiLiNyrHa9cHL2DI62BJAQlSQBjHwMi+8yg0zAfi
IiE2+Zv69Xx6RQ==
-----END PRIVATE KEY-----`;
const TEST_RSA_PUB = `-----BEGIN PUBLIC KEY-----
MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDbR36Dvioe+IiNjhCQ3od/A8HL
XPvF77P6FcZYmHSJut3JSnmRo3zPvbYVsRtg+ZNbW1P2iTIfzPevAegMA+NAlZyf
p3+2seLUb1Za1ZcDs5t7Htu5EvlZgdEfDCBOKQlBwkBB5fn2l8UaiKGqFVoODqV4
Upt4ep1fo3tAn26b5wIDAQAB
-----END PUBLIC KEY-----`;
const TEST_SM2_D = "58bfb3b7f279752e5e894739fc7b4aba6a8b0a60940c4ed9fbeeea3169b82b79";

const SM2_PUB = "597025a1457e74c5b4399c880bc16187af04671cbdf2b40c52d0accd3dd4a04228f5720e1ee30b2c78c4ff56f108b1eb57ef3b43053bc69ecfe873d38cab7797";
const keyBits: Field = { name: "effectiveBits", kind: "number", value: 0, label: "Effective key bits (0 = key length)" };

export const tools: Tool[] = [
  ...blockPair("rc2-$", "RC2", [RC2Encrypt, RC2Decrypt], 8, () => ({}), [
    // RFC 2268 vector (128-bit key); CyberChef's RC2 is CBC with PKCS#7 padding, so a padding block follows.
    [[{ input: "0000000000000000", inputFormat: "Hex", key: "88bca90e90875a7f0f79c384627bafb2" }, "2269552ab0f85ca63fe30043d97bdb9a"], [{ input: "0000000000000000", inputFormat: "Hex", key: "00000000000000000000000000000000" }, (o) => /^[0-9a-f]{32}$/.test(String(o))]],
    [[{ input: "2269552ab0f85ca63fe30043d97bdb9a", key: "88bca90e90875a7f0f79c384627bafb2", outputFormat: "Hex" }, "0000000000000000"]],
  ], [keyBits]),
  ...blockPair("rc6-$", "RC6", [RC6Encrypt, RC6Decrypt], 16, () => ({}), [
    [[{ input: "00000000000000000000000000000000", inputFormat: "Hex", key: "00000000000000000000000000000000", mode: "ECB", padding: false }, "8fc3a53656b1f778c129df4e9848a41e"], [{ input: "02132435465768798a9bacbdcedfe0f1", inputFormat: "Hex", key: "0123456789abcdef0112233445566778", mode: "ECB", padding: false }, "524e192f4715c6231f51f6367ea43f18"]],
    [[{ input: "c8241816f0d7e48920ad16a1674e5d48", key: "0123456789abcdef0112233445566778899aabbccddeeff01032547698badcfe", mode: "ECB", padding: false, outputFormat: "Hex" }, "02132435465768798a9bacbdcedfe0f1"], [{ input: "zz", key: "00", outputFormat: "Hex" }, ""]],
  ]),
  ...blockPair("sm4-$", "SM4", [SM4Encrypt, SM4Decrypt], 16, (i) => ({ Mode: noPad(i) }), [
    [[{ input: "0123456789abcdeffedcba9876543210", inputFormat: "Hex", key: "0123456789abcdeffedcba9876543210", mode: "ECB", padding: false }, "681edf34d206965e86b3e94f536e4246"], [{ input: "hello", key: "0123456789abcdeffedcba9876543210", iv: "000102030405060708090a0b0c0d0e0f" }, "1342ad943c12b3c9ceb95e227b901d0b"]],
    [[{ input: "681edf34d206965e86b3e94f536e4246", key: "0123456789abcdeffedcba9876543210", mode: "ECB", padding: false, outputFormat: "Hex" }, "0123456789abcdeffedcba9876543210"], [{ input: "1342ad943c12b3c9ceb95e227b901d0b", key: "0123456789abcdeffedcba9876543210", iv: "000102030405060708090a0b0c0d0e0f" }, "hello"]],
  ]),
  ...blockPair("tea$", "TEA", [TEAEncrypt, TEADecrypt], 8, () => ({}), [
    [[{ input: "0000000000000000", inputFormat: "Hex", key: "00000000000000000000000000000000", mode: "ECB", padding: false }, "41ea3a0a94baa940"], [{ input: "0123456789abcdef", inputFormat: "Hex", key: "00112233445566778899aabbccddeeff", mode: "ECB", padding: false }, "126c6b92c0653a3e"]],
    [[{ input: "41ea3a0a94baa940", key: "00000000000000000000000000000000", mode: "ECB", padding: false, outputFormat: "Hex" }, "0000000000000000"], [{ input: "x", key: "00" }, (o) => String(o).startsWith("Error: Invalid key length")]],
  ]),
  ...blockPair("xtea$", "XTEA", [XTEAEncrypt, XTEADecrypt], 8, (i) => ({ Rounds: Number(i.rounds) || 32 }), [
    [[{ input: "4142434445464748", inputFormat: "Hex", key: "000102030405060708090a0b0c0d0e0f", mode: "ECB", padding: false }, "497df3d072612cb5"], [{ input: "4142434445464748", inputFormat: "Hex", key: "00000000000000000000000000000000", mode: "ECB", padding: false }, "a0390589f8b8efa5"]],
    [[{ input: "497df3d072612cb5", key: "000102030405060708090a0b0c0d0e0f", mode: "ECB", padding: false, outputFormat: "UTF-8" }, "ABCDEFGH"], [{ input: "a0390589f8b8efa5", key: "00000000000000000000000000000000", mode: "ECB", padding: false, outputFormat: "Hex" }, "4142434445464748"]],
  ], [{ name: "rounds", kind: "number", value: 32, label: "Cycles" }]),
  ...(["encrypt", "decrypt"] as const).map((dir, d) => T({
    id: `xxtea${dir}`, name: `XXTEA ${d ? "Decrypt" : "Encrypt"}`, group: "crypto", summary: `${d ? "Decrypt" : "Encrypt"} data with XXTEA (Corrected Block TEA) over the whole message.`,
    in: [...binIn("input", d ? "Hex" : "UTF-8"), ...keyIn("key", "Hex"), { name: "padding", kind: "bool", value: true, label: "PKCS#7 padding to 8 bytes" }, outIn(d ? "UTF-8" : "Hex")],
    run: (i) => errOut(async () => emit((await chef((d ? XXTEADecrypt : XXTEAEncrypt) as never, read(i), { Key: tog(bytesOf(i.key, i.keyFormat)) })) as Uint8Array, i, `${dir}ed.bin`)),
    tests: d
      ? [[{ input: "321f5899b7ae6da41cea7f3a34bfd42afb02b6ee", key: "00000000000000000000000000000000", outputFormat: "Hex" }, "00000000000000000000000000000000"], [{ input: "cb3d621a5e7d666a6f48827f50cc646c", key: "0123456789abcdef0123456789abcdef" }, "Hello XXTEA!"]]
      : [[{ input: "00000000000000000000000000000000", inputFormat: "Hex", key: "00000000000000000000000000000000" }, "321f5899b7ae6da41cea7f3a34bfd42afb02b6ee"], [{ input: "Hello XXTEA!", key: "0123456789abcdef0123456789abcdef" }, "cb3d621a5e7d666a6f48827f50cc646c"]],
  })),
  ...blockPair("triple-des$", "Triple DES", [TripleDESEncrypt, TripleDESDecrypt], 8, () => ({}), [
    // The FIPS DES example key; ECB output is that example block followed by a PKCS#7 padding block.
    [[{ input: "0123456789abcdef", inputFormat: "Hex", key: "133457799bbcdff1133457799bbcdff1133457799bbcdff1", mode: "ECB" }, (o) => String(o).startsWith("85e813540f0ab405") && String(o).length === 32], [{ input: "Hello, 3DES!", key: "0123456789abcdeffedcba987654321089abcdef01234567", iv: "0001020304050607" }, "e222db51d64e68034d080130e4986c6d"]],
    [[{ input: "e222db51d64e68034d080130e4986c6d", key: "0123456789abcdeffedcba987654321089abcdef01234567", iv: "0001020304050607" }, "Hello, 3DES!"], [{ input: "21b1b2153cfda98c5f676cf9f09a2d52", key: "0123456789abcdeffedcba9876543210", iv: "0001020304050607", mode: "CTR" }, "stream mode text"]],
  ]),
  ...blockPair("twofish-$", "Twofish", [TwofishEncrypt, TwofishDecrypt], 16, () => ({}), [
    [[{ input: "00000000000000000000000000000000", inputFormat: "Hex", key: "00000000000000000000000000000000", mode: "ECB", padding: false }, "9f589f5cf6122c32b6bfec2f2ae8c35a"], [{ input: "00000000000000000000000000000000", inputFormat: "Hex", key: "0123456789abcdeffedcba98765432100011223344556677", mode: "ECB", padding: false }, "cfd1d2e5a9be9cdf501f13b892bd2248"]],
    [[{ input: "37527be0052334b89f0cfccae87cfa20", key: "0123456789abcdeffedcba987654321000112233445566778899aabbccddeeff", mode: "ECB", padding: false, outputFormat: "Hex" }, "00000000000000000000000000000000"], [{ input: "9f589f5cf6122c32b6bfec2f2ae8c35a", key: "00000000000000000000000000000000", mode: "ECB", padding: false, outputFormat: "Hex" }, "00000000000000000000000000000000"]],
  ]),
  T({
    id: "rc4", name: "RC4", summary: "Encrypt or decrypt with the RC4 stream cipher (the same operation both ways).", group: "crypto",
    in: [...binIn("input"), ...streamIn("UTF-8"), outIn("Hex")],
    run: (i) => rc4(RC4, i),
    tests: [[{ input: "Plaintext", key: "Key" }, "bbf316e8d940af0ad3"], [{ input: "1021bf0420", inputFormat: "Hex", key: "Wiki", outputFormat: "UTF-8" }, "pedia"]],
  }),
  T({
    id: "rc4-drop", name: "RC4 Drop", summary: "RC4 that throws away the first part of the keystream (RC4-drop[n]) to avoid its weak start.", group: "crypto",
    in: [...binIn("input"), ...streamIn("UTF-8"), { name: "drop", kind: "number", value: 768, label: "Bytes to drop" }, outIn("Hex")],
    run: (i) => rc4(RC4Drop, i, { "Number of dwords to drop": Math.ceil(Math.max(0, Number(i.drop) || 0) / 4) }),
    tests: [
      [{ input: "00000000000000000000000000000000", inputFormat: "Hex", key: "0102030405", keyFormat: "Hex" }, "eb62638d4f0ba1fe9fca20e05bf8ff2b"],
      [{ input: "00000000000000000000000000000000", inputFormat: "Hex", key: "0102030405", keyFormat: "Hex", drop: 0 }, "b2396305f03dc027ccc3524a0a1118a8"],
    ],
  }),
  T({
    id: "rabbit", name: "Rabbit", summary: "Encrypt or decrypt with the Rabbit stream cipher (RFC 4503), 128-bit key and optional 64-bit IV.", group: "crypto",
    in: [...binIn("input"), ...streamIn(), ...keyIn("iv", "Hex"), outIn("Hex")],
    run: (i) => stream(Rabbit, i, "rabbit.bin", { IV: tog(bytesOf(i.iv, i.ivFormat)), Endianness: "Little" }),
    tests: [
      // RFC 4503 A.1/A.2 vectors; the RFC prints each 16-byte block most-significant byte first, this is the byte stream.
      [{ input: "00000000000000000000000000000000", inputFormat: "Hex", key: "00000000000000000000000000000000" }, "02f74a1c26456bf5ecd6a536f05457b1"],
      [{ input: "0000000000000000", inputFormat: "Hex", key: "00000000000000000000000000000000", iv: "0000000000000000" }, "edb70567375dcd7c"],
    ],
  }),
  ...(["salsa20", "xsalsa20"] as const).map((id) => T({
    id, name: id === "salsa20" ? "Salsa20" : "XSalsa20", group: "crypto",
    summary: id === "salsa20" ? "Encrypt or decrypt with the Salsa20 stream cipher (8-byte nonce, 8/12/20 rounds)." : "Encrypt or decrypt with XSalsa20 (Salsa20 with a 24-byte nonce).",
    in: [...binIn("input"), ...streamIn(), ...keyIn("nonce", "Hex"), { name: "counter", kind: "number", value: 0 }, { name: "rounds", kind: "choice", options: ["20", "12", "8"], value: "20" }, outIn("Hex")],
    run: (i) => stream(id === "salsa20" ? Salsa20 : XSalsa20, i, `${id}.bin`, { Nonce: tog(bytesOf(i.nonce, i.nonceFormat)), Counter: Math.max(0, Math.floor(Number(i.counter) || 0)), Rounds: String(i.rounds) }),
    tests: id === "salsa20"
      ? [
          [{ input: "0".repeat(64), inputFormat: "Hex", key: "80" + "0".repeat(62), nonce: "0000000000000000" }, "e3be8fdd8beca2e3ea8ef9475b29a6e7003951e1097a5c38d23b7a5fad9f6844"],
          [{ input: "0".repeat(32), inputFormat: "Hex", key: "80" + "0".repeat(30), nonce: "0000000000000000" }, "4dfa5e481da23ea09a31022050859936"],
          [{ input: "00", inputFormat: "Hex", key: "000102030405060708090a0b0c0d0e0f", nonce: "00" }, (o) => String(o).startsWith("Error: Invalid nonce length")],
        ]
      : [
          [{ input: "0".repeat(64), inputFormat: "Hex", key: "1b27556473e985d462cd51197a9a46c76009549eac6474f206c4ee0844f68389", nonce: "69696ee955b62b73cd62bda875fc73d68219e0036b7a0b37" }, "eea6a7251c1e72916d11c2cb214d3c252539121d8e234e652d651fa4c8cff880"],
          [{ input: "00", inputFormat: "Hex", key: "00", nonce: "00" }, (o) => String(o).startsWith("Error: Invalid key length")],
        ],
  })),
  T({
    id: "rsaencrypt", name: "RSA Encrypt", summary: "Encrypt a short message with an RSA public key (PEM), using OAEP, PKCS#1 v1.5 or raw RSA.", group: "crypto",
    in: [{ name: "input", kind: "long" }, { name: "publicKey", kind: "long", label: "Public key (PEM)" }, { name: "scheme", kind: "choice", options: ["RSA-OAEP", "RSAES-PKCS1-V1_5", "RAW"], value: "RSA-OAEP" }, { name: "hash", kind: "choice", options: ["SHA-1", "SHA-256", "SHA-384", "SHA-512"], value: "SHA-1", label: "OAEP hash" }, { name: "outputFormat", kind: "choice", options: ["Hex", "Base64"], value: "Hex", label: "Output as" }],
    run: (i) => errOut(async () => { const c = unlatin1(await ch(RSAEncrypt, String(i.input ?? ""), { "RSA Public Key (PEM)": String(i.publicKey), "Encryption Scheme": i.scheme, "Message Digest Algorithm": i.hash })); return i.outputFormat === "Base64" ? b64(c) : hex(c); }),
    tests: [
      [{ input: "hello RSA", publicKey: TEST_RSA_PUB }, (o) => /^[0-9a-f]{256}$/.test(String(o))],
      [{ input: "A", publicKey: TEST_RSA_PUB, scheme: "RAW" }, "b1d41967293611e58f8788f92b9687468c85299dbe68d5209ceeefd27c6d41e914c88465dfba169e0d5ec7c358ccc1e29390cfdb0d5ec0c38dd697403c90ccce4d9ee160d55c09d4504b563ccc8cdca7e0ffc0ed07c053a214947b8a39aec827d439bdc7feaa699ac64fc181b5819793e5431b94b0ece5899402a0708d5164ca"],
      [{ input: "pkcs", publicKey: TEST_RSA_PUB, scheme: "RSAES-PKCS1-V1_5", hash: "SHA-256" }, (o) => /^[0-9a-f]{256}$/.test(String(o))],
    ],
  }),
  T({
    id: "rsadecrypt", name: "RSA Decrypt", summary: "Decrypt RSA ciphertext with a private key (PEM, PKCS#1 or PKCS#8).", group: "crypto",
    in: [{ name: "input", kind: "long", label: "Ciphertext" }, { name: "inputFormat", kind: "choice", options: ["Hex", "Base64"], value: "Hex" }, { name: "privateKey", kind: "long", label: "Private key (PEM)" }, { name: "scheme", kind: "choice", options: ["RSA-OAEP", "RSAES-PKCS1-V1_5", "RAW"], value: "RSA-OAEP" }, { name: "hash", kind: "choice", options: ["SHA-1", "SHA-256", "SHA-384", "SHA-512"], value: "SHA-1", label: "OAEP hash" }, { name: "outputFormat", kind: "choice", options: ["UTF-8", "Hex"], value: "UTF-8", label: "Output as" }],
    run: (i) => errOut(async () => { const m = unlatin1(await ch(RSADecrypt, latin1(bytesOf(i.input, i.inputFormat)), { "RSA Private Key (PEM)": String(i.privateKey), "Encryption Scheme": i.scheme, "Message Digest Algorithm": i.hash })); return i.outputFormat === "Hex" ? hex(m) : new TextDecoder().decode(m); }),
    tests: [
      [{ input: "5cad8bc9e2ae62c966e4611ddc2686c3d8d86891f4337ef581418bc4685831b599ab74727bcfef43cee53831d794fb22e628eadbad44d3a71363312707168ab3fb934af87d3f6eaefa2aa6339a1c6d7f0931fda9f2d5865bd1078dea609d9e286d34ca5920e768dcc13c82ecd1ca389b2f4275f2170aff1f2f085334ee57a23a", privateKey: TEST_RSA }, "openssl oaep"],
      [{ input: "0dc935a2314f20adc039b514b2608f23a1c067d5ae377212e917a62baf53e537e2362ce2078c66e00257beeac72d6b8f80c2316c254c93dfbb8701a409552d068bac205d22fa17344952935b6699394d0e5916d80c031f3f969fcf9413fcc527809360165ec346f94d7c5b6e9840a5b917acabe28d4a284b731b7bcc9bceef0c", privateKey: TEST_RSA, hash: "SHA-256" }, "sha256 label-free"],
      [{ input: "5927883da27d6eb4b5b546a1d4288d471816ebdc7b12d13634dbc6993f2ba256e94f6784d9c32f7ace986d19f6593a4afe1746c19a0ac4a1e6b3ee957e466e90c6e5f0a89d0625bc4f3193916ab6615d2c791e56e104db4dd77e4234d6f063d606528ef74a3ae9c31ddde9dbc2bd0539b918eb657a2f9f451d56963bf875b9f0", privateKey: TEST_RSA, scheme: "RSAES-PKCS1-V1_5" }, "old school"],
      [{ input: "5cad8bc9e2ae62c966e4611ddc2686c3d8d86891f4337ef581418bc4685831b599ab74727bcfef43cee53831d794fb22e628eadbad44d3a71363312707168ab3fb934af87d3f6eaefa2aa6339a1c6d7f0931fda9f2d5865bd1078dea609d9e286d34ca5920e768dcc13c82ecd1ca389b2f4275f2170aff1f2f085334ee57a23a", privateKey: TEST_RSA, hash: "SHA-256" }, (o) => String(o).startsWith("Error")],
    ],
  }),
  T({
    id: "sm2-encrypt", name: "SM2 Encrypt", summary: "Encrypt with the Chinese SM2 elliptic-curve public-key cipher (SM3 KDF and check).", group: "crypto",
    in: [{ name: "input", kind: "long" }, { name: "publicKey", label: "Public key (hex x‖y)" }, { name: "order", kind: "choice", options: ["C1C3C2", "C1C2C3"], value: "C1C3C2" }],
    run: (i) => errOut(async () => { const k = String(i.publicKey).replace(/^04(?=.{128}$)/, ""); return ch(SM2Encrypt, utf8(String(i.input ?? "")), { "Public Key X": k.slice(0, 64), "Public Key Y": k.slice(64), "Output Format": i.order }); }),
    tests: [
      [{ input: "encryption standard", publicKey: SM2_PUB }, (o) => /^[0-9a-f]+$/.test(String(o)) && String(o).length === 2 * (64 + 32 + 19)],
      [{ input: "x", publicKey: SM2_PUB, order: "C1C2C3" }, (o) => /^[0-9a-f]+$/.test(String(o)) && String(o).length === 2 * (64 + 32 + 1)],
    ],
  }),
  T({
    id: "sm2-decrypt", name: "SM2 Decrypt", summary: "Decrypt SM2 ciphertext (C1C3C2 or C1C2C3) with a private key.", group: "crypto",
    in: [{ name: "input", kind: "long", label: "Ciphertext (hex)" }, { name: "privateKey", kind: "secret", label: "Private key (hex)" }, { name: "order", kind: "choice", options: ["C1C3C2", "C1C2C3"], value: "C1C3C2" }],
    run: (i) => errOut(() => ch(SM2Decrypt, String(i.input).replace(/\s/g, ""), { "Private Key": String(i.privateKey).replace(/[^0-9a-f]/gi, ""), "Input Format": i.order })),
    tests: [
      [{ input: "c38a027f37e8d721eedb316472330a5edac412dd09518d488e076d14cd4a87098e5c4f71ebc0851dadf386f4e95882be8440e37adf3ee026608a8e811b150800a2b31c26ecdec4de78b0c96badf3b88a0864602b56cc7d81b6de86f46c35a6a126b24964b7a7dcee3cbd0fdd", privateKey: TEST_SM2_D }, "from openssl"],
      [{ input: "c38a027f37e8d721eedb316472330a5edac412dd09518d488e076d14cd4a87098e5c4f71ebc0851dadf386f4e95882be8440e37adf3ee026608a8e811b150800a2b31c26ecdec4de78b0c96badf3b88a0864602b56cc7d81b6de86f46c35a6a126b24964b7a7dcee3cbd0fdd", privateKey: TEST_SM2_D, order: "C1C2C3" }, (o) => String(o).startsWith("Error")],
    ],
  }),
  T({
    id: "xor", name: "XOR", summary: "XOR data with a repeating key (standard, input- or output-differential, optionally null-preserving).", group: "crypto",
    in: [...binIn("input"), ...keyIn("key", "Hex"), { name: "scheme", kind: "choice", options: ["Standard", "Input differential", "Output differential"], value: "Standard" }, { name: "nullPreserving", kind: "bool", label: "Null preserving" }, outIn("Hex")],
    run: (i) => sym(XOR, i, { Key: tog(bytesOf(i.key, i.keyFormat)), Scheme: i.scheme, "Null preserving": !!i.nullPreserving }),
    tests: [
      [{ input: "Hello", key: "20" }, "68454c4c4f"], [{ input: "abc", key: "0102" }, "606062"],
      [{ input: "00410042", inputFormat: "Hex", key: "41", nullPreserving: true }, "00410003"], [{ input: "010203", inputFormat: "Hex", key: "ff", scheme: "Input differential" }, "fe0301"], [{ input: "010203", inputFormat: "Hex", key: "ff", scheme: "Output differential" }, "fefcff"],
    ],
  }),
  T({
    id: "xorbrute-force", name: "XOR Brute Force", summary: "Try every 1- or 2-byte XOR key and show the results (optionally only printable ones or ones containing a crib).", group: "crypto",
    in: [...binIn("input", "Hex"), { name: "keyLength", kind: "choice", options: ["1", "2"], value: "1" }, { name: "sampleLength", kind: "number", value: 100 }, { name: "sampleOffset", kind: "number", value: 0 }, { name: "printableOnly", kind: "bool", value: false }, { name: "crib", label: "Known plaintext (crib)", value: "" }],
    run: async (i) => (await ch(XORBruteForce, read(i), { "Key length": Number(i.keyLength) || 1, "Sample length": Number(i.sampleLength) || 100, "Sample offset": Math.max(0, Number(i.sampleOffset) || 0), "Crib (known plaintext string)": String(i.crib ?? "") })).split("\n").filter((l) => !i.printableOnly || !/[^\x20-\x7e]/.test(l.replace(/^Key = [0-9a-f]+: /i, ""))).join("\n"),
    tests: [[{ input: "2a272e2e2d", crib: "hello" }, "Key = 42: hello\nKey = 62: HELLO"], [{ input: "0000", keyLength: "1", crib: "AA" }, "Key = 41: AA\nKey = 61: aa"], [{ input: "21", printableOnly: true }, (o) => String(o).split("\n").length === 94]],
  }),
  T({
    id: "sub", name: "SUB", summary: "Subtract a repeating key from each byte (mod 256).", group: "crypto",
    in: [...binIn("input"), ...keyIn("key", "Hex"), outIn("Hex")],
    run: (i) => sym(SUB, i, { Key: tog(bytesOf(i.key, i.keyFormat)) }),
    tests: [[{ input: "ABC", key: "01" }, "404142"], [{ input: "0001", inputFormat: "Hex", key: "0102" }, "ffff"]],
  }),
];
