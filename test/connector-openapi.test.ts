// scripts/connector.mts, branch by branch: the auth a spec's security scheme becomes, the parts of a call, and what is refused.
import { describe, expect, it } from "vitest";
import { fromOpenApi } from "../scripts/connector.mjs";

const spec = (more: object) => JSON.stringify({ paths: { "/a/{id}": { get: { operationId: "get" } } }, ...more });
const scheme = (s?: object) => fromOpenApi(spec(s ? { components: { securitySchemes: { one: s } } } : {}), "x", "X", ["get"]).auth;

describe("fromOpenApi", () => {
  it.each([
    [undefined, { type: "none" }],
    [{ type: "http", scheme: "basic" }, { type: "basic" }],
    [{ type: "http", scheme: "bearer" }, { type: "bearer" }],
    [{ type: "apiKey", in: "header", name: "X-Key" }, { type: "header", name: "X-Key" }],
    [{ type: "apiKey", in: "query", name: "key" }, { type: "query", name: "key" }],
    [{ type: "apiKey", in: "cookie", name: "k" }, { type: "bearer" }],
    [{ type: "oauth2" }, { type: "bearer" }],
    [{ $ref: "#/x/basic" }, { type: "basic" }],
  ])("%o", (s, auth) => {
    const doc = spec({ x: { basic: { type: "http", scheme: "basic" } }, ...(s ? { components: { securitySchemes: { one: s } } } : {}) });
    expect(fromOpenApi(doc, "x", "X", ["get"]).auth).toEqual(auth);
    if (!s) expect(scheme()).toEqual(auth);
  });
  it("makes the named calls: path and query parameters, a JSON body, the name, the icon, the server", () => {
    const yaml = `
servers: [{ url: "https://api.example/v1//" }]
paths:
  /things/{id}:
    parameters: [{ $ref: "#/components/parameters/q" }, { name: id, in: path }]
    post:
      operationId: add
      summary: Add one
      parameters: [{ name: page, in: query }]
      requestBody: { $ref: "#/components/requestBodies/b" }
    put:
      operationId: upload
      requestBody: { content: { multipart/form-data: { schema: { type: object } } } }
    delete: { operationId: unwanted }
components:
  parameters: { q: { name: q, in: query } }
  requestBodies: { b: { content: { application/json: { schema: { $ref: "#/components/schemas/s" } } } } }
  schemas: { s: { type: object, properties: { title: {}, n: {} } } }
`;
    expect(fromOpenApi(yaml, "things", "Things", ["add=make", "upload"], "T")).toEqual({
      id: "things", name: "Things", icon: "T", base: "https://api.example/v1", auth: { type: "none" },
      ops: {
        make: { name: "Add one", method: "POST", path: "/things/{id}", query: { q: "{q}", page: "{page}" }, body: { title: "{title}", n: "{n}" } },
        upload: { method: "PUT", path: "/things/{id}", query: { q: "{q}" } },
      },
    });
  });
  it("asks for the server when the spec names none, and refuses a call it does not have or a connector with a problem", () => {
    const made = fromOpenApi(spec({}), "x", "X", ["get"]);
    expect([made.base, made.icon, made.ops.get]).toEqual(["ask", undefined, { method: "GET", path: "/a/{id}" }]);
    expect(() => fromOpenApi(spec({}), "x", "X", ["get", "no", "nor"])).toThrow("Not in the spec: no, nor");
    expect(() => fromOpenApi(spec({ servers: [{ url: "ftp://h" }] }), "x", "X", ["get"])).toThrow();
  });
});
