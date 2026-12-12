// The self-hosting images (docker/): a build can't run in CI here, so the properties that matter are checked in the files: not root, a health check on the
// route the process serves, data as a volume, and a compose file that runs them read-only.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(`docker/${f}`, "utf8");
describe.each([["relay", 8787, "/health", "RELAY_DIR=/data"], ["runner", 8788, "/health", "UTOPIA_STORE=/data/store.json"]])("%s image", (name, port, route, data) => {
  const f = read(`${name}.Dockerfile`);
  it("runs as an unprivileged user with its data as a volume", () => {
    expect(f).toMatch(/^USER node$/m);
    expect(f).toMatch(/^VOLUME \/data$/m);
    expect(f).toContain(data);
    expect(f.indexOf("USER node")).toBeGreaterThan(f.indexOf("chown node:node /data"));
  });
  it("has a HEALTHCHECK on the route it serves", () => {
    const h = f.match(/^HEALTHCHECK .*$/m)?.[0] ?? "";
    expect(h).toContain(`127.0.0.1:${port}${route}`);
  });
  it("starts without a package manager, copies no secrets, and uses a slim base", () => {
    expect(f).toMatch(/^FROM node:22-slim/m);
    expect(f).not.toMatch(/\.utopia-key|\.env/);
    expect(f).toMatch(/^CMD \["node_modules\/\.bin\/tsx"/m);
  });
});
describe("compose", () => {
  const c = read("compose.yml");
  it("runs both read-only, with no capabilities, and keeps the relay off the network edge", () => {
    expect(c.match(/read_only: true/g)).toHaveLength(2);
    expect(c.match(/cap_drop: \[ALL\]/g)).toHaveLength(2);
    expect(c).toContain('"127.0.0.1:8787:8787"');
  });
  it("keeps keys out of the build context", () => expect(readFileSync(".dockerignore", "utf8")).toMatch(/\.utopia-key/));
});
