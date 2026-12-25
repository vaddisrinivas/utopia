// The web loads the editor as the file /editor/index.html (precached by scripts/pwa.mjs), so the string stays out of the web download.
export const editorHtml = (): Promise<string> => Promise.resolve("");
