// SC5: the Media studio showcase app, six family members (ADR 0067, 0077, 0078). Capture or import photos, video and audio; non-destructive edits (crop, filter, trim marks,
// caption); collage; export and share; a library with albums. Everything is the app's own JSON over existing natives (pickImage, pickVideo, record, pickFile, folder, thumbnail,
// ocr, mediaSearch, dictate, play, picture, savePhoto, shareFile, share) and components (Skia, Image, Video, AudioPlayer, Media); nothing here touches the core.
//   npx tsx scripts/showcase-media.mts      writes apps/media-studio*.utopia.json and apps/demos/media-studio*.demo.json
import { schemaUrl } from "../src/brand";
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";
import { F, P, btn, card, col, field, flat, fs, iconBtn, list, member, notionList, row, screen, stat, surface, text, type J } from "./showcase/kit.mts";

// ---- seed pictures: tiny PNGs made here (a gradient and a disc), so the demo has real photos with no download -----------------------------------------------------
const png = (a: number[], b: number[], disc: number[]): string => {
  const w = 96, h = 72, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = (x / w + y / h) / 2, inDisc = (x - 64) ** 2 + (y - 26) ** 2 < 130, o = y * (w * 3 + 1) + 1 + x * 3;
    for (let i = 0; i < 3; i++) raw[o + i] = Math.round(inDisc ? disc[i] : a[i] + (b[i] - a[i]) * t);
  }
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4), c = Buffer.alloc(4); len.writeUInt32BE(data.length); c.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type), data]))); return Buffer.concat([len, Buffer.from(type), data, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const file = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
  return `data:image/png;base64,${file.toString("base64")}`;
};
const PICS = [png([255, 154, 60], [120, 40, 90], [255, 240, 200]), png([30, 90, 160], [160, 220, 230], [255, 255, 255]), png([40, 120, 70], [200, 230, 120], [255, 220, 120]),
  png([90, 60, 130], [240, 150, 170], [255, 250, 240]), png([20, 30, 50], [90, 120, 160], [250, 210, 90]), png([180, 70, 60], [250, 200, 150], [60, 40, 60])];
const VIDEO = "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4", AUDIO = "https://interactive-examples.mdn.mozilla.net/media/cc0-audio/t-rex-roar.mp3";

const FILTERS = ["None", "Warm", "Cool", "Mono", "Fade", "Vivid"], CROPS = ["Original", "Square", "4:3", "16:9", "Story 9:16"], LAYOUTS = ["Grid", "Strip", "Hero"];
const MATRIX: Record<string, string> = { None: "1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0", Warm: "1.1 0 0 0 .03 0 1 0 0 0 0 0 .85 0 0 0 0 0 1 0", Cool: ".9 0 0 0 0 0 1 0 0 0 0 0 1.15 0 .03 0 0 0 1 0",
  Mono: ".33 .33 .33 0 0 .33 .33 .33 0 0 .33 .33 .33 0 0 0 0 0 1 0", Fade: ".8 0 0 0 .15 0 .8 0 0 .15 0 0 .8 0 .15 0 0 0 1 0", Vivid: "1.4 -.2 -.2 0 0 -.2 1.4 -.2 0 0 -.2 -.2 1.4 0 0 0 0 0 1 0" };
const TINT: Record<string, string> = { None: "#00000000", Warm: "#ff8a0038", Cool: "#2f7bff33", Mono: "#80808099", Fade: "#ffffff55", Vivid: "#ff00aa22" };
const SIZE: Record<string, [number, number]> = { Original: [1200, 900], Square: [1080, 1080], "4:3": [1200, 900], "16:9": [1280, 720], "Story 9:16": [720, 1280] };
const BOX: Record<string, [number, number]> = { Original: [300, 225], Square: [300, 300], "4:3": [300, 225], "16:9": [300, 169], "Story 9:16": [169, 300] }; // the crop frame in the 300 px preview

/** A value looked up by a key's text, in one `if` chain (a computed has no map). */
const pick = (key: J, table: Record<string, unknown>, other: unknown): J => Object.entries(table).reduceRight((e: J, [k, v]) => F("if", { condition: F("eq", { a: key, b: k }), then: v, else: e }), other as J);
const ed = (k: string) => P(`/ed/${k}`), ui = (k: string) => P(`/ui/${k}`), ev = (k: string) => P(`/$event/${k}`);
const first = (v: J) => F("first", { value: v });
const empty = (v: J) => F("isEmpty", { value: v });
const toast = (message: string): J => ({ op: "toast", message });
const when = (cond: J, then: J[], els: J[] = []): J => ({ op: "if", when: cond, then, ...(els.length ? { else: els } : {}) });
const nat = (name: string, args?: J, into?: string): J => ({ op: "native", name, ...(args ? { args } : {}), ...(into ? { into } : {}) });
const stamp = F("formatDate", { value: F("now"), format: "MMM d, h:mm a" });

// ---- data --------------------------------------------------------------------------------------------------------------------------------------------------------------
const MEDIA = { name: ["string", "title"], kind: ["string", "select"], uri: ["string", "url"], thumb: ["string", "url"], album: ["string", "select"], caption: ["string", "rich_text"], filter: ["string", "select"], crop: ["string", "select"],
  start: ["number", "number"], end: ["number", "number"], dur: ["number", "number"], fav: ["boolean", "checkbox"], date: ["string", "date"], text: ["string", "rich_text"] } as const;
const row_ = (id: string, name: string, kind: string, uri: string, album: string, caption: string, filter = "None", crop = "Original", fav = false, dur = 0, day = "2026-12-12", text = ""): J =>
  ({ id, name, kind, uri, thumb: "", album, caption, filter, crop, start: 0, end: dur, dur, fav, date: day, text });
const SEED: J[] = [row_("m1", "Golden hour", "Photo", PICS[0], "Trip", "Last light over the bay", "Warm", "4:3", true), row_("m2", "Harbour", "Photo", PICS[1], "Trip", "Boats at rest", "Cool", "16:9"),
  row_("m3", "Park walk", "Photo", PICS[2], "Family", "", "None", "Square", false, 0, "2026-12-10"), row_("m4", "Birthday card", "Photo", PICS[3], "Family", "Happy birthday", "Vivid", "Original", true, 0, "2026-12-08", "Happy Birthday Asha"),
  row_("m5", "Night market", "Photo", PICS[4], "Trip", "", "Fade", "Story 9:16", false, 0, "2026-12-05"), row_("m6", "Flower, slow", "Video", VIDEO, "Family", "Spring clip", "None", "Original", false, 20, "2026-12-11"),
  row_("m7", "Roar memo", "Audio", AUDIO, "Voice", "Test recording", "None", "Original", false, 30, "2026-12-09"), row_("m8", "Sunset on the pier", "Photo", PICS[5], "Trip", "Warm sky", "Warm", "Square", false, 0, "2026-12-04")];
const ALBUMS = ["Trip", "Family", "Voice", "Unsorted"].map((name, i) => ({ id: `a${i + 1}`, name, note: "" }));
const BASE: J = { $schema: schemaUrl(),
  utopia: { color: "#7c3aed", data: { schema: { properties: { media: notionList(MEDIA as never), albums: notionList({ name: ["string", "title"], note: ["string", "rich_text"] }),
    collages: notionList({ name: ["string", "title"], layout: ["string", "select"], a: ["string", "url"], b: ["string", "url"], c: ["string", "url"], d: ["string", "url"], date: ["string", "date"] }) } } } },
  messages: [{ createSurface: { dataModel: { media: SEED, albums: ALBUMS, collages: [] } } }] };
const NEW = (kind: string, uri: J, album: J = "Unsorted", dur = 0): J => ({ name: F("concat", { values: [kind, " ", stamp] }), kind, uri, thumb: "", album, caption: "", filter: "None", crop: "Original", start: 0, end: dur, dur, fav: false, date: F("today"), text: "" });
const BLANK_ED = { id: "", name: "", kind: "Photo", uri: "", thumb: "", album: "Unsorted", caption: "", filter: "None", crop: "Original", start: 0, end: 0, dur: 0, fav: false, text: "", filterSel: ["None"], cropSel: ["Original"], albumSel: ["Unsorted"] };
const UI = { th: "", f: [], q: "", rec: false, new: "", hits: [], fq: "", out: "", cl: { layout: ["Grid"], a: "", b: "", c: "", d: "", name: "" }, an: "" };

const SORTED = F("sort", { list: F("filter", { list: P("/media"), search: ui("q"), where: { album: P("/ui/f/0") } }), by: "date", desc: true });
const COMPUTED = {
  "/view/list": SORTED,
  "/view/n": F("length", { value: P("/media") }), "/view/photos": F("count", { list: P("/media"), where: { kind: "Photo" } }), "/view/videos": F("count", { list: P("/media"), where: { kind: "Video" } }),
  "/view/audio": F("count", { list: P("/media"), where: { kind: "Audio" } }), "/view/favs": F("count", { list: P("/media"), where: { fav: true } }),
  "/view/recLabel": F("if", { condition: ui("rec"), then: "Stop", else: "Record" }),
  "/view/ed/vurl": F("if", { condition: F("eq", { a: ed("kind"), b: "Photo" }), then: "", else: ed("uri") }),
  "/view/ed/box/w": pick(first(ed("cropSel")), Object.fromEntries(Object.entries(BOX).map(([k, v]) => [k, v[0]])), 300), "/view/ed/box/h": pick(first(ed("cropSel")), Object.fromEntries(Object.entries(BOX).map(([k, v]) => [k, v[1]])), 225),
  "/view/ed/box/x": F("div", { a: F("sub", { a: 300, b: P("/view/ed/box/w") }), b: 2 }), "/view/ed/box/y": F("div", { a: F("sub", { a: 300, b: P("/view/ed/box/h") }), b: 2 }),
  "/view/ed/tint": pick(first(ed("filterSel")), TINT, "#00000000"), "/view/ed/max": F("if", { condition: F("gt", { a: ed("dur"), b: 0 }), then: ed("dur"), else: 1 }),
  "/view/ed/keep": F("formatString", { value: "Keep ${/ed/start}s to ${/ed/end}s of ${/ed/dur}s" }),
  "/view/favList": F("filter", { list: P("/media"), where: { fav: true } }), "/view/latest": F("pluck", { list: F("take", { list: P("/view/list"), n: 1 }), field: "uri" }),
  "/view/hit": F("find", { list: P("/media"), id: P("/ui/hits/0/id") }),
  "/view/cl/w": pick(first(ui("cl/layout")), { Grid: 1080, Strip: 1080, Hero: 1080 }, 1080), "/view/cl/h": pick(first(ui("cl/layout")), { Grid: 1080, Strip: 1620, Hero: 1080 }, 1080),
};

// ---- screens -------------------------------------------------------------------------------------------------------------------------------------------------------------------
/** The Skia preview of the item being edited: the picture cropped to the chosen frame, the filter's tint over it, the caption along the bottom. */
const preview = (): J[] => [{ id: "pv", component: "Skia", width: 300, height: 300, background: "#111827", draw: [
  { t: "image", url: ed("uri"), x: P("/view/ed/box/x"), y: P("/view/ed/box/y"), w: P("/view/ed/box/w"), h: P("/view/ed/box/h"), fit: "cover" },
  { t: "rect", x: P("/view/ed/box/x"), y: P("/view/ed/box/y"), w: P("/view/ed/box/w"), h: P("/view/ed/box/h"), fill: P("/view/ed/tint") },
  { t: "text", text: ed("caption"), x: 12, y: 288, size: 16, fill: "#ffffff" }] }];
/** One library row: a thumbnail, the name and caption, a heart, Open. */
const libRow = (p: string): J[] => flat(row(p, [`${p}_i`, `${p}_c`, `${p}_go`]),
  [{ id: `${p}_i`, component: "Image", url: F("if", { condition: F("neq", { a: P("kind"), b: "Photo" }), then: "", else: F("if", { condition: empty(P("thumb")), then: P("uri"), else: P("thumb") }) }), variant: "icon", description: P("name") }],
  col(`${p}_c`, [`${p}_n`, `${p}_m`], { weight: 1 }), text(`${p}_n`, P("name"), { maxLines: 1 }), text(`${p}_m`, fs("${kind} · ${album} · ${caption}"), { variant: "caption", maxLines: 1 }),
  btn(`${p}_go`, "Open", "open", { variant: "borderless" }, { id: P("id") }));
const albumChips = (id: string): J[] => [{ id, component: "ChoicePicker", label: "Album", displayStyle: "chips", variant: "mutuallyExclusive", value: P("/ui/f"), options: ALBUMS.map((a) => ({ label: a.name, value: a.name })) }];
const captureRow = (id: string, labels = true): J[] => flat(row(id, [`${id}_p`, `${id}_v`, `${id}_r`, `${id}_f`]), btn(`${id}_p`, labels ? "Photo" : "📷", "add_photo", { variant: "primary" }), btn(`${id}_v`, labels ? "Video" : "🎬", "add_video"),
  btn(`${id}_r`, P("/view/recLabel") as never, "rec"), btn(`${id}_f`, labels ? "Import" : "📁", "add_file"));

const home = (): J => surface("home", ["head", "stats", "cap", "favr", "chips", "q", "empty", "ml", "nav", "find"],
  row("head", ["title", "share"]), text("title", "# Media studio", { weight: 1 }), iconBtn("share", "share", "share_all", "Share the library list"),
  row("stats", ["s1", "s2", "s3", "s4"]), stat("s1", "Photos", P("/view/photos")), stat("s2", "Videos", P("/view/videos")), stat("s3", "Audio", P("/view/audio")), stat("s4", "Favourites", P("/view/favs")),
  captureRow("cap"), row("favr", ["fav"], { align: "start" }), [{ id: "fav", component: "Carousel", weight: 1, data: P("/view/favList"), imageKey: "uri", titleKey: "name", captionKey: "caption" }], albumChips("chips"), field("q", "Search the library", "/ui/q"), text("empty", F("if", { condition: F("eq", { a: P("/view/n"), b: 0 }), then: "Nothing here yet. Take a photo or import a file.", else: "" }), { variant: "caption" }),
  list("ml", "/view/list", "ml_r", { weight: 1 }), libRow("ml_r"),
  row("nav", ["n_alb", "n_col", "n_fld"]), btn("n_alb", "Albums", "go_albums"), btn("n_col", "Collage", "go_collage"), btn("n_fld", "My files folder", "folder"),
  col("find", ["fq", "fgo", "fres"]), field("fq", "Find by words in captions, names and text from photos", "/ui/fq"), btn("fgo", "Find", "find"),
  text("fres", F("if", { condition: empty(P("/ui/hits")), then: "", else: F("formatString", { value: "Best match: ${/view/hit/name}" }) }), { variant: "caption" }));

const pill = (id: string, label: string, path: string, options: string[]): J[] => [{ id, component: "ChoicePicker", label, displayStyle: "chips", variant: "mutuallyExclusive", value: P(path), options: options.map((o) => ({ label: o, value: o })) }];
const itemScreen = (): J => screen("item", "Edit", ["name", "pv", "pvv", "pva", "cap", "ai", "filt", "crop", "alb", "keep", "t0", "t1", "acts", "acts2"],
  field("name", "Name", "/ed/name"), preview(), [{ id: "pvv", component: "Video", url: P("/view/ed/vurl"), height: 200 }], [{ id: "pva", component: "AudioPlayer", url: P("/view/ed/vurl") }],
  field("cap", "Caption", "/ed/caption", "longText"), row("ai", ["ai_s", "ai_d", "ai_o"]), btn("ai_s", "Suggest a caption", "caption_ai"), btn("ai_d", "Say it", "caption_say"), btn("ai_o", "Read text in photo", "read_text"),
  pill("filt", "Filter", "/ed/filterSel", FILTERS), pill("crop", "Crop", "/ed/cropSel", CROPS), pill("alb", "Album", "/ed/albumSel", ALBUMS.map((a) => a.name)),
  text("keep", P("/view/ed/keep"), { variant: "caption" }), [{ id: "t0", component: "Slider", label: "Trim start", min: 0, max: P("/view/ed/max"), value: P("/ed/start") }], [{ id: "t1", component: "Slider", label: "Trim end", min: 0, max: P("/view/ed/max"), value: P("/ed/end") }],
  row("acts", ["a_save", "a_fav", "a_play", "a_del"]), btn("a_save", "Save", "save_item", { variant: "primary" }), btn("a_fav", "Heart", "fav_item"), btn("a_play", "Play", "play_item"), btn("a_del", "Delete", "delete_item", { variant: "borderless" }),
  row("acts2", ["x_exp", "x_shr", "x_ph", "x_cp", "x_pa"]), btn("x_cp", "Copy caption", "copy_caption"), btn("x_pa", "Paste caption", "paste_caption"), btn("x_exp", "Export edit", "export_item"), btn("x_shr", "Share", "share_item"), btn("x_ph", "Save to Photos", "to_photos"));

/** A collage's picture as SVG (the `picture` native turns it into a PNG): the four slots laid out by the chosen layout, photos kept as the app holds them. */
const collageSvg = (layout: string): string => {
  const pos: Record<string, number[][]> = { Grid: [[0, 0, 540, 540], [540, 0, 540, 540], [0, 540, 540, 540], [540, 540, 540, 540]], Strip: [[0, 0, 1080, 405], [0, 405, 1080, 405], [0, 810, 1080, 405], [0, 1215, 1080, 405]], Hero: [[0, 0, 1080, 720], [0, 720, 360, 360], [360, 720, 360, 360], [720, 720, 360, 360]] };
  const h = layout === "Strip" ? 1620 : 1080;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="${h}" viewBox="0 0 1080 ${h}">${pos[layout].map(([x, y, w, hh], i) => `<image href="{{${"abcd"[i]}}}" x="${x}" y="${y}" width="${w}" height="${hh}" preserveAspectRatio="xMidYMid slice"/>`).join("")}</svg>`;
};
const SLOTS = ["a", "b", "c", "d"];
const collageScreen = (): J => screen("collage", "Collage", ["lay", "slots", "cv", "cname", "cacts"],
  pill("lay", "Layout", "/ui/cl/layout", LAYOUTS), row("slots", SLOTS.map((s) => `sl_${s}`)), ...SLOTS.flatMap((s) => btn(`sl_${s}`, `Slot ${s.toUpperCase()}`, `pick_${s}`)),
  [{ id: "cv", component: "Skia", width: 300, height: 300, background: "#111827", draw: [
    { t: "image", url: ui("cl/a"), x: 0, y: 0, w: 150, h: 150, fit: "cover" }, { t: "image", url: ui("cl/b"), x: 150, y: 0, w: 150, h: 150, fit: "cover" },
    { t: "image", url: ui("cl/c"), x: 0, y: 150, w: 150, h: 150, fit: "cover" }, { t: "image", url: ui("cl/d"), x: 150, y: 150, w: 150, h: 150, fit: "cover" }] }],
  field("cname", "Collage name", "/ui/cl/name"), row("cacts", ["c_save", "c_exp", "c_shr"]), btn("c_save", "Save collage", "collage_save", { variant: "primary" }), btn("c_exp", "Export", "collage_export"), btn("c_shr", "Share", "collage_share"));

const albumsScreen = (): J => screen("albums", "Albums", ["al_l", "an", "an_go", "cs_h", "cs"],
  list("al_l", "/albums", "al_r"), ...flat(row("al_r", ["al_n", "al_x"]), text("al_n", P("name"), { weight: 1 }), btn("al_x", "Remove", "album_drop", { variant: "borderless" }, { id: P("id") })),
  field("an", "New album", "/ui/an"), btn("an_go", "Add album", "album_add", { variant: "primary" }), text("cs_h", "Saved collages", { variant: "caption" }), list("cs", "/collages", "cs_r"),
  ...flat(row("cs_r", ["cs_n", "cs_l"]), text("cs_n", P("name"), { weight: 1 }), text("cs_l", P("layout"), { variant: "caption" })));

// ---- actions --------------------------------------------------------------------------------------------------------------------------------------------------------------------
const albumNow = F("if", { condition: empty(P("/ui/f")), then: "Unsorted", else: first(P("/ui/f")) });
const addItem = (kind: string, nativeCall: J, mime: string, dur = 0): J[] => [nativeCall,
  when(empty(ui("new")), [toast("Nothing picked")], [...(kind === "Photo" ? [nat("thumbnail", { uri: ui("new"), size: 256 }, "/ui/th")] : [{ op: "add", path: "/ui/th", value: "" }]),
    { op: "append", path: "/media", top: true, item: { ...NEW(kind, ui("new"), albumNow, dur), thumb: ui("th") } }, nat("haptic"), toast(`${kind} added`)])];
const recordBack = (): J[] => [nat("record", {}, "/ui/new"), when(F("eq", { a: ui("new"), b: "recording" }), [{ op: "add", path: "/ui/rec", value: true }, toast("Recording")],
  [{ op: "add", path: "/ui/rec", value: false }, when(empty(ui("new")), [toast("Nothing recorded")], [{ op: "append", path: "/media", top: true, item: NEW("Audio", ui("new"), "Voice", 60) }, toast("Recording saved")])])];
const fromItem = (id: J): J[] => [{ op: "add", path: "/ed", value: F("find", { list: P("/media"), id }) }, { op: "merge", path: "/ed", with: { filterSel: [P("/ed/filter")], cropSel: [P("/ed/crop")], albumSel: [P("/ed/album")] } }];
const mime = F("if", { condition: F("eq", { a: ed("kind"), b: "Photo" }), then: "image/png", else: F("if", { condition: F("eq", { a: ed("kind"), b: "Video" }), then: "video/mp4", else: "audio/mpeg" }) });
const back = (a: J[]): J[] => [...a, { op: "back", value: true }];
const saveEd = (): J => ({ op: "merge", path: "/media", id: ed("id"), with: { name: ed("name"), caption: ed("caption"), filter: first(ed("filterSel")), crop: first(ed("cropSel")), album: first(ed("albumSel")), start: ed("start"), end: ed("end"), fav: ed("fav"), text: ed("text") } });
const svgFor = (layout: string) => ({ svg: collageSvg(layout), values: { a: ui("cl/a"), b: ui("cl/b"), c: ui("cl/c"), d: ui("cl/d") }, width: 1080, height: layout === "Strip" ? 1620 : 1080 });
const collagePic = (then: J[]): J[] => [when(F("or", { a: empty(ui("cl/a")), b: empty(ui("cl/b")) }), [toast("Pick at least slots A and B")], [
  { op: "if", when: F("eq", { a: first(ui("cl/layout")), b: "Strip" }), then: [nat("picture", svgFor("Strip"), "/ui/out")], else: [{ op: "if", when: F("eq", { a: first(ui("cl/layout")), b: "Hero" }), then: [nat("picture", svgFor("Hero"), "/ui/out")], else: [nat("picture", svgFor("Grid"), "/ui/out")] }] }, ...then])];

const ACTIONS: Record<string, J[]> = {
  add_photo: addItem("Photo", nat("pickImage", { camera: true }, "/ui/new"), "image/jpeg"), add_video: addItem("Video", nat("pickVideo", { camera: true, seconds: 120 }, "/ui/new"), "video/mp4", 120), rec: recordBack(),
  add_file: [nat("pickFile", { keep: false }, "/ui/file"), when(empty(ui("file/uri")), [toast("Nothing picked")], [{ op: "append", path: "/media", top: true, item: { ...NEW("Photo", ui("file/uri"), albumNow), name: ui("file/name"), kind: F("if", { condition: F("regex", { value: ui("file/name"), pattern: "\\.(mp4|mov|m4v|webm)$" }), then: "Video", else: F("if", { condition: F("regex", { value: ui("file/name"), pattern: "\\.(mp3|m4a|wav|aac|ogg)$" }), then: "Audio", else: "Photo" }) }) } }, toast("Imported")])],
  folder: [nat("folder", undefined, "/ui/files"), when(empty(ui("files")), [toast("No files in your Utopia folder")], [{ op: "append", path: "/media", top: true, item: { ...NEW("Photo", P("/ui/files/0/url"), "Unsorted"), name: P("/ui/files/0/name") } }, toast("Added from your folder")])],
  open: [...fromItem(ev("id")), { op: "go", screen: "item" }],
  save_item: back([saveEd(), toast("Saved")]),
  fav_item: [{ op: "add", path: "/ed/fav", value: F("not", { value: ed("fav") }) }, { op: "merge", path: "/media", id: ed("id"), with: { fav: ed("fav") } }],
  delete_item: back([nat("dropFile", { uri: ed("uri") }), { op: "remove-item", path: "/media", id: ed("id") }, toast("Deleted")]),
  caption_ai: [when(empty(ed("name")), [toast("Name it first")], [{ op: "ask", prompt: fs("Write one caption, at most 12 words, no quotes, for a ${/ed/kind} called ${/ed/name} in the album ${/ed/albumSel}. Words seen in it: ${/ed/text}. Existing caption: ${/ed/caption}"), into: "/ed/caption" }])],
  caption_say: [nat("dictate", {}, "/ui/said"), when(empty(ui("said")), [toast("Heard nothing")], [{ op: "add", path: "/ed/caption", value: ui("said") }])],
  read_text: [nat("ocr", { uri: ed("uri") }, "/ed/text"), when(empty(ed("text")), [toast("No text found")], [toast("Text read on this device")])],
  copy_caption: [nat("clipboard", ed("caption")), toast("Caption copied")], paste_caption: [nat("paste", undefined, "/ui/said"), when(empty(ui("said")), [toast("Clipboard is empty")], [{ op: "add", path: "/ed/caption", value: ui("said") }])],
  play_item: [nat("play", { uri: ed("uri"), title: ed("name") })],
  share_item: [nat("shareFile", { files: [{ uri: ed("uri"), name: ed("name"), mime }] })],
  to_photos: [nat("savePhoto", { uri: ed("uri") }), toast("Saved to Photos")],
  export_item: [when(F("regex", { value: ed("uri"), pattern: "^data:image" }), [
    nat("picture", { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="{{w}}" height="{{h}}" viewBox="0 0 {{w}} {{h}}"><defs><filter id="f"><feColorMatrix type="matrix" values="{{m}}"/></filter></defs><image href="{{uri}}" width="{{w}}" height="{{h}}" preserveAspectRatio="xMidYMid slice" filter="url(#f)"/><text x="24" y="{{ty}}" font-size="44" fill="#fff" stroke="#000" stroke-width="2">{{cap}}</text></svg>`,
      values: { uri: ed("uri"), cap: ed("caption"), m: pick(first(ed("filterSel")), MATRIX, MATRIX.None), w: pick(first(ed("cropSel")), Object.fromEntries(Object.entries(SIZE).map(([k, v]) => [k, v[0]])), 1200), h: pick(first(ed("cropSel")), Object.fromEntries(Object.entries(SIZE).map(([k, v]) => [k, v[1]])), 900), ty: F("sub", { a: pick(first(ed("cropSel")), Object.fromEntries(Object.entries(SIZE).map(([k, v]) => [k, v[1]])), 900), b: 36 }) },
      width: pick(first(ed("cropSel")), Object.fromEntries(Object.entries(SIZE).map(([k, v]) => [k, v[0]])), 1200), height: pick(first(ed("cropSel")), Object.fromEntries(Object.entries(SIZE).map(([k, v]) => [k, v[1]])), 900) }, "/ui/out"),
    nat("savePhoto", { uri: ui("out") }), toast("Edited copy saved to Photos")], [saveEd(), nat("shareFile", { files: [{ uri: ed("uri"), name: ed("name"), mime }] }), toast("Edits are kept with the item; the original was shared")])],
  find: [when(empty(ui("fq")), [toast("Type some words to find")], [nat("mediaSearch", { query: ui("fq"), items: P("/media"), limit: 5 }, "/ui/hits"), when(empty(ui("hits")), [toast("No match")])])],
  go_albums: [{ op: "go", screen: "albums" }], go_collage: [{ op: "go", screen: "collage" }],
  album_add: [when(empty(ui("an")), [toast("Name the album first")], [{ op: "append", path: "/albums", item: { name: ui("an"), note: "" } }, { op: "add", path: "/ui/an", value: "" }])],
  album_drop: [{ op: "remove-item", path: "/albums", id: ev("id") }],
  collage_save: [when(empty(ui("cl/name")), [toast("Name the collage")], [{ op: "append", path: "/collages", item: { name: ui("cl/name"), layout: first(ui("cl/layout")), a: ui("cl/a"), b: ui("cl/b"), c: ui("cl/c"), d: ui("cl/d"), date: F("today") } }, toast("Collage saved")])],
  collage_export: collagePic([nat("savePhoto", { uri: ui("out") }), toast("Collage saved to Photos")]),
  collage_share: collagePic([nat("shareFile", { files: [{ uri: ui("out"), name: "collage.png", mime: "image/png" }] })]),
  share_all: [nat("share", F("concat", { values: ["Media studio\n• ", F("join", { list: F("pluck", { list: P("/view/list"), field: "name" }), sep: "\n• " })] }))],
};
// a slot button writes the photo into its own slot (one action per slot, since an op's target path is fixed)
for (const s of SLOTS) ACTIONS[`pick_${s}`] = [nat("pickImage", { camera: true }, `/ui/cl/${s}`)];

