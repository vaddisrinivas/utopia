// Faults found in review in the file readers, code finder, Google sign-in, offline tool list and published feeds.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import { md5 } from "@noble/hashes/legacy.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { readFile, writeFile } from "@utopia/runtime/formats/formats";
import { lazyLib } from "@utopia/util/lazyLib";

it("anki: a card or a quoted line that starts with # is kept; only the header directives go", () => {
  const rows = readFile("anki", '#separator:tab\n#html:false\n#include <stdio.h>\tC header\n"Title:\n# Heading"\tmarkdown\n#: hash\tthe sign\n');
  expect(rows.map((r) => r.front)).toEqual(["#include <stdio.h>", "Title:\n# Heading", "#: hash"]);
});

it("fit: a 5 km session is 5 km, its altitude still metres", async () => {
  const { FitEncoder } = (await import("fit-file-parser")) as never as { FitEncoder: any };
  const e = new FitEncoder(), f = (number: number, size: number, baseType: number, value: number) => ({ number, size, baseType, value });
  const at = FitEncoder.toFitTimestamp(new Date("2026-12-01T08:00:00Z"));
  e.writeMessage(20, [f(253, 4, 134, at), f(0, 4, 133, 614000000), f(1, 4, 133, -1400000), f(2, 2, 132, (100 + 500) * 5)]);
  e.writeMessage(18, [f(253, 4, 134, at), f(9, 4, 134, 5000 * 100)]);
  const [r] = readFile("fit", Buffer.from(e.close()).toString("base64"));
  expect(r.distance).toBe(5);
  expect((r.track as { coordinates: number[][] }).coordinates[0][2]).toBeCloseTo(100, 0);
});

it("vCard: every category is a label", () => {
  expect(readFile("vcard", "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:A\r\nCATEGORIES:x,y,z\r\nEND:VCARD\r\n")[0].labels).toEqual(["x", "y", "z"]);
});

it("vCard 2.1: bare parameters and quoted-printable read", () => {
  const v = "BEGIN:VCARD\r\nVERSION:2.1\r\nN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:M=C3=BCller;J=C3=BCrgen;;;\r\nTEL;CELL:+1 555 0100\r\nNOTE;ENCODING=QUOTED-PRINTABLE:a; b=0D=0A=\r\nsecond=3Dline\r\nPHOTO;ENCODING=BASE64;JPEG:\r\n AAAA\r\n BBBB\r\n\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:2.1\r\nFN:Bob\r\nADR;HOME;QUOTED-PRINTABLE:;;1 Main St;Town\r\nEND:VCARD\r\n";
  const [a, b] = readFile("vcard", v);
  expect(a).toMatchObject({ title: "Jürgen Müller", phone: "+1 555 0100", notes: "a; b\nsecond=line" });
  expect(b).toMatchObject({ title: "Bob", address: "1 Main St, Town" });
});

it("markdown: a # line inside a code block is not the title or a label", () => {
  const body = "Intro\n\n```sh\n# install\necho #hash\n```";
  expect(readFile("markdown", body)[0]).toEqual({ text: body });
  expect(readFile("markdown", "# Real\n\nbody")[0]).toEqual({ title: "Real", text: "body" });
});

