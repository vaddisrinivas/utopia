// Runner config: relay address, which library/apps, and the interval. Empty by default, so a fresh Pi does nothing until the
// owner fills it in. Values come from the environment, or from a JSON file named by UTOPIA_RUNNER_CONFIG (env wins over file).
import { trimSlash } from "@utopia/util/url";
import { readFileSync } from "node:fs";

/** What the always-on runner needs to know. All optional; the defaults below are the empty, do-nothing setup. */
export type RunnerConfig = {
  /** Relay base URL (as Settings → Storage holds it), e.g. https://relay.example. "" means no relay: schedules only. */
  relay: string;
  /** Which installed apps the runner drives. [] means every app the headless library holds. */
  apps: string[];
  /** How often a pass runs, in milliseconds. */
  intervalMs: number;
  /** Where the headless store lives on disk (survives restarts). */
  store: string;
  /** One pass, then exit (for cron-style hosting or a smoke test). */
  once: boolean;
  /** Port for GET /health on 127.0.0.1 (a container's HEALTHCHECK); 0 = off. */
  health: number;
};

export const DEFAULTS: RunnerConfig = { relay: "", apps: [], intervalMs: 15 * 60_000, store: "runner-data/store.json", once: false, health: 0 };

const list = (v: unknown): string[] | undefined => (typeof v === "string" ? v.split(",").map((s) => s.trim()).filter(Boolean) : Array.isArray(v) ? v.map(String) : undefined);
const ms = (v: unknown): number | undefined => {
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) && n > 0 ? Math.round(n * 1000) : undefined; // env/file is in seconds
};
const bool = (v: unknown): boolean | undefined => (v === true || v === "1" || v === "true" ? true : v === false || v === "0" || v === "false" ? false : undefined);

/** Reads config from a JSON file (relay, apps, interval, store, once), or {} when there's none or it can't be read. */
export const readConfigFile = (path: string | undefined, read = (p: string) => readFileSync(p, "utf8")): Record<string, unknown> => {
  if (!path) return {};
  try {
    const o = JSON.parse(read(path));
    return o && typeof o === "object" ? (o as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** The effective config: defaults, then the file, then the environment on top. `interval` in the file/env is seconds. */
export function loadConfig(env: Record<string, string | undefined> = process.env, read?: (p: string) => string): RunnerConfig {
  const file = readConfigFile(env.UTOPIA_RUNNER_CONFIG, read);
  const pick = <T>(envV: T | undefined, fileV: T | undefined, def: T): T => (envV !== undefined ? envV : fileV !== undefined ? fileV : def);
  return {
    relay: trimSlash((pick(env.UTOPIA_RELAY, typeof file.relay === "string" ? file.relay : undefined, DEFAULTS.relay)).trim()),
    apps: pick(list(env.UTOPIA_APPS), list(file.apps), DEFAULTS.apps),
    intervalMs: pick(ms(env.UTOPIA_INTERVAL), ms(file.interval), DEFAULTS.intervalMs),
    store: pick(env.UTOPIA_STORE, typeof file.store === "string" ? file.store : undefined, DEFAULTS.store),
    once: pick(bool(env.UTOPIA_ONCE), bool(file.once), DEFAULTS.once),
    health: pick(Number(env.UTOPIA_HEALTH_PORT) || undefined, Number(file.health) || undefined, DEFAULTS.health),
  };
}