// ---- the family ------------------------------------------------------------------------------------------------------------------------------------------------------------------
const GRANTS = ["camera", "microphone", "files", "share", "ai", "web"], HOSTS = ["interactive-examples.mdn.mozilla.net"];
const mk = (o: Partial<Parameters<typeof member>[1]> & { id: string; name: string; description: string; icon: string; surfaces: J[]; actions: Record<string, J[]> }) =>
  member(BASE, { category: "Hobbies", lists: ["media", "albums"], grants: ["share"], rows: 8, computed: COMPUTED, ui: { ui: UI, ed: BLANK_ED }, ...o });

export function mediaFamily(): Record<string, J> {
  const out: Record<string, J> = {};
  const slotActions = Object.fromEntries(SLOTS.map((s) => [`pick_${s}`, ACTIONS[`pick_${s}`]]));
  out["media-studio"] = mk({ id: "media-studio", name: "Media studio", description: "Capture or import photos, video and audio; crop, filter, trim, caption; make collages; export and share; a library with albums.", icon: "image-multiple", lists: ["media", "albums", "collages"],
    grants: GRANTS, hosts: HOSTS, uses: [], surfaces: [home(), itemScreen(), collageScreen(), albumsScreen()], actions: { ...ACTIONS, ...slotActions } });

  out["media-studio-simple"] = mk({ id: "media-studio-simple", name: "Media Simple", description: "Take a photo, record a sound, see your library.", icon: "camera-outline", grants: ["camera", "microphone", "share"],
    surfaces: [surface("home", ["h", "cap", "ml"], text("h", "# My media"), captureRow("cap", false), list("ml", "/view/list", "ml_r", { weight: 1 }), libRow("ml_r"))],
    actions: { add_photo: ACTIONS.add_photo, add_video: ACTIONS.add_video, rec: ACTIONS.rec, add_file: [toast("Use Media studio to import files")], open: [nat("shareFile", { files: [{ uri: F("pluck", { list: F("filter", { list: P("/media"), where: { id: ev("id") } }), field: "uri" }), name: "media" }] })] } });

  out["media-studio-ai"] = mk({ id: "media-studio-ai", name: "Media Assistant", description: "One box: find a photo by words, or ask for a caption.", icon: "creation", grants: ["ai"], ui: { ui: { ...UI, say: "", answer: "" }, ed: BLANK_ED },
    surfaces: [surface("home", ["h", "q", "row", "ans", "hit", "ml"], text("h", "# What are you looking for?"), field("q", "e.g. boats at sunset, or: caption my birthday card", "/ui/say", "longText"), row("row", ["b_find", "b_ask"]),
      btn("b_find", "Find", "find_say", { variant: "primary" }), btn("b_ask", "Caption ideas", "ask_say"), text("ans", P("/ui/answer")), text("hit", F("if", { condition: empty(P("/ui/hits")), then: "", else: F("formatString", { value: "Best match: ${/view/hit/name}" }) }), { variant: "caption" }),
      list("ml", "/view/list", "ml_r", { weight: 1 }), libRow("ml_r"))],
    actions: { find_say: [nat("mediaSearch", { query: ui("say"), items: P("/media"), limit: 5 }, "/ui/hits"), when(empty(ui("hits")), [toast("No match")])],
      ask_say: [{ op: "ask", prompt: fs("Give three short caption ideas for this: ${/ui/say}. One per line, no numbering."), into: "/ui/answer" }], open: [toast("Open it in Media studio to edit")] } });

  out["media-studio-glance"] = mk({ id: "media-studio-glance", name: "Media Glance", description: "Your library at a glance; one tap to snap or record.", icon: "watch-variant", grants: ["camera", "microphone"],
    computed: COMPUTED, widget: [{ label: "Photos", value: "/view/photos" }, { label: "Favourites", value: "/view/favs" }],
    surfaces: [surface("home", ["s", "lat", "cap", "ml"], [{ id: "lat", component: "Media", url: first(P("/view/latest")), height: 160 }], row("s", ["g1", "g2"]), stat("g1", "Photos", P("/view/photos")), stat("g2", "Hearts", P("/view/favs")), captureRow("cap", false), list("ml", "/view/list", "ml_r", { weight: 1 }), libRow("ml_r"))],
    actions: { add_photo: ACTIONS.add_photo, add_video: ACTIONS.add_video, rec: ACTIONS.rec, add_file: [toast("Use Media studio to import files")], open: [toast("Open it in Media studio")] } });

  out["media-studio-shared"] = mk({ id: "media-studio-shared", name: "Media Together", description: "A shared album: invite people, anyone can add photos and captions.", icon: "account-group-outline", grants: ["camera"], shares: ["media", "albums"],
    surfaces: [surface("home", ["h", "inv", "cap", "ml"], text("h", "# Our album"), btn("inv", "Invite", "invite", { variant: "primary" }), captureRow("cap", false), list("ml", "/view/list", "ml_r", { weight: 1 }), libRow("ml_r"))],
    actions: { invite: [nat("invite")], add_photo: ACTIONS.add_photo, add_video: ACTIONS.add_video, rec: [toast("Use Media studio to record")], add_file: [toast("Use Media studio to import files")], open: [toast("Open it in Media studio")] } });
  return out;
}