async function deck(model: object, values: string[]) {
  const { DatabaseSync } = await import("node:sqlite"), { tmpdir } = await import("node:os"), { rmSync } = await import("node:fs");
  const file = `${tmpdir()}/r3-${process.pid}.anki2`, db = new DatabaseSync(file);
  db.exec("CREATE TABLE col(id integer primary key, crt, mod, scm, ver, dty, usn, ls, conf, models, decks, dconf, tags); CREATE TABLE notes(id integer primary key, guid, mid, mod, usn, tags, flds, sfld, csum, flags, data); CREATE TABLE cards(id integer primary key, nid, did, ord, mod, usn, type, queue, due, ivl, factor, reps, lapses, left, odue, odid, flags, data)");
  db.prepare("INSERT INTO col(id, crt, models, decks) VALUES (1, 0, ?, '{}')").run(JSON.stringify({ 1: model }));
  db.prepare("INSERT INTO notes(id, guid, mid, tags, flds) VALUES (1, 'g', 1, '', ?)").run(values.join("\x1f"));
  db.exec("INSERT INTO cards(id, nid, did, ord, type) VALUES (1, 1, 1, 0, 0)");
  db.close();
  const zip = zipSync({ "collection.anki2": new Uint8Array(readFileSync(file)), media: strToU8("{}") });
  rmSync(file);
  return readFile("apkg", Buffer.from(zip).toString("base64"))[0];
}
const flds = (...names: string[]) => names.map((name) => ({ name }));
it("apkg: every field the back shows is in the answer", async () => {
  const model = { name: "Basic", type: 0, flds: flds("Front", "Back", "Extra", "Source"), tmpls: [{ qfmt: "{{Front}}", afmt: "{{FrontSide}}<hr>{{Back}}{{#Extra}}{{Extra}}{{/Extra}}{{Source}}" }] };
  expect(await deck(model, ["q", "the answer", "more", ""])).toMatchObject({ question: "q", answer: "the answer\nmore" });
});
it("apkg: every field the front shows is in the question, and a box to type the answer in doesn't give it away", async () => {
  const model = { name: "Verbs", type: 0, flds: flds("Verb", "Tense", "Form"), tmpls: [{ qfmt: "{{Verb}} ({{Tense}}) {{type:Form}}", afmt: "{{FrontSide}}<hr>{{Verb}} {{Form}}" }] };
  expect(await deck(model, ["ir", "past", "fui"])).toMatchObject({ question: "ir\npast", answer: "fui" });
});
it("apkg: a cloze answer keeps every field its back shows", async () => {
  const model = { name: "Cloze", type: 1, flds: flds("Text", "Extra", "Source"), tmpls: [{ qfmt: "{{cloze:Text}}", afmt: "{{cloze:Text}}<br>{{Extra}}<br>{{Source}}" }] };
  expect(await deck(model, ["{{c1::Rome}} fell", "in 476", "Gibbon"])).toMatchObject({ question: "[...] fell", answer: "Rome fell\nin 476\nGibbon" });
});

it("enex, anki and gpx: HTML and numeric entities are decoded", () => {
  const [n] = readFile("enex", '<en-export><note><title>Caf&#233;</title><content><![CDATA[<?xml version="1.0"?><en-note><div>a&nbsp;&eacute;&#233;&Uuml;&mdash; &amp; &lt;b&gt;</div></en-note>]]></content></note></en-export>');
  expect([n.title, n.text]).toEqual(["Café", "a éé\u00dc— & <b>"]);
  expect(readFile("anki", "#html:true\nCaf&eacute; &#x41;&mdash;\tb\n")[0].front).toBe("Café A—");
  expect(readFile("gpx", '<gpx><wpt lat="1" lon="2"><name>Caf&#233;</name></wpt><wpt lat="1" lon="2"><name>007</name></wpt></gpx>').map((r) => r.title)).toEqual(["Café", "007"]);
});

it("enex: a picture with a recognition id and a PDF without one are each linked", () => {
  const b = (s: string) => Buffer.from(s).toString("base64"), h = (s: string) => bytesToHex(md5(new TextEncoder().encode(s)));
  const res = (data: string, name: string, extra = "") => `<resource><data encoding="base64">${b(data)}</data><mime>x/y</mime>${extra}<resource-attributes><file-name>${name}</file-name></resource-attributes></resource>`;
  const [n] = readFile("enex", `<note><title>t</title><content><![CDATA[<en-note><en-media hash="${h("pdf")}" type="application/pdf"/><en-media hash="${h("pic")}" type="image/png"/></en-note>]]></content>${res("pic", "p.png", `<recognition><![CDATA[<recoIndex objID="${h("pic")}"/>]]></recognition>`)}${res("pdf", "d.pdf")}</note>`);
  expect(n.text).toBe("[d.pdf](d.pdf)![p.png](p.png)");
});

