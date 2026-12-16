export type PageRef = { id: string; title: string };
/** Messages between the app and the editor bundle: the pages `[[` may link to (in), the page a mention opened (out), and the edge the caret reached (out). */
export const PAGES = "utopia-pages", OPEN = "utopia-open", EDGE = "utopia-edge", HEIGHT = "utopia-height"; // EDGE: the caret left the document at its start ("prev") or its end ("next"): a page split in chunks moves focus
// HEIGHT (out): the document's height in px, so a chunk of a page is as tall as its text.
