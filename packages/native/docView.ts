// A document shown as it is (native docOpen): PDF, Word, Excel, PowerPoint, Pages, text or a picture. iPhone and iPad: Quick Look. Android: the viewer the person has for it. Web: the browser's own
// viewer in a new tab; what a browser has no viewer for is downloaded.
import { UserError } from "@utopia/util/say";
import { netFetch } from "@utopia/net/fetch";
import type { Call } from "./registry";
import { argText, driver, openable } from "./deviceModule";

const OFFICE = "application/vnd.openxmlformats-officedocument.", ODF = "application/vnd.oasis.opendocument.";
const MIME: Record<string, string> = { pdf: "application/pdf", doc: "application/msword", docx: `${OFFICE}wordprocessingml.document`, xls: "application/vnd.ms-excel", xlsx: `${OFFICE}spreadsheetml.sheet`, ppt: "application/vnd.ms-powerpoint", pptx: `${OFFICE}presentationml.presentation`, odt: `${ODF}text`, ods: `${ODF}spreadsheet`, odp: `${ODF}presentation`,
  rtf: "application/rtf", txt: "text/plain", md: "text/markdown", csv: "text/csv", vcf: "text/vcard", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", heic: "image/heic" };
/** The file's type from its name, "" when unknown. */
export const mimeOf = (name: string) => MIME[(name.split(/[?#]/)[0].split(".").pop() ?? "").toLowerCase()] ?? "";
/** A browser tab shows it, and can't run it: a web page or an SVG could, as Utopia's own page, so those are downloaded. */
export const inBrowser = (mime: string) => /^(application\/pdf|image\/(png|jpeg|gif|webp)|text\/(plain|markdown|csv))$/.test(mime);

export const ops = {
  docOpen: async (c: Call) => {
    const { a, app, web } = c, uri = argText(c, "uri");
    if (!uri) throw new UserError("Choose a file first");
    const name = String(a.name ?? decodeURIComponent(uri.startsWith("data:") ? "document" : uri.split(/[?#]/)[0].split("/").pop() ?? "document")), mime = String(a.mime ?? "") || /^data:([\w./+-]+)/.exec(uri)?.[1] || mimeOf(name) || mimeOf(uri), src = await openable(uri);
    const bytes = async () => { const r = await (/^https?:/.test(src) ? netFetch(app) : netFetch("shell"))(src); if (!r.ok) throw new UserError("That file's address answered {status}", { status: r.status }); return r; }; // a web address: only the app's own hosts
    if (web) {
      const blob = await (await bytes()).blob(), url = URL.createObjectURL(new Blob([blob], { type: mime || blob.type }));
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      if (!inBrowser(mime)) { await (await import("@utopia/sync/browser")).giveFile(url, name, mime); return { mode: "download" }; }
      const tab = window.open(url, "_blank");
      if (!tab) throw new UserError("Allow pop-ups to open the file");
      tab.opener = null;
      return { mode: "viewer" };
    }
    const m = driver.device();
    if (!m) throw new UserError("Opening documents isn't available in this Utopia build");
    let local = src;
    if (!src.startsWith("file:")) {
      const { Directory, File, Paths } = await import("expo-file-system"), dir = new Directory(Paths.cache, "documents"), f = new File(dir, name.replace(/[^\p{L}\p{N}._ -]/gu, "_"));
      dir.create({ intermediates: true, idempotent: true });
      f.write(new Uint8Array(await (await bytes()).arrayBuffer()));
      local = f.uri;
    }
    await m.preview(local, mime || null);
    return { mode: "viewer" };
  },
};