it("tcx: a course's track beside its laps is its route", () => {
  const [c] = readFile("tcx", "<TrainingCenterDatabase><Courses><Course><Name>Loop</Name><Lap><TotalTimeSeconds>60</TotalTimeSeconds></Lap><Track><Trackpoint><Time>2026-12-01T08:00:00Z</Time><Position><LatitudeDegrees>1</LatitudeDegrees><LongitudeDegrees>2</LongitudeDegrees></Position></Trackpoint></Track></Course></Courses></TrainingCenterDatabase>");
  expect(c).toMatchObject({ kind: "course", track: { coordinates: [[2, 1]] }, times: ["2026-12-01T08:00:00Z"] });
});

it("things: a link with a percent sign imports", () => {
  const link = `things:///json?data=${encodeURIComponent(JSON.stringify([{ type: "to-do", attributes: { title: "50% off %41" } }]))}`;
  expect(readFile("things", link)[0].title).toBe("50% off %41");
});

it("ticktick: an archived task that was finished is done", () => {
  const rows = readFile("ticktick", '"Title","List Name","Status","Completed Time"\n"a","L","2","2026-01-01T00:00:00+0000"\n"b","L","2",""\n');
  expect(rows.map((r) => r.done)).toEqual([true, false]);
});

it("one box: hyphenated words still find apps and data; a code is still a code", async () => {
  const { boxHits } = await import("@utopia/runtime/onebox");
  const app = { name: "Food", description: "", utopia: { id: "food" } } as never, o = { apps: [], store: [], ask: true, create: false };
  const kinds = (q: string, data: { app: never; key: string; text: string }[] = []) => boxHits(q, { ...o, data }).map((h) => h.kind);
  expect(kinds("pasta-sauce", [{ app, key: "k", text: "pasta-sauce" }])).toEqual(["data", "code", "ask"]);
  expect(kinds("abcde-fghjk")).toEqual(["code", "ask"]);
  expect(kinds("ABCDE-FGHJK", [{ app, key: "k", text: "x" }])).toEqual(["code"]);
  expect(kinds("https://x.example/open#abcde-fghjk")).toEqual(["code"]);
});

it("findcode: a real code wins over a hyphenated word before it", async () => {
  const { findCode } = await import("@utopia/runtime/session/findcode");
  const sync = 'utopia-sync:{"code":"x"}';
  expect(findCode(`a super-handy trick: ${sync}`)?.code).toBe(sync);
  expect(findCode("super-handy, join with ABCDE-FGHJK")?.code).toBe("ABCDE-FGHJK");
  expect(findCode("super-handy: https://x.example/open#abcde-fghjk")).toMatchObject({ code: "abcde-fghjk", link: true });
  expect(findCode("join abcde-fghjk today")?.code).toBe("abcde-fghjk");
  expect(findCode("join abcde-fghjk, order 23456-78923")?.code).toBe("abcde-fghjk"); // a number is no surer than small letters
});

it("google on a phone: a refused refresh token is dropped and a tap signs in again", async () => {
  const kept = new Map([["googleRefresh", JSON.stringify({ refresh: "old", scopes: ["s"] })]]);
  vi.doMock("@utopia/net/secrets", () => ({ secret: (k: string) => kept.get(k) ?? "", setSecret: (k: string, v: string) => void kept.set(k, v) }));
  vi.doMock("expo-constants", () => ({ default: { expoConfig: { ios: { bundleIdentifier: "a.b" } } } }));
  vi.doMock("expo-auth-session", () => ({
    AuthRequest: class { codeVerifier = "v"; promptAsync = async () => ({ type: "success", params: { code: "c" } }); },
    refreshAsync: async () => { throw Object.assign(new Error("Token has been revoked"), { code: "invalid_grant" }); },
    exchangeCodeAsync: async () => ({ accessToken: "new", refreshToken: "r2", scope: "s" }),
  }));
  const { nativeToken } = await import("@utopia/runtime/session/googleNative");
  await expect(nativeToken({ client_id: "c" }, false, ["s"], "Google")).rejects.toThrow("Sign in to Google again");
  kept.set("googleRefresh", JSON.stringify({ refresh: "old", scopes: ["s"] }));
  expect((await nativeToken({ client_id: "c" }, true, ["s"], "Google")).token).toBe("new");
  expect(JSON.parse(kept.get("googleRefresh")!).refresh).toBe("r2");
});

