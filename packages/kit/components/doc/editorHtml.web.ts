// The web loads the editor as the file /editor/index.html (precached by scripts/pwa.mjs), so the string stays out of the web download.
export const editorHtml = (): Promise<string> => Promise.resolve("");
export const flush = (..._: unknown[]): undefined => undefined; // the web's page is an iframe that posts as it goes: nothing to wait for
