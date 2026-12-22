/** The path the site is served under ("/utopia" on GitHub Pages, "" elsewhere); the one read of EXPO_BASE_URL for callers that need it (inlined at build). */
export const BASE_URL = process.env.EXPO_BASE_URL ?? "";