it("google on a phone: offline, the kept sign-in stays and no sign-in page opens", async () => {
  vi.resetModules();
  const kept = new Map([["googleRefresh", JSON.stringify({ refresh: "old", scopes: ["s"] })]]), page = vi.fn(async () => ({ type: "cancel" }));
  vi.doMock("@utopia/net/secrets", () => ({ secret: (k: string) => kept.get(k) ?? "", setSecret: (k: string, v: string) => void kept.set(k, v) }));
  vi.doMock("expo-constants", () => ({ default: { expoConfig: {} } }));
  vi.doMock("expo-auth-session", () => ({ AuthRequest: class { promptAsync = page; }, refreshAsync: async () => { throw new TypeError("Network request failed"); }, exchangeCodeAsync: async () => ({}) }));
  const { nativeToken } = await import("@utopia/runtime/session/googleNative");
  for (const ask of [false, true]) await expect(nativeToken({ client_id: "c" }, ask, ["s"], "Google")).rejects.toThrow("Network request failed");
  expect(page).not.toHaveBeenCalled();
  expect(JSON.parse(kept.get("googleRefresh")!).refresh).toBe("old");
});

it("web: the tool list is asked of the network first, and kept for offline", async () => {
  const url = "https://a.test/toolpack/index.json", old = new Map([[url, "old"]]), now = new Map<string, string>();
  let online = true, on!: (e: unknown) => void;
  const caches = { open: async () => ({ put: async (_: unknown, r: Response) => void now.set(url, await r.text()) }), match: async () => new Response(old.get(url)) };
  runInNewContext(readFileSync("public/sw.js", "utf8"), { self: { location: new URL("https://a.test/sw.js"), addEventListener: (t: string, h: (e: unknown) => void) => void (t === "fetch" && (on = h)) }, caches, URL, Response, fetch: async () => { if (!online) throw new TypeError("offline"); return new Response("new"); } });
  const get = async () => { let out!: Promise<Response>; on({ request: { url, method: "GET", mode: "cors" }, respondWith: (p: Promise<Response>) => (out = p), waitUntil: () => undefined }); return (await out).text(); };
  expect(await get()).toBe("new");
  online = false;
  expect(await get()).toBe("old");
});

it("published calendar: a time with no zone stays that wall time", async () => {
  const { toIcs } = await import("@utopia/sync/feed");
  const out = toIcs({ title: "t", type: "event", updated: 0, fields: { title: "text", start: "date", end: "date" }, items: [{ id: "1", title: "x", start: "2026-12-25T14:00", end: "2026-12-25T15:00:00Z" }], formats: {} }, "u");
  expect(out).toContain("DTSTART:20261225T140000\r\n");
  expect(out).toContain("DTEND:20261225T150000Z\r\n");
});

it("published feed: a control character does not break the XML", async () => {
  const { toRss } = await import("@utopia/sync/feed");
  expect(toRss({ title: "a\fb\u0001", updated: 0, fields: { title: "text" }, items: [{ id: "1", title: "x\u000by\n" }], formats: {} }, "u")).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
});

it("ofx: a payee's entities are decoded, once", async () => {
  const { parseOfx } = await import("@utopia/blocks/bank");
  expect(parseOfx("<STMTTRN><DTPOSTED>20261201<TRNAMT>-1.00<NAME>Ben &amp; Jerry&apos;s &#233; &quot;x&quot; &amp;lt;<FITID>1</STMTTRN>")[0].name).toBe("Ben & Jerry's é \"x\" &lt;");
});

it("recipe: a web page's entities are decoded", () => {
  const [r] = readFile("recipe", '<script type="application/ld+json">{"@type":"Recipe","name":"Mum&#8217;s pie","recipeIngredient":["salt &amp; pepper"]}</script>');
  expect([r.title, r.ingredients]).toEqual(["Mum’s pie", ["salt & pepper"]]);
});

it("vCard: labels are written, so an exported file reads back with them", () => {
  const rows = [{ title: "A", labels: ["x", "y"] }];
  expect(readFile("vcard", writeFile("vcard", rows))).toEqual(rows);
});
