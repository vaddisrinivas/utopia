// The runner's health: for a container's HEALTHCHECK or a monitor. Healthy = a pass ran lately and the last one didn't fail.
// Served on 127.0.0.1 only (UTOPIA_HEALTH_PORT), so nothing outside the machine sees it.
import { createServer, type Server } from "node:http";
import type { RunnerConfig } from "./config";
import type { RunnerStats } from "./loop";

/** Late = no pass for three intervals (and at least a minute, for a short test interval). */
export const health = (s: RunnerStats, c: Pick<RunnerConfig, "intervalMs" | "once">, now = Date.now(), started = now, jobs?: unknown) => {
  const late = s.lastAt === null ? now - started > Math.max(3 * c.intervalMs, 60_000) : now - s.lastAt > Math.max(3 * c.intervalMs, 60_000);
  return { ok: !late && s.lastError === null, ...s, late, ...(jobs !== undefined && { jobs }) };
};

export const serveHealth = (port: number, get: () => ReturnType<typeof health>): Server =>
  createServer((req, res) => {
    const h = get();
    res.writeHead(req.url === "/health" ? (h.ok ? 200 : 503) : 404, { "content-type": "application/json" }).end(req.url === "/health" ? JSON.stringify(h) : "{}");
  }).listen(port, "127.0.0.1");
