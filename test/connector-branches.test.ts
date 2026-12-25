// Every answer connectorProblems() gives today, so it can be turned into a table without changing one.
import { describe, expect, it } from "vitest";
import { connectorProblems } from "@utopia/runtime/connector";

type O = Record<string, unknown>;
const good = (over: O = {}): O => ({ id: "c", name: "C", base: "https://a.org", auth: { type: "none" }, ops: { get: { path: "/x" } }, ...over });
const said = (...m: string[]) => m.map((x) => `connector c${x}`);
const oauth = (over: O = {}) => ({ authorize: "https://a.org/a", token: "https://a.org/t", clientId: "ask", ...over });

describe("connectorProblems", () => {
  it("takes only an object, and says where", () => {
    expect([connectorProblems(3), connectorProblems(null, "connectors[2]")]).toEqual([["connector must be an object"], ["connectors[2] must be an object"]]);
  });

  it("a connector with everything missing", () => {
    expect(connectorProblems({})).toEqual(["connector: id must be lowercase letters, digits and -", "connector: needs a name", 'connector: base must be an https:// URL or "ask"',
      "connector: auth.type must be one of none, bearer, header, basic, query, google, oauth", "connector: needs ops"]);
    expect(connectorProblems(good({ id: "Bad", name: "", base: 4, auth: { type: "magic" }, ops: {} }))).toEqual(["connector: id must be lowercase letters, digits and -", "connector Bad: needs a name",
      'connector Bad: base must be an https:// URL or "ask"', "connector Bad: auth.type must be one of none, bearer, header, basic, query, google, oauth", "connector Bad: needs ops"]);
  });

  const scope = "https://www.googleapis.com/auth/drive";
  const ok: [string, O][] = [
    ["a plain one", good()],
    ["base ask", good({ base: "ask" })],
    ["this machine", good({ base: "http://localhost:5678" })],
    ["http transport", good({ transport: "http" })],
    ["header auth", good({ auth: { type: "header", name: "X-Key" } })],
    ["query auth", good({ auth: { type: "query", name: "key" } })],
    ["google", good({ auth: { type: "google", scopes: [scope] } })],
    ["oauth", good({ auth: { type: "oauth", oauth: oauth({ scopes: ["a"] }) } })],
    ["bearer that can also sign in", good({ auth: { type: "bearer", oauth: oauth() } })],
    ["headers", good({ headers: { a: "b" } })],
    ["hmac", good({ sign: { type: "hmac", header: "h" } })],
    ["hmac with alg", good({ sign: { type: "hmac", header: "h", alg: "sha512" } })],
    ["sigv4", good({ sign: { type: "sigv4", region: "r", service: "s" } })],
    ["retry", good({ retry: { max: 0, base: 10_000 } })],
    ["retry empty", good({ retry: {} })],
    ["mcp", good({ transport: "mcp", ops: { a: { tool: "t", watch: { id: "id", since: "s" } }, b: {} } })],
    ["every op setting", good({ ops: { a_1: { path: "/x", method: "PROPFIND", watch: { id: "id" }, type: "text/calendar", form: {}, as: "bytes", stream: "sse", page: { type: "link" } } } })],
    ["ws and pages", good({ ops: { a: { path: "/x", stream: "ws", page: { type: "cursor", next: "n", param: "p", max: 3 } }, b: { path: "/y", page: { type: "page" } } } })],
  ];
  it.each(ok)("accepts %s", (_, c) => expect(connectorProblems(c)).toEqual([]));

  const bad: [string, O, string][] = [
    ["a base with a query", { base: "https://a.org/?k=1" }, ': base must be an https:// URL or "ask"'],
    ["transport", { transport: "ftp" }, ': transport must be "http" or "mcp"'],
    ["auth not an object", { auth: "bearer" }, ": auth.type must be one of none, bearer, header, basic, query, google, oauth"],
    ["header without a name", { auth: { type: "header" } }, ": auth header needs a name"],
    ["query with an empty name", { auth: { type: "query", name: "" } }, ": auth query needs a name"],
    ["google with no scopes", { auth: { type: "google" } }, ": auth google needs scopes"],
    ["google with empty scopes", { auth: { type: "google", scopes: [] } }, ": auth google needs scopes"],
    ["google with another scope", { auth: { type: "google", scopes: [scope, "x"] } }, ": auth google needs scopes"],
    ["google with a number", { auth: { type: "google", scopes: [1] } }, ": auth google needs scopes"],
    ["oauth with nothing", { auth: { type: "oauth" } }, ": auth.oauth needs https authorize and token URLs"],
    ["oauth without authorize", { auth: { type: "oauth", oauth: oauth({ authorize: 1 }) } }, ": auth.oauth needs https authorize and token URLs"],
    ["oauth over http", { auth: { type: "oauth", oauth: oauth({ authorize: "http://a.org" }) } }, ": auth.oauth needs https authorize and token URLs"],
    ["oauth without token", { auth: { type: "oauth", oauth: oauth({ token: undefined }) } }, ": auth.oauth needs https authorize and token URLs"],
    ["oauth with a bad token URL", { auth: { type: "none", oauth: oauth({ token: "nope" }) } }, ": auth.oauth needs https authorize and token URLs"],
    ["oauth without client", { auth: { type: "oauth", oauth: oauth({ clientId: undefined }) } }, ': auth.oauth needs a clientId (or "ask")'],
    ["oauth with an empty client", { auth: { type: "oauth", oauth: oauth({ clientId: "" }) } }, ': auth.oauth needs a clientId (or "ask")'],
    ["oauth scopes a string", { auth: { type: "oauth", oauth: oauth({ scopes: "a" }) } }, ": auth.oauth scopes must be text"],
    ["oauth scopes of numbers", { auth: { type: "oauth", oauth: oauth({ scopes: [1] }) } }, ": auth.oauth scopes must be text"],
    ["headers a string", { headers: "a" }, ": headers must be text"],
    ["a header number", { headers: { a: 1 } }, ": headers must be text"],
    ["retry not an object", { retry: 3 }, ": retry takes max and base as numbers"],
    ["retry negative", { retry: { max: -1 } }, ": retry takes max and base as numbers"],
    ["retry too long", { retry: { base: 10_001 } }, ": retry takes max and base as numbers"],
    ["retry text", { retry: { max: "3" } }, ": retry takes max and base as numbers"],
    ["ops not an object", { ops: [] }, ": needs ops"],
    ["an op name", { ops: { "a-b": { path: "/x" } } }, ': op name "a-b" must be letters and digits'],
    ["an op that is not an object", { ops: { a: 1 } }, ".a: must be an object"],
    ["an mcp path", { transport: "mcp", ops: { a: { path: "/x" } } }, ".a: an MCP op has no path (it names a tool)"],
    ["an mcp tool number", { transport: "mcp", ops: { a: { tool: 1 } } }, ".a: tool must name an MCP tool"],
    ["an mcp tool empty", { transport: "mcp", ops: { a: { tool: "" } } }, ".a: tool must name an MCP tool"],
    ["an mcp watch", { transport: "mcp", ops: { a: { watch: {} } } }, ".a: watch needs an id field"],
    ["no path", { ops: { a: {} } }, ".a: path must start with /"],
    ["a relative path", { ops: { a: { path: "x" } } }, ".a: path must start with /"],
    ["a method", { ops: { a: { path: "/", method: "get" } } }, ".a: method must be one of GET, POST, PUT, PATCH, DELETE, PROPFIND"],
    ["watch not an object", { ops: { a: { path: "/", watch: 1 } } }, ".a: watch needs an id field"],
    ["watch id empty", { ops: { a: { path: "/", watch: { id: "" } } } }, ".a: watch needs an id field"],
    ["watch since a number", { ops: { a: { path: "/", watch: { id: "i", since: 1 } } } }, ".a: watch needs an id field"],
    ["type number", { ops: { a: { path: "/", type: 1 } } }, ".a: type must be a content type like text/calendar"],
    ["type word", { ops: { a: { path: "/", type: "json" } } }, ".a: type must be a content type like text/calendar"],
    ["form", { ops: { a: { path: "/", form: "x" } } }, ".a: form must be an object"],
    ["as", { ops: { a: { path: "/", as: "text" } } }, '.a: as must be "bytes"'],
    ["stream", { ops: { a: { path: "/", stream: "x" } } }, '.a: stream must be "sse" or "ws"'],
    ["page not an object", { ops: { a: { path: "/", page: 1 } } }, ".a: page needs a type (cursor with next and param, link, or page)"],
    ["page type", { ops: { a: { path: "/", page: { type: "x" } } } }, ".a: page needs a type (cursor with next and param, link, or page)"],
    ["cursor without next", { ops: { a: { path: "/", page: { type: "cursor", param: "p" } } } }, ".a: page needs a type (cursor with next and param, link, or page)"],
    ["cursor without param", { ops: { a: { path: "/", page: { type: "cursor", next: "n" } } } }, ".a: page needs a type (cursor with next and param, link, or page)"],
    ["page max", { ops: { a: { path: "/", page: { type: "link", max: "3" } } } }, ".a: page needs a type (cursor with next and param, link, or page)"],
  ];
  it.each(bad)("refuses %s", (_, over, message) => expect(connectorProblems(good(over))).toEqual(said(message)));

  it("every bad signature is the same message", () => {
    for (const sign of [1, {}, { type: "hmac" }, { type: "hmac", header: "" }, { type: "hmac", header: "h", alg: "md5" }, { type: "sigv4" }, { type: "sigv4", region: "r" }, { type: "sigv4", region: "", service: "s" }, { type: "sigv4", region: "r", service: "" }])
      expect(connectorProblems(good({ sign })), JSON.stringify(sign)).toEqual(said(": sign must be hmac (with a header) or sigv4 (with region and service)"));
  });
});
