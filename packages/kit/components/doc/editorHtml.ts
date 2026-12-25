// The editor page as one string: the WebView source on iOS and Android (scripts/build-editor.mts). The web has its own file (editorHtml.web.ts).
export const editorHtml = (): Promise<string> => import("@utopia/editor/html.gen").then((m) => m.editorHtml);
