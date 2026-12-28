// Browser standard APIs for the web build and headset browsers (Quest, Vision Pro), feature-detected: each says plainly when this browser lacks it.
// Imports nothing from React Native, so device.ts calls it on the web and node tests load it.
import { netFetch } from "@utopia/net/fetch";
const fetch = netFetch("shell");

type Nav = Partial<Pick<Navigator, "canShare" | "share" | "mediaSession">>;
type Saver = (o: { suggestedName: string }) => Promise<{ createWritable(): Promise<{ write(b: Blob): Promise<void>; close(): Promise<void> }> }>;
const nav = () => globalThis.navigator as Nav | undefined;
const aborted = (e: unknown) => (e as { name?: string })?.name === "AbortError";

/** A file (a data or blob URL) to the person: the share sheet with the file (Web Share, files), else the browser's Save dialog (File System Access), else a download. */
export async function giveFile(uri: string, name: string, mime = ""): Promise<"shared" | "saved" | "downloaded" | "cancelled"> {
  const blob = await (await fetch(uri)).blob(), file = new File([blob], name, { type: mime || blob.type });
  try {
    if (nav()?.canShare?.({ files: [file] })) return void (await nav()!.share!({ files: [file], title: name })), "shared";
    const save = (globalThis as { showSaveFilePicker?: Saver }).showSaveFilePicker;
    if (save) {
      const w = await (await save({ suggestedName: name })).createWritable();
      await w.write(blob);
      return await w.close(), "saved";
    }
  } catch (e) {
    if (aborted(e)) return "cancelled"; // the person closed the sheet: nothing went out
    if (!/^(NotAllowed|Security)Error$/.test((e as Error).name)) throw e; // too long after the tap for a sheet (a large file): a plain download still goes
  }
  Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name }).click();
  return "downloaded";
}

/** What plays shows on the lock screen, the headset's media shelf and keyboard media keys (Media Session): its title, and Play / Pause back to the player. No-op without the API. */
export function showPlaying(title: string, p: { play(): void; pause(): void }) {
  const s = nav()?.mediaSession;
  if (!s || typeof MediaMetadata === "undefined") return;
  s.metadata = new MediaMetadata({ title });
  s.setActionHandler("play", () => p.play());
  s.setActionHandler("pause", () => p.pause());
}
