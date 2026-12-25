// URL string helpers, one definition (ADR 0111). No @utopia imports.

/** Drop trailing slashes: "https://a/b//" -> "https://a/b". */
export const trimSlash = (s: string) => s.replace(/\/+$/, "");
