// Widget pictures: a picture line's drawing (contributes.widget, kind "picture") becomes a PNG in the widgets' shared folder, which the
// widget (another process) can read; the app's own cache it can't. Drawn again only when the drawing changes.
import { Directory, File } from "expo-file-system";
import { widgetsDirectory } from "expo-widgets";
import type { WidgetSnapshot } from "../../src/utopia/home";
import { library } from "../../src/utopia/device";
import { makePicture } from "./picture";

const name = (s: string) => `pic-${[...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7).toString(36)}-${s.length}.png`;
const made = new Map<string, Promise<string | undefined>>();

/** The snapshot with each picture line's `pic` drawn into `image` (a file uri); a drawing that fails leaves its line out. */
export async function withPictures(s: WidgetSnapshot): Promise<WidgetSnapshot> {
  const keep = new Set<string>(), used = new Set<string>();
  const apps = await Promise.all(s.apps.map(async (a) => ({
    ...a,
    stats: (await Promise.all(a.stats.map(async ({ pic, ...st }) => {
      if (!pic) return st;
      const key = JSON.stringify(pic), file = name(key);
      keep.add(file);
      used.add(key);
      if (!made.has(key)) made.set(key, draw(pic, file, library.get(a.id)?.utopia.hosts ?? []));
      const image = await made.get(key);
      if (!image) made.delete(key);
      return image ? { ...st, image } : null;
    }))).flatMap((x) => x ?? []),
  })));
  for (const k of made.keys()) if (!used.has(k)) made.delete(k);
  prune(keep);
  return { ...s, apps };
}

async function draw(pic: NonNullable<WidgetSnapshot["apps"][number]["stats"][number]["pic"]>, file: string, hosts: string[]) {
  try {
    const from = new File(await makePicture(pic, hosts)), to = new File(widgetsDirectory, file);
    if (to.exists) to.delete();
    from.move(to);
    return to.uri;
  } catch {
    return undefined; // the widget shows the rest of its lines
  }
}

/** Drops the pictures no widget line uses any more. */
function prune(keep: Set<string>) {
  try {
    for (const f of new Directory(widgetsDirectory).list()) if (f instanceof File && f.name.startsWith("pic-") && !keep.has(f.name)) f.delete();
  } catch { /* the folder isn't there (no App Group yet) */ }
}
