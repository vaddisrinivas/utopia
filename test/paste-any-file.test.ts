import { readFileSync } from "node:fs";
import { gzipSync, zipSync, strToU8 } from "fflate";
import { afterEach, describe, expect, it } from "vitest";
import { AppProblems, directLink, fromAny, probe } from "@utopia/device/sharing";
import { fileBehind, hostName } from "@utopia/device/appFile";
import { LIMITS } from "@utopia/runtime/package";

// PASTE1: every address that holds an app file is downloaded, unpacked, checked and read; fetch is mocked (no host is contacted).
const text = readFileSync("apps/habits.utopia.json", "utf8"), id = JSON.parse(text).utopia.id;
const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });
const serve = (routes: Record<string, () => Response>, seen: string[] = []) => { globalThis.fetch = (async (u: string) => { seen.push(String(u)); const r = routes[String(u)]; return r ? r() : new Response("", { status: 404 }); }) as never; return seen; };

describe("addresses of every host reach the file", () => {
  it.each([
    ["https://drive.google.com/file/d/AbC_1/view?usp=sharing", "https://drive.google.com/uc?export=download&id=AbC_1", "Google Drive"],
    ["https://www.dropbox.com/s/x/a.utopia.json?dl=0", "https://www.dropbox.com/s/x/a.utopia.json?dl=1", "Dropbox"],
    ["https://github.com/o/r/blob/main/a.utopia.json", "https://raw.githubusercontent.com/o/r/main/a.utopia.json", "GitHub"],
    ["https://gist.github.com/user/0123abcd", "https://gist.githubusercontent.com/user/0123abcd/raw", "GitHub Gist"],
    ["https://pastebin.com/AbCd1234", "https://pastebin.com/raw/AbCd1234", "Pastebin"],
    ["https://app.drime.cloud/drive/s/Hh1x", "https://app.drime.cloud/api/v1/file-entries/download/Hh1x", "Drime"],
    ["https://onedrive.live.com/redir?resid=A&authkey=B", "https://onedrive.live.com/download?resid=A&authkey=B", "OneDrive"],
  ])("%s", async (url, direct, host) => {
    expect(directLink(url)).toBe(direct);
    expect(hostName(url)).toBe(host);
    serve({ [direct]: () => new Response(text) });
    expect((await fromAny(url)).pkg.utopia.id).toBe(id);
  });
  it("a plain https file address downloads as is", async () => {
    serve({ "https://example.test/a.utopia.json": () => new Response(text) });
    expect((await fromAny("https://example.test/a.utopia.json")).pkg.utopia.id).toBe(id);
  });
});

describe("archives", () => {
  it("a zip with one app file gives it (macOS junk ignored)", async () => {
    const z = zipSync({ "app/habits.utopia.json": strToU8(text), "__MACOSX/._habits.utopia.json": strToU8("junk"), "readme.txt": strToU8("hi") });
    serve({ "https://example.test/a.zip": () => new Response(z) });
    expect((await fromAny("https://example.test/a.zip")).pkg.utopia.id).toBe(id);
  });
  it("a zip with no app file, or two, says so", async () => {
    serve({ "https://example.test/none.zip": () => new Response(zipSync({ "a.txt": strToU8("x") })), "https://example.test/two.zip": () => new Response(zipSync({ "a.utopia.json": strToU8(text), "b.utopia.json": strToU8(text) })) });
    await expect(fromAny("https://example.test/none.zip")).rejects.toThrow(/no app file/);
    await expect(fromAny("https://example.test/two.zip")).rejects.toThrow(/2 app files/);
  });
  it("a gzip of an app file gives it", async () => {
    serve({ "https://example.test/a.gz": () => new Response(gzipSync(strToU8(text))) });
    expect((await fromAny("https://example.test/a.gz")).pkg.utopia.id).toBe(id);
  });
  it("a gzip that inflates past the limit is refused", async () => {
    serve({ "https://example.test/big.gz": () => new Response(gzipSync(strToU8("a".repeat(LIMITS.fileKB * 1024 + 10)))) });
    await expect(fromAny("https://example.test/big.gz")).rejects.toThrow(/too big to open/);
  });
});

