import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import { bindSvg, cleanSvg, parseDraw, vegaSpec } from "../../src/utopia/draw";
import { vegaSvg } from "../../src/utopia/vega";
import { skiaReady } from "./skiaReady";

/** What a picture is made of: one of `svg` (markup; `values` fill its `{{name}}`s), `skia` (drawing commands) or `chart` (a Vega-Lite spec, with `data`). */
export type PictureArgs = { svg?: string; values?: unknown; skia?: unknown; chart?: unknown; data?: unknown; width?: number; height?: number; background?: string };
const MAX = 4096;

/** Web: SVG text → a canvas → PNG as a data: URL (the browser's own rasteriser, no library). */
async function rasterise(xml: string, w: number, h: number, background?: string): Promise<string> {
  const img = Object.assign(new Image(), { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`, width: w, height: h });
  await img.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h }), g = canvas.getContext("2d")!;
  if (background) { g.fillStyle = background; g.fillRect(0, 0, w, h); }
  g.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL("image/png");
}

/**
 * A drawing as a PNG: a data: URL on the web, a file in the cache on phones. The `picture` native keeps it in the app's files;
 * a widget, the lock screen, a watch or a notification (`image`) shows only pictures, so give them this.
 * Skia pictures draw shapes, paths, text and gradients; an `image` command is left out (it loads after the picture is taken).
 */
export async function makePicture(a: PictureArgs, hosts: readonly string[] = []): Promise<string> {
  const w = Math.min(MAX, Math.round(a.width || 600)), h = Math.min(MAX, Math.round(a.height || 400));
  let xml = typeof a.svg === "string" ? cleanSvg(bindSvg(a.svg, a.values), hosts) : "";
  if (a.chart) {
    const v = vegaSpec(a.chart, a.data, hosts);
    if (!v.spec) throw new Error(`Chart: ${v.problem}`);
    xml = cleanSvg(await vegaSvg(v.spec, w, h), hosts);
  }
  if (xml && Platform.OS === "web") return rasterise(xml, w, h, a.background);
  const cmds = parseDraw(a.skia);
  if (!xml && !cmds.length) throw new Error("A picture needs svg, chart or skia");
  await skiaReady();
  const { drawAsImage, Fill } = await import("@shopify/react-native-skia"), S = await import("../../src/renderer/SkiaDraw");
  const font = xml ? () => null : await S.loadFonts();
  const image = await drawAsImage(<>{a.background ? <Fill color={a.background} /> : null}{xml ? <S.SvgScene xml={xml} w={w} h={h} /> : <S.Scene cmds={cmds} font={font} />}</>, { width: w, height: h });
  if (!image) throw new Error("The picture couldn't be drawn on this device");
  const b64 = image.encodeToBase64();
  if (Platform.OS === "web") return `data:image/png;base64,${b64}`;
  const file = new File(Paths.cache, `picture-${Date.now().toString(36)}.png`);
  file.create();
  file.write(Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)));
  return file.uri;
}
