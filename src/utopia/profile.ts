// Who you are to your apps and the people you share with: one name, kept in Settings › You (ADR 0029), never asked again inside an app.
// Apps read it at /$me/name (read-only); sharing uses it as the default name others see. It stays on this device.
const KEY = "utopia:profile";
const read = (): { name?: string } => { try { return JSON.parse(globalThis.localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { return {}; } };
/** The name you gave, or "". */
export const myName = (): string => (typeof read().name === "string" ? read().name!.trim() : "");
/** Saves the name (trimmed, at most 60 characters). */
export const setMyName = (name: string) => globalThis.localStorage.setItem(KEY, JSON.stringify({ ...read(), name: name.trim().slice(0, 60) }));
