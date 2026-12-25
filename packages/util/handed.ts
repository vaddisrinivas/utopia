// The line one of Utopia's own screens, or Siri, hands to Ask Utopia. `/chat?q=` can be opened by any page, mail or QR code, so only a line that was handed over is sent; any other waits in the box.
let line = "";
export const hand = (q: string) => void (line = q);
/** Was `q` handed over? Asked once: the next visit starts with nothing. */
export const wasHanded = (q = "") => { const ok = !!q && q === line; line = ""; return ok; };
