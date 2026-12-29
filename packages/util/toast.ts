// The toast channel: state and emitter only, no React, so packages below the renderer can say something (the renderer's Toasts shows it).
import { inWords } from "./say";
export type Said = { msg: string; undo?: () => void };
let said: Said | null = null;
const hosts = new Set<(x: Said | null) => void>();
/** How long Undo stays offered: what it needs is held by the toast (packages/device/undo.ts) and goes with it. */
export const UNDO_MS = 8000;
/** Says something is done, from any screen: one note at a time at the bottom, gone after a moment. `undo` adds an Undo button and keeps it up for UNDO_MS; one that is refused says why. */
export const toast = (msg: string, undo?: () => void): void => ((said = msg ? { msg, undo: undo && (() => { try { undo(); } catch (e) { toast(inWords(e)); } }) } : null), hosts.forEach((f) => f(said)));
export const current = () => said;
export const subscribe = (f: (x: Said | null) => void) => (hosts.add(f), () => void hosts.delete(f));