describe("web pages in the way", () => {
  it("Drive's large-file confirm page is followed once, with its hidden fields", async () => {
    const page = `<html><form id="download-form" action="https://drive.usercontent.google.com/download" method="get"><input type="hidden" name="id" value="F1"><input type="hidden" name="confirm" value="t"><input type="hidden" name="uuid" value="u-1"></form></html>`;
    const seen = serve({ "https://drive.google.com/uc?export=download&id=F1": () => new Response(page), "https://drive.usercontent.google.com/download?id=F1&confirm=t&uuid=u-1": () => new Response(text) });
    expect((await fromAny("https://drive.google.com/file/d/F1/view")).pkg.utopia.id).toBe(id);
    expect(seen).toHaveLength(2);
  });
  it("a share page that links the app file is followed once", async () => {
    serve({ "https://share.test/p": () => new Response(`<html><a href="/files/h.utopia.json?x=1&amp;y=2">get</a></html>`), "https://share.test/files/h.utopia.json?x=1&y=2": () => new Response(text) });
    expect((await fromAny("https://share.test/p")).pkg.utopia.id).toBe(id);
  });
  it("a pCloud-style pointer answer is followed", async () => {
    serve({ "https://api.pcloud.com/getpublinkdownload?code=ZZ": () => new Response(JSON.stringify({ hosts: ["c1.pcloud.com"], path: "/f/h.utopia.json" })), "https://c1.pcloud.com/f/h.utopia.json": () => new Response(text) });
    expect((await fromAny("https://u.pcloud.link/publink/show?code=ZZ")).pkg.utopia.id).toBe(id);
  });
  it("a page with no file link says it is a page; a second page is not chased", async () => {
    serve({ "https://share.test/p": () => new Response("<html>hello</html>"), "https://share.test/q": () => new Response(`<html><a href="https://share.test/p?download=1">d</a></html>`), "https://share.test/p?download=1": () => new Response("<html>again</html>") });
    await expect(fromAny("https://share.test/p")).rejects.toThrow(/web page/);
    await expect(fromAny("https://share.test/q")).rejects.toThrow(/web page/);
  });
  it("fileBehind ignores http and plain assets", () => {
    expect(fileBehind(`<a href="http://x.test/download">d</a><link href="/a.css">`, "https://x.test/")).toBeNull();
  });
});

describe("scan", () => {
  it("oversized and binary answers are refused", async () => {
    serve({ "https://example.test/big": () => new Response("x".repeat(LIMITS.fileKB * 1024 + 1)), "https://example.test/bin": () => new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2])) });
    await expect(fromAny("https://example.test/big")).rejects.toThrow(/too big to open/);
    await expect(fromAny("https://example.test/bin")).rejects.toThrow(/binary file/);
  });
  it("a blocked or failing address says what to do", async () => {
    globalThis.fetch = (async () => { throw new TypeError("cors"); }) as never;
    await expect(fromAny("https://example.test/a")).rejects.toThrow(/Open file/);
  });
  it("bad JSON that autofix can repair installs and says what it fixed", async () => {
    const j = JSON.parse(text); j.utopia.permissions = { grants: [] }; // the share action needs "share": an error, repaired by autofix
    const s = await fromAny(JSON.stringify(j));
    expect(s.pkg.utopia.id).toBe(id);
    expect(s.fixed?.join()).toMatch(/added permissions share/);
    expect(probe(JSON.stringify(j))).toMatchObject({ ok: true });
  });
  it("bad JSON that cannot be repaired lists the problems", async () => {
    const j = JSON.parse(text); delete j.utopia.id;
    const e = await fromAny(JSON.stringify(j)).catch((x) => x);
    expect(e).toBeInstanceOf(AppProblems);
    expect(e.problems.length).toBeGreaterThan(0);
    expect(probe(JSON.stringify(j))).toMatchObject({ ok: false });
    await expect(fromAny("{ nope")).rejects.toThrow();
  });
});

describe("the paste box's live check", () => {
  it("is quiet when empty, names the host for an address, and approves valid text", () => {
    expect(probe("  ")).toBeNull();
    expect(probe("https://drive.google.com/file/d/x/view")).toEqual({ ok: true, msg: "Will download from Google Drive, check it, then install." });
    expect(probe(text)).toMatchObject({ ok: true });
    expect(probe("{ not json")).toMatchObject({ ok: false });
  });
});