// ---- demo tracks (spec/v3/demo.schema.json) ---------------------------------------------------------------------------------------------------------------------------------------
const cap = (text: string): J => ({ do: "caption", text }), tap = (label: string): J => ({ do: "tap", target: { label } }), hi = (label: string): J => ({ do: "highlight", target: { label } });
const TRACKS: Record<string, { title: string; steps: J[] }> = {
  "media-studio": { title: "Media studio tour", steps: [cap("Media studio: photos, video and audio in one library."), hi("Photo"), cap("Take a photo, record a clip or a sound, or import a file."), hi("Albums"), tap("Albums"), cap("Albums keep the library tidy."),
    { do: "open", screen: "collage" }, cap("Collage: four photos in a grid, strip or hero layout, then export or share."), hi("Save collage"),
    { do: "open", screen: "item" }, cap("Edit: crop, filter, trim marks and a caption you can type, say, or ask for."), hi("Suggest a caption"), hi("Export edit"), cap("That is Media studio.")] },
  "media-studio-simple": { title: "Media Simple tour", steps: [cap("Media Simple: snap, record, browse."), hi("📷"), cap("One tap to take a photo; Open shares it.")] }, "media-studio-ai": { title: "Media Assistant tour", steps: [cap("Media Assistant: one box."), hi("Find"), cap("Search captions and text read from photos, on the device.")] },
  "media-studio-glance": { title: "Media Glance tour", steps: [cap("Media Glance: counts at a glance."), hi("📷"), cap("Snap or record in one tap.")] }, "media-studio-shared": { title: "Media Together tour", steps: [cap("Media Together: a shared album."), hi("Invite"), cap("Invite people; anyone can add photos.")] },
};

const fmt = (v: J, w = 200, pad = ""): string => { const f = JSON.stringify(v); if (f.length <= w || v === null || typeof v !== "object") return f; const n = `${pad} `;
  return Array.isArray(v) ? `[\n${v.map((x) => n + fmt(x, w, n)).join(",\n")}\n${pad}]` : `{\n${Object.entries(v).map(([k, x]) => `${n}${JSON.stringify(k)}: ${fmt(x, w, n)}`).join(",\n")}\n${pad}}`; };
if (process.argv[1]?.endsWith("showcase-media.mts")) {
  for (const [id, app] of Object.entries(mediaFamily())) writeFileSync(`apps/${id}.utopia.json`, fmt(app) + "\n");
  mkdirSync("apps/demos", { recursive: true });
  for (const [id, t] of Object.entries(TRACKS)) writeFileSync(`apps/demos/${id}.demo.json`, JSON.stringify({ version: 1, title: t.title, steps: t.steps }, null, 1) + "\n");
}
void card;
