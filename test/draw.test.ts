// @no-shell
import { describe, expect, it, vi } from "vitest";
import { bindSvg, cleanSvg, drawBlocked, hostOk, parseDraw, vegaSpec } from "@utopia/blocks/draw";
import { vegaSvg } from "@utopia/blocks/vega";

describe("cleanSvg", () => {
  const dirty = `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script><foreignObject><div/></foreignObject>
    <rect width="9" height="9" fill="url(#g)" onclick="x()"/><image href="https://evil.test/a.png"/><image xlink:href="https://ok.test/a.png"/><image href="data:image/png;base64,AAAA"/><use href="#g"/><a href="javascript:alert(1)"><circle r="2" style="fill:url(https://evil.test/x)"/></a></svg>`;
  it("drops scripts, handlers, foreign content and links outside the hosts", () => {
    const out = cleanSvg(dirty, ["ok.test"]);
    expect(out).not.toMatch(/script|foreignObject|onload|onclick|evil|javascript|DOCTYPE|ENTITY/i);
    expect(out).toContain('xlink:href="https://ok.test/a.png"');
    expect(out).toContain('href="data:image/png;base64,AAAA"');
    expect(out).toContain('href="#g"');
    expect(out).toContain("url(#g)");
  });
  it("finds them with no space before the name too", () => {
    expect(cleanSvg(`<image x="0"href="https://evil.test/a.png"/><rect width='1'onclick="x()"/><image/src="https://evil.test/b"/>`)).not.toMatch(/evil|onclick/);
    expect(cleanSvg(`<image x="0"href="https://a.test/1"href="https://evil.test/2"/><g onclick="a()"onload="b()"onbegin='c()'/>`)).not.toMatch(/test|on(click|load|begin)/); // one after the other, no space
  });
});

describe("bindSvg", () => {
  it("fills {{name}} and {{a.b}} from values, escaped", () => {
    expect(bindSvg("<text>{{n}} {{o.p}} {{gone}}</text>", { n: '<b>"', o: { p: 3 } })).toBe("<text>&#60;b&#62;&#34; 3 </text>");
  });
});

describe("vegaSpec", () => {
  it("puts the app's rows in as the spec's data", () => {
    const { spec } = vegaSpec({ mark: "bar", data: { values: [] } }, [{ a: 1 }]);
    expect(spec?.data).toEqual({ values: [{ a: 1 }] });
  });
  it("refuses data from a host the app didn't declare, and a missing spec", () => {
    expect(vegaSpec({ data: { url: "https://x.test/d.json" } }, undefined, ["y.test"]).problem).toMatch(/isn't in this app's hosts/);
    expect(vegaSpec({ data: { url: "https://x.test/d.json" } }, undefined, ["x.test"]).spec).toBeTruthy();
    expect(vegaSpec(undefined, []).problem).toBe("no spec");
  });
  it("an address worked out in the spec is asked of the app's hosts as well", async () => {
    const got = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("[]"));
    await vegaSvg({ mark: "point", params: [{ name: "u", value: "https://x.test/d.json" }], data: { url: { signal: "u" }, format: { type: "json" } }, encoding: {} }, 90, 90).catch(() => "");
    expect(got).not.toHaveBeenCalled();
    got.mockRestore();
  });
  it("draws offline to SVG, expressions through the interpreter", async () => {
    const { spec } = vegaSpec({ mark: "bar", transform: [{ filter: "datum.b > 1" }], encoding: { x: { field: "a", type: "nominal" }, y: { field: "b", type: "quantitative" } } }, [{ a: "A", b: 1 }, { a: "B", b: 7 }]);
    const svg = await vegaSvg(spec!, 200, 120);
    expect(svg).toMatch(/^<svg/);
    expect(svg).toContain("B");
    expect(svg).not.toContain(">A<"); // filtered out
  });
});

describe("parseDraw", () => {
  it("keeps known commands, drops unknown ones, and limits depth", () => {
    expect(parseDraw([{ t: "rect" }, { t: "evil" }, null, { t: "group", draw: [{ t: "circle" }, { t: "nope" }] }])).toEqual([{ t: "rect" }, { t: "group", draw: [{ t: "circle" }] }]);
    let deep: unknown[] = [{ t: "rect" }];
    for (let i = 0; i < 10; i++) deep = [{ t: "group", draw: deep }];
    expect(JSON.stringify(parseDraw(deep))).not.toContain("rect");
    expect(parseDraw("x")).toEqual([]);
  });
  it("finds images from hosts the app didn't declare", () => {
    const cmds = parseDraw([{ t: "image", url: "https://a.test/x.png" }, { t: "group", draw: [{ t: "image", url: "https://b.test/y.png" }, { t: "image", url: "media:z" }, { t: "image", url: "local.png" }] }]);
    expect(drawBlocked(cmds, ["a.test"])).toEqual(["https://b.test/y.png"]);
    const sly = ["//b.test/y.png", " https://b.test/y.png", "\\\\b.test/y.png", "ht\ntps://b.test/y.png"];
    expect(drawBlocked(parseDraw(sly.map((url) => ({ t: "image", url }))), ["a.test"])).toEqual(sly);
    expect(hostOk("http://a.test/x", ["a.test"])).toBe(false);
  });
});
