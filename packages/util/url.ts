// URL string helpers, one definition (ADR 0111). No @utopia imports.

/** Drop trailing slashes: "https://a/b//" -> "https://a/b". */
export const trimSlash = (s: string) => s.replace(/\/+$/, "");
/** Join a base and a path with exactly one slash. */
export const joinUrl = (base: string, path: string) => `${trimSlash(base)}/${path.replace(/^\/+/, "")}`;
