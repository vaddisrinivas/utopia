// No test reaches another machine: fetch, WebSocket and Node's http, https and net all open a socket here, before a name is even looked up.
// Allowed: this Mac (localhost, 127.0.0.1, ::1, *.localhost, *.test) and local pipes. A program a test starts by itself is not covered.
import { Socket } from "node:net";

const LOCAL = /^(localhost|127\.0\.0\.1|\[?::1\]?|.+\.(localhost|test))$/i, DONE = Symbol.for("utopia.noOutside");
type Where = { host?: string; port?: unknown; path?: string };
/** Where a call of `connect` goes: an options object, a port with an optional host, or a pipe's path (Node wraps its own calls in one list). */
function target(args: unknown[]): Where {
  const [a, b] = Array.isArray(args[0]) ? (args[0] as unknown[]) : args;
  if (a && typeof a === "object") return a as Where;
  return typeof a === "string" && !/^\d+$/.test(a) ? { path: a } : { port: a, host: typeof b === "string" ? b : undefined };
}
const proto = Socket.prototype as unknown as { connect: ((...a: unknown[]) => unknown) & { [DONE]?: true } };
if (!proto.connect[DONE]) {
  const connect = proto.connect;
  proto.connect = Object.assign(function (this: Socket, ...args: unknown[]) {
    const { host = "localhost", port, path } = target(args);
    if (path || LOCAL.test(host)) return connect.apply(this, args);
    const why = `A test tried to reach ${host}:${String(port)}. Tests only reach this Mac: use a local address or a stand-in (test/setup/noOutside.ts)`;
    process.stderr.write(`${why}\n`); // the code under test may swallow the error
    throw new Error(why);
  }, { [DONE]: true as const });
}
