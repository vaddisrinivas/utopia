import { tryParse } from "./json";

/** The device's key-value store (localStorage on web; undefined where there is none, so callers keep their own guards). */
export const ls = (): Storage => globalThis.localStorage;

/** A stored JSON value, or `fallback` when the key is missing, damaged or the store is unavailable. */
export const readJson = <T,>(key: string, fallback: T): T => {
  try { return tryParse(ls()?.getItem(key) ?? undefined, fallback); } catch { return fallback; }
};

/** A stored list; empty when it is missing, damaged or not a list. */
export const readList = <T,>(key: string): T[] => { const v = readJson<unknown>(key, []); return Array.isArray(v) ? v : []; };

/** Store a JSON value; returns false when the store refuses it (full, private mode, none). */
export const writeJson = (key: string, v: unknown): boolean => {
  try { ls().setItem(key, JSON.stringify(v)); return true; } catch { return false; }
};
