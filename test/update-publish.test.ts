// scripts/update.mts (ADR 0174): signed files a phone can check, three versions kept, and no publish with a wrong key, date or clock.
import { execFile, execFileSync } from "node:child_process";
import { createHash, verify, X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "publish-")), at = (...p: string[]) => join(dir, ...p);
const ssl = (...a: string[]) => execFileSync("openssl", a, { cwd: dir, stdio: "pipe" });
const exported = (n: number) => {
  const from = at(`export${n}`), fileMetadata: Record<string, object> = {};
  mkdirSync(from);
  for (const p of ["ios", "android"]) {
    writeFileSync(join(from, `${p}.js`), `// ${p} ${n}`);
    fileMetadata[p] = { bundle: `${p}.js`, assets: [] };
  }
  writeFileSync(join(from, "metadata.json"), JSON.stringify({ fileMetadata }));
  writeFileSync(join(from, "expoClient.json"), "{}");
  return from;
};
const publish = (url: string, ...a: string[]) => {
  writeFileSync(at("u.json"), JSON.stringify({ url, certificate: "root.pem" }));
  return promisify(execFile)("npx", ["--no-install", "tsx", "scripts/update.mts", "--installer-date", "2026-01-01", ...a], { env: { ...process.env, UTOPIA_UPDATES: at("u.json") } });
};

beforeAll(() => {
  ssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=test root", "-days", "2", "-keyout", "root.key", "-out", "root.pem");
  ssl("req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=test year", "-keyout", "year.key", "-out", "year.csr");
  ssl("x509", "-req", "-in", "year.csr", "-CA", "root.pem", "-CAkey", "root.key", "-set_serial", "1", "-days", "1", "-out", "year.pem");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("publishing an update", () => {
  it("writes manifests that verify and files named by their hash, and keeps three versions", async () => {
    const out = at("site"), keys = new Set<string>();
    for (const n of [1, 2, 3, 4]) {
      expect((await publish("http://127.0.0.1:1/updates", "--key", at("year.key"), "--dry", out, "--from", exported(n))).stdout).toMatch(/^WARN the yearly certificate ends in [01] days/m); // the test's own lasts a day
      keys.add(/"launchAsset":\{[^}]*"key":"([^"]+)"/.exec(readFileSync(join(out, "ios-1"), "utf8"))![1]!);
    }
    expect(keys.size).toBe(4); // a phone never downloads a key it already holds: one shared key left it on its first update's code
    const [, manifest, chain] = readFileSync(join(out, "ios-1"), "utf8").split("--utopia-update");
    const body = manifest!.slice(manifest!.indexOf("\r\n\r\n") + 4, -2), sig = /sig="([^"]+)"/.exec(manifest!)![1]!;
    const leaf = new X509Certificate(chain!.slice(chain!.indexOf("-----BEGIN")));
    expect(verify("RSA-SHA256", Buffer.from(body), leaf.publicKey, Buffer.from(sig, "base64"))).toBe(true);
    const m = JSON.parse(body), name = `${createHash("sha256").update("// ios 4").digest("base64url")}.js`;
    expect(m.metadata).toEqual({});
    expect(m.launchAsset.url).toBe(`http://127.0.0.1:1/updates/files/${name}`);
    expect(readdirSync(join(out, "files"))).toHaveLength(6); // three versions of two phones
  }, 120_000);

  // the CDN in front of the site adds scripts to every *.html it serves, which breaks the signed hash
  it("serves an HTML asset under a name the CDN leaves alone, still typed .html in the manifest", async () => {
    const from = exported(6), out = at("html"), page = "<html><body>page</body></html>";
    writeFileSync(join(from, "page"), page);
    const meta = JSON.parse(readFileSync(join(from, "metadata.json"), "utf8"));
    for (const p of ["ios", "android"]) meta.fileMetadata[p].assets = [{ path: "page", ext: "html" }];
    writeFileSync(join(from, "metadata.json"), JSON.stringify(meta));
    await publish("http://127.0.0.1:1/updates", "--key", at("year.key"), "--dry", out, "--from", from);
    const hash = createHash("sha256").update(page).digest("base64url");
    const [asset] = JSON.parse(/\{"id".*\}/.exec(readFileSync(join(out, "android-1"), "utf8"))![0]).assets;
    expect(asset).toEqual({ hash, key: "page", contentType: "application/octet-stream", fileExtension: ".html", url: `http://127.0.0.1:1/updates/files/${hash}.bin` });
    expect(readFileSync(join(out, "files", `${hash}.bin`), "utf8")).toBe(page);
    expect(readdirSync(join(out, "files")).filter((f) => f.endsWith(".html"))).toEqual([]);
  }, 120_000);

  it("refuses another key, an installer that is newer, and a clock the server disagrees with", async () => {
    const from = exported(5), url = "http://127.0.0.1:1/updates";
    await expect(publish(url, "--key", at("root.key"), "--cert", at("year.pem"), "--dry", at("no"), "--from", from)).rejects.toThrow("does not belong");
    await expect(publish(url, "--key", at("year.key"), "--dry", at("no"), "--from", from, "--installer-date", "2999-01-01")).rejects.toThrow("installer");
    const server = createServer((_, res) => res.writeHead(200, { date: new Date(Date.now() - 3600_000).toUTCString() }).end());
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const port = (server.address() as { port: number }).port;
    await expect(publish(`http://127.0.0.1:${port}/updates`, "--key", at("year.key"), "--out", at("no"), "--from", from)).rejects.toThrow("clock");
    server.close();
    expect(existsSync(at("no"))).toBe(false);
  }, 120_000);
});
