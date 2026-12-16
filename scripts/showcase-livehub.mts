// SC7: the Live hub showcase app (chat, calls, watch party, car, presence) and its family, as JSON (ADR 0073, 0077). Reuse: docs/roadmap/lanes/SC7.reuse.md.
//   npx tsx scripts/showcase-livehub.mts      writes apps/live-hub*.utopia.json and apps/demos/live-hub*.demo.json (deterministic: a rerun is the same files)
// Chat, presence, calls and the party's play state are shared lists: the relay sync (ADR 0069) moves them; nothing here opens a socket or touches the core.
import { schemaUrl } from "../src/brand";
import { mkdirSync, writeFileSync } from "node:fs";
import { F, P, btn, col, field, flat, iconBtn, list, member, notionList, row, save, stat, surface, text, type J } from "./showcase/kit.mts";

const ev = (k: string) => P(`/$event/${k}`);
const fsx = (value: string) => F("formatString", { value });
const empty = (path: string) => F("isEmpty", { value: P(path) });
const has = (path: string) => F("not", { value: empty(path) });
const kindIs = (k: string) => F("eq", { a: P("kind"), b: k });
const GRANTS = ["notifications", "microphone", "camera", "contacts", "files", "share", "geolocation"];
const T = (h: number, m: number) => `2026-12-15T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00.000Z`;

// ---- bundled media (data: URIs load without a declared host): a short tone, a picture, a 2 s clip; the suffix tells the Media part what it is
const wav = (() => { const n = 2400, b = Buffer.alloc(44 + n); b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(n, 40); for (let i = 0; i < n; i++) b[44 + i] = 128 + Math.round(40 * Math.sin(i / 4)); return `data:audio/wav;base64,${b.toString("base64")}#note.wav`; })();
const PIC = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#38bdf8"/><circle cx="240" cy="50" r="24" fill="#fde047"/><path d="M0 180V120l80-50 70 40 60-30 110 70v30z" fill="#0f766e"/></svg>')}`;
const CLIP = "data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAOmbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAtB0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAKAAAABaAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAfQAAAQAAABAAAAAAJIbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAUABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAAB821pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAbNzdGJsAAAAw3N0c2QAAAAAAAAAAQAAALNhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAKAAWgBIAAAASAAAAAAAAAABFUxhdmM2My4yNC4xMDAgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAAOWF2Y0MBZAAM/+EAG2dkAAyscgRCjfkwEQAAAwABAAADAAoPFCmEYAEAB2joQ4OSyLD9+PgAAAAAEHBhc3AAAAABAAAAAQAAABRidHJ0AAAAAAAARNgAAAAAAAAAGHN0dHMAAAAAAAAAAQAAAAoAAAgAAAAAFHN0c3MAAAAAAAAAAQAAAAEAAABQY3R0cwAAAAAAAAAIAAAAAQAAEAAAAAABAAA4AAAAAAEAABgAAAAAAgAAAAAAAAACAAAIAAAAAAEAABgAAAAAAQAACAAAAAABAAAQAAAAABxzdHNjAAAAAAAAAAEAAAABAAAACgAAAAEAAAA8c3RzegAAAAAAAAAAAAAACgAABtIAAALXAAABegAAAMoAAAC5AAAA8QAAAMoAAAFqAAAAtQAAALYAAAAUc3RjbwAAAAAAAAABAAAD1gAAAGJ1ZHRhAAAAWm1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALWlsc3QAAAAlqXRvbwAAAB1kYXRhAAAAAQAAAABMYXZmNjMuMTYuMTAwAAAACGZyZWUAABE+bWRhdAAAAq8GBf//q9xF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjUgcjMyMjIgYjM1NjA1YSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjUgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0xIHJlZj0xNiBkZWJsb2NrPTE6MDowIGFuYWx5c2U9MHgzOjB4MTMzIG1lPXVtaCBzdWJtZT0xMCBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTI0IGNocm9tYV9tZT0xIHRyZWxsaXM9MiA4eDhkY3Q9MSBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTMgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz04IGJfcHlyYW1pZD0yIGJfYWRhcHQ9MiBiX2JpYXM9MCBkaXJlY3Q9MyB3ZWlnaHRiPTEgb3Blbl9nb3A9MCB3ZWlnaHRwPTIga2V5aW50PTI1MCBrZXlpbnRfbWluPTUgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD02MCByYz1jcmYgbWJ0cmVlPTEgY3JmPTQwLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAQbZYiBAD/UJ9FXoEQeakN3uUzkc10B+D9hCLFGN5AM7r+pdH+VsPrc+WMV1ttZqhIY5nifR6kVB8fLDb8nT/54HfRh3vUO2ONPMcPzx0xjCI+ss5Ihjq2lQ+KhkTdk+q9LcmrTsThhRrHLLPz8j0Jy008PHQUHitAU7Uhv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#clip.mp4"; // a 160x90 test pattern, 5 KB (ffmpeg testsrc2, x264 crf 40)

// ---- the seed: three rooms, a few messages of every kind, who is online, one call, a party
const PEOPLE = [
  { id: "p1", name: "Ana", status: "online", device: "Pixel 9", battery: 62, phone: "+15550100", seen: "2026-12-15" },
  { id: "p2", name: "Bo", status: "driving", device: "Car", battery: 90, phone: "+15550101", seen: "2026-12-15" },
  { id: "p3", name: "Cy", status: "away", device: "iPad", battery: 35, phone: "", seen: "2026-12-14" },
];
const ROOMS = [{ id: "g1", name: "Family", kind: "group", unread: 2 }, { id: "g2", name: "Trip crew", kind: "group", unread: 0 }, { id: "d1", name: "Ana", kind: "direct", unread: 1 }];
const m = (id: string, room: string, from: string, t: string, at: string, o: J = {}) => ({ id, room, from, text: t, replyTo: "", kind: "text", media: "", up: 0, heart: 0, at, ...o });
const MESSAGES = [
  m("m1", "g1", "Ana", "Dinner at 7? I booked the corner table.", T(9, 5), { up: 2 }),
  m("m2", "g1", "Bo", "Yes! Driving back now, home by six.", T(9, 8), { replyTo: "Dinner at 7? I booked the corner table.", heart: 1 }),
  m("m3", "g1", "Cy", "Voice note: running late, save me a seat", T(9, 12), { kind: "voice", media: wav, text: "" }),
  m("m4", "g1", "Ana", "Photo from the lake", T(9, 20), { kind: "media", media: PIC }),
  m("m5", "g2", "Bo", "Clip from the trailhead", T(8, 0), { kind: "video", media: CLIP, text: "" }),
  m("m6", "d1", "Ana", "Watch the game tonight together?", T(9, 30)),
];
const CALLS = [{ id: "c1", room: "g1", kind: "video", state: "ended", by: "Ana", at: T(7, 0) }];
const PARTY = [{ id: "w1", title: "Movie night: Short films", url: CLIP, playing: false, pos: 0, by: "Ana", upd: T(9, 0) }];
const QUEUE = [{ id: "q1", name: "Short films", caption: "42 min", image: "", url: CLIP }, { id: "q2", name: "Trail diary", caption: "12 min", image: "", url: CLIP }];

const schemaOf = () => ({
  people: notionList({ name: ["string", "title"], status: ["string", "select"], device: ["string", "rich_text"], battery: ["number", "number"], phone: ["string", "rich_text"], seen: ["string", "date"] }),
  rooms: notionList({ name: ["string", "title"], kind: ["string", "select"], unread: ["number", "number"] }),
  messages: notionList({ room: ["string", "rich_text"], from: ["string", "rich_text"], text: ["string", "title"], replyTo: ["string", "rich_text"], kind: ["string", "select"], media: ["string", "url"], up: ["number", "number"], heart: ["number", "number"], at: ["string", "rich_text"] }),
  calls: notionList({ room: ["string", "rich_text"], kind: ["string", "select"], state: ["string", "select"], by: ["string", "title"], at: ["string", "rich_text"] }),
  party: notionList({ title: ["string", "title"], url: ["string", "url"], playing: ["boolean", "checkbox"], pos: ["number", "number"], by: ["string", "rich_text"], upd: ["string", "rich_text"] }),
  queue: notionList({ name: ["string", "title"], caption: ["string", "rich_text"], image: ["string", "url"], url: ["string", "url"] }),
});
const SEED = { people: PEOPLE, rooms: ROOMS, messages: MESSAGES, calls: CALLS, party: PARTY, queue: QUEUE };
const UI = { me: "", room: "g1", draft: "", reply: "", heard: "", rec: "", recording: false, pf: {}, pv: {}, pasted: "", dev: {}, loc: {}, c: {}, net: {}, bat: 0, found: [], mute: false, cam: true, sent: 0, call: "c1", invite: "utopia-live:hub-demo", status: "online" };

// ---- parts shared by the screens
const post = (kind: string, text: J, media: J = "") => ({ op: "append", path: "/messages", item: { room: P("/ui/room"), from: P("/ui/me"), text, replyTo: P("/ui/reply"), kind, media, up: 0, heart: 0 } });
const ME: J[] = [{ op: "if", when: empty("/ui/me"), then: [{ op: "add", path: "/ui/me", value: F("concat", { values: ["Guest ", F("round", { value: F("random", { min: 10, max: 99 }), digits: 0 })] }) }, { op: "append", path: "/people", item: { id: P("/ui/me"), name: P("/ui/me"), status: "online", device: "This device", battery: 80, phone: "", seen: F("today") } }] }];
const afterPost: J[] = [{ op: "add", path: "/ui/draft", value: "" }, { op: "add", path: "/ui/reply", value: "" }, { op: "increment", path: "/ui/sent" }, { op: "native", name: "haptic" }];
const msgRow = (): J[] => flat(
  row("m_row", ["m_av", "m_col"], { align: "start" }), [{ id: "m_av", component: "Avatar", name: P("from"), size: 36 }], col("m_col", ["m_hd", "m_q", "m_t", "m_au", "m_vi", "m_me", "m_rx"], { weight: 1 }),
  text("m_hd", F("concat", { values: [P("from"), " · ", F("formatDate", { value: P("at"), format: "HH:mm" })] }), { variant: "caption" }), text("m_q", fsx("↩ ${replyTo}"), { variant: "caption", visible: has("replyTo") }),
  text("m_t", P("text"), { visible: has("text") }),
  [{ id: "m_au", component: "AudioPlayer", url: P("media"), visible: kindIs("voice") }, { id: "m_vi", component: "Video", url: P("media"), visible: kindIs("video") }, { id: "m_me", component: "Media", url: P("media"), visible: kindIs("media") }],
  row("m_rx", ["m_up", "m_hr", "m_rp", "m_pl", "m_sh"]),
  btn("m_up", fsx("👍 ${up}"), "react_up", {}, { id: P("id"), n: P("up") }), btn("m_hr", fsx("❤ ${heart}"), "react_heart", {}, { id: P("id"), n: P("heart") }),
  btn("m_rp", "Reply", "reply_to", {}, { text: P("text") }), btn("m_pl", "Play", "play_voice", { visible: kindIs("voice") }, { uri: P("media") }),
  btn("m_sh", "Share", "share_media", {}, { uri: P("media") }),
);
const chatScreen = (): J => surface("chat", ["head", "rep", "ml", "cmp", "tools"],
  row("head", ["b_back", "ttl", "b_vo", "b_vi"]), iconBtn("b_back", "arrow-left", "back", "Back"), text("ttl", fsx("# ${/view/room/name}"), { weight: 1 }),
  iconBtn("b_vo", "phone", "call_start", "Voice call", { action: { event: { name: "call_start", context: { kind: "voice" } } } }), iconBtn("b_vi", "video", "call_start", "Video call", { action: { event: { name: "call_start", context: { kind: "video" } } } }),
  row("rep", ["rep_t", "rep_x"], { visible: has("/ui/reply") }), text("rep_t", fsx("Replying to: ${/ui/reply}"), { variant: "caption", weight: 1 }), iconBtn("rep_x", "close", "reply_to", "Cancel reply", { action: { event: { name: "reply_to", context: { text: "" } } } }),
  list("ml", "/view/msgs", "m_row", { weight: 1 }), msgRow(),
  row("cmp", ["c_f", "c_send"]), field("c_f", "Message", "/ui/draft", "shortText", { weight: 1, action: { event: { name: "send" } } }), btn("c_send", "Send", "send", { variant: "primary" }),
  row("tools", ["t_mic", "t_dict", "t_file", "t_vid", "t_loc"]), iconBtn("t_loc", "map-marker", "share_location", "Share location"), iconBtn("t_mic", "microphone", "voice_toggle", "Voice note"), iconBtn("t_dict", "account-voice", "dictate_draft", "Dictate"),
  iconBtn("t_file", "paperclip", "attach_file", "Attach a file"), iconBtn("t_vid", "video-outline", "attach_video", "Attach a video"));
const callScreen = (): J => surface("call", ["head", "who", "st", "ctl", "ans", "alt"],
  row("head", ["b_back", "ttl"]), iconBtn("b_back", "arrow-left", "back", "Back"), text("ttl", "# Call", { weight: 1 }),
  [{ id: "who", component: "Avatar", name: P("/view/call/by"), size: 96 }], text("st", fsx("${/view/call/kind} call · ${/view/call/state}"), { variant: "h3" }),
  row("ctl", ["k_mute", "k_cam", "k_end"]), btn("k_mute", fsx("Mic ${/ui/mute}"), "toggle_mute"), btn("k_cam", fsx("Camera ${/ui/cam}"), "toggle_cam"), btn("k_end", "End call", "call_end", { variant: "primary" }),
  btn("ans", "Answer", "call_answer", { variant: "primary" }), row("alt", ["a_dial", "a_sms", "a_share"]), btn("a_dial", "Dial their phone", "dial"), btn("a_sms", "Text an invite", "sms_invite"), btn("a_share", "Share invite", "copy_invite"));
const peopleTab = (): J[] => flat(
  col("t_ppl", ["pp_h", "pp_l", "pp_b"]), text("pp_h", "People", { variant: "h3" }), list("pp_l", "/people", "pp_r"),
  row("pp_r", ["pp_a", "pp_g", "pp_n", "pp_s", "pp_bat"]), [{ id: "pp_a", component: "Avatar", name: P("name"), size: 32 }, { id: "pp_g", component: "Glyph", name: "circle", size: 12, color: "good" }], text("pp_n", P("name"), { weight: 1 }),
  [{ id: "pp_s", component: "Badge", text: P("status"), tone: "accent" }], text("pp_bat", fsx("${battery}%"), { variant: "caption" }),
  row("pp_b", ["pp_me", "pp_inv", "pp_mod", "pp_paste"]), btn("pp_me", "Update my status", "presence"), btn("pp_inv", "Add a friend", "pick_friend"), btn("pp_paste", "Paste invite", "paste_invite"),
  [{ id: "pp_mod", component: "Modal", trigger: "pp_qb", content: "pp_qc" }], btn("pp_qb", "Invite by QR", "noop"), col("pp_qc", ["pp_qr", "pp_qt"]), [{ id: "pp_qr", component: "QR", value: P("/ui/invite"), size: 200 }], text("pp_qt", P("/ui/invite"), { variant: "caption" }));
const partyTab = (): J[] => flat(
  col("t_party", ["w_h", "w_v", "w_s", "w_c", "w_q", "w_qs", "w_f", "w_m"]), text("w_h", P("/view/party/title"), { variant: "h3" }),
  [{ id: "w_v", component: "Video", url: P("/view/party/url") }], text("w_s", F("concat", { values: [P("/view/party/by"), " is hosting · ", P("/view/party/pos"), "s · ", F("if", { condition: P("/view/party/playing"), then: "playing", else: "paused" })] }), { variant: "caption" }),
  row("w_c", ["w_pp", "w_b", "w_f10", "w_dim"]), btn("w_pp", "Play / Pause", "party_toggle", { variant: "primary" }), btn("w_b", "-10s", "party_seek", {}, { by: -10 }), btn("w_f10", "+10s", "party_seek", {}, { by: 10 }), btn("w_dim", "Cinema light", "party_dim"),
  text("w_q", "Up next", { variant: "caption" }), [{ id: "w_qs", component: "Carousel", data: P("/queue"), titleKey: "name", captionKey: "caption", imageKey: "image", action: { event: { name: "party_load" } } }],
  field("w_f", "Find in the queue", "/ui/draft", "shortText", { action: { event: { name: "party_find" } } }), text("w_m", fsx("${/ui/found}"), { variant: "caption", visible: has("/ui/found") }));
const carTab = (): J[] => flat(
  col("t_car", ["cr_h", "cr_l", "cr_r", "cr_v", "cr_d"]), text("cr_h", "Car mode", { variant: "h3" }), text("cr_l", fsx("Latest: ${/view/latest/from}: ${/view/latest/text}"), { variant: "h3" }),
  btn("cr_r", "Read aloud", "car_read", { variant: "primary", size: "large" }), btn("cr_v", "Reply by voice", "car_reply", { size: "large" }), btn("cr_d", "I'm driving", "car_drive", { size: "large" }));
const chatsTab = (): J[] => flat(
  col("t_chats", ["ch_l", "ch_n"]), list("ch_l", "/rooms", "ch_r"), row("ch_r", ["ch_a", "ch_nm", "ch_u"]), [{ id: "ch_a", component: "Avatar", name: P("name"), size: 40 }], text("ch_nm", P("name"), { weight: 1 }),
  [{ id: "ch_u", component: "Badge", text: fsx("${unread}"), tone: "accent" }], btn("ch_n", "Open the family chat", "open_room", { variant: "primary" }, { id: "g1" }));
// a row tap is the whole row: the Badge and name sit inside the button's event through the list item
const callsTab = (): J[] => flat(
  col("t_calls", ["cl_h", "cl_b", "cl_l"]), text("cl_h", "Calls", { variant: "h3" }), row("cl_b", ["cl_v", "cl_vid"]), btn("cl_v", "Voice call", "call_start", { variant: "primary" }, { kind: "voice" }), btn("cl_vid", "Video call", "call_start", {}, { kind: "video" }),
  list("cl_l", "/calls", "cl_r"), row("cl_r", ["cl_k", "cl_w", "cl_s"]), text("cl_k", P("kind")), text("cl_w", P("by"), { weight: 1 }), [{ id: "cl_s", component: "Badge", text: P("state"), tone: "good" }]);

const actions = (): Record<string, J[]> => ({
  open_room: [{ op: "add", path: "/ui/room", value: ev("id") }, { op: "merge", path: "/rooms", id: ev("id"), with: { unread: 0 } }, { op: "native", name: "badge", args: P("/view/unread") }, { op: "go", screen: "chat" }],
  send: [...ME, { op: "if", when: has("/ui/draft"), then: [post("text", P("/ui/draft")), ...afterPost, { op: "native", name: "notify", args: { title: "Message sent", body: P("/ui/draft") } }] }],
  reply_to: [{ op: "add", path: "/ui/reply", value: ev("text") }],
  react_up: [{ op: "merge", path: "/messages", id: ev("id"), with: { up: F("add", { a: ev("n"), b: 1 }) } }],
  react_heart: [{ op: "merge", path: "/messages", id: ev("id"), with: { heart: F("add", { a: ev("n"), b: 1 }) } }],
  dictate_draft: [{ op: "native", name: "dictate", into: "/ui/heard" }, { op: "if", when: has("/ui/heard"), then: [{ op: "add", path: "/ui/draft", value: P("/ui/heard") }] }],
  attach_file: [...ME, { op: "native", name: "pickFile", into: "/ui/pf" }, { op: "if", when: has("/ui/pf/uri"), then: [post("media", P("/ui/pf/name"), P("/ui/pf/uri")), ...afterPost] }],
  attach_video: [...ME, { op: "native", name: "pickVideo", into: "/ui/pv" }, { op: "if", when: has("/ui/pv"), then: [post("video", "", P("/ui/pv")), ...afterPost] }],
  voice_toggle: [...ME, { op: "native", name: "record", into: "/ui/rec" }, { op: "toggle", path: "/ui/recording" }, { op: "if", when: F("and", { values: [F("not", { value: P("/ui/recording") }), has("/ui/rec"), F("neq", { a: P("/ui/rec"), b: "recording" })] }), then: [post("voice", "", P("/ui/rec")), ...afterPost] }],
  play_voice: [{ op: "native", name: "play", args: { uri: ev("uri") } }],
  share_media: [{ op: "if", when: F("not", { value: F("isEmpty", { value: ev("uri") }) }), then: [{ op: "native", name: "shareFile", args: ev("uri") }] }],
  noop: [],
  paste_invite: [{ op: "native", name: "paste", into: "/ui/pasted" }, { op: "if", when: has("/ui/pasted"), then: [{ op: "add", path: "/ui/invite", value: P("/ui/pasted") }, { op: "toast", message: "Invite pasted" }] }],
  sms_invite: [{ op: "native", name: "sms", args: { phone: P("/view/phone"), text: P("/ui/invite") } }],
  share_location: [...ME, { op: "native", name: "location", into: "/ui/loc" }, { op: "if", when: has("/ui/loc/lat"), then: [post("text", fsx("📍 ${/ui/loc/lat}, ${/ui/loc/lng}")), ...afterPost] }],
  copy_invite: [{ op: "native", name: "clipboard", args: P("/ui/invite") }, { op: "toast", message: "Invite copied" }],
  pick_friend: [{ op: "native", name: "pickContact", into: "/ui/c" }, { op: "if", when: has("/ui/c/name"), then: [{ op: "append", path: "/people", item: { name: P("/ui/c/name"), status: "away", device: "", battery: 0, phone: P("/ui/c/phone"), seen: F("today") } }] }],
  presence: [...ME, { op: "native", name: "network", into: "/ui/net" }, { op: "native", name: "battery", into: "/ui/bat" }, { op: "native", name: "device", into: "/ui/dev" }, { op: "merge", path: "/people", id: P("/ui/me"), with: { device: F("if", { condition: has("/ui/dev/model"), then: P("/ui/dev/model"), else: "This device" }), status: F("if", { condition: F("eq", { a: P("/ui/net/online"), b: false }), then: "away", else: P("/ui/status") }), battery: F("if", { condition: has("/ui/bat"), then: P("/ui/bat"), else: 80 }), seen: F("today") } }, { op: "toast", message: "Status updated" }],
  call_start: [...ME, { op: "add", path: "/ui/call", value: F("uid", {}) }, { op: "append", path: "/calls", item: { id: P("/ui/call"), room: P("/ui/room"), kind: ev("kind"), state: "ringing", by: P("/ui/me"), at: F("now") } }, { op: "go", screen: "call" }],
  call_answer: [{ op: "merge", path: "/calls", id: P("/ui/call"), with: { state: "active" } }],
  call_end: [{ op: "merge", path: "/calls", id: P("/ui/call"), with: { state: "ended" } }, { op: "go", screen: "chat" }],
  toggle_mute: [{ op: "toggle", path: "/ui/mute" }], toggle_cam: [{ op: "toggle", path: "/ui/cam" }],
  dial: [{ op: "native", name: "call", args: P("/view/phone") }],
  party_toggle: [{ op: "merge", path: "/party", id: "w1", with: { playing: F("not", { value: P("/view/party/playing") }), upd: F("now") } }],
  party_seek: [{ op: "merge", path: "/party", id: "w1", with: { pos: F("if", { condition: F("lt", { a: F("add", { a: P("/view/party/pos"), b: ev("by") }), b: 0 }), then: 0, else: F("add", { a: P("/view/party/pos"), b: ev("by") }) }), upd: F("now") } }],
  party_load: [{ op: "merge", path: "/party", id: "w1", with: { url: ev("url"), title: ev("name"), pos: 0, playing: false, upd: F("now") } }],
  party_find: [{ op: "native", name: "mediaSearch", args: { query: P("/ui/draft"), items: P("/queue"), limit: 3 }, into: "/ui/found" }],
  party_dim: [{ op: "native", name: "brightness", args: 20 }],
  car_read: [{ op: "native", name: "speak", args: P("/view/latest/text") }],
  car_reply: [...ME, { op: "native", name: "dictate", into: "/ui/heard" }, { op: "if", when: has("/ui/heard"), then: [post("text", P("/ui/heard")), { op: "add", path: "/ui/heard", value: "" }, { op: "toast", message: "Sent by voice" }] }],
  car_drive: [...ME, { op: "merge", path: "/people", id: P("/ui/me"), with: { status: "driving" } }, { op: "toast", message: "Replies are read aloud while you drive" }],
  on_game_ended: [{ op: "append", path: "/messages", item: { room: "g1", from: "Game", text: "The party game just finished", replyTo: "", kind: "text", media: "", up: 0, heart: 0 } }],
});
const computed = (): Record<string, J> => ({
  "/view/msgs": F("filter", { list: P("/messages"), where: { room: P("/ui/room") } }),
  "/view/room": F("first", { value: F("filter", { list: P("/rooms"), where: { id: P("/ui/room") } }) }),
  "/view/latest": F("first", { value: F("sort", { list: P("/messages"), by: "at", desc: true }) }),
  "/view/unread": F("sum", { list: P("/rooms"), field: "unread" }),
  "/view/online": F("count", { list: P("/people"), where: { status: "online" } }),
  "/view/party": F("first", { value: P("/party") }),
  "/view/call": F("first", { value: F("filter", { list: P("/calls"), where: { id: P("/ui/call") } }) }),
  "/view/phone": F("first", { value: F("pluck", { list: F("filter", { list: P("/people"), where: { name: P("/view/call/by") } }), field: "phone" }) }),
});

const tabs = [{ title: "Chats", child: "t_chats" }, { title: "Calls", child: "t_calls" }, { title: "Party", child: "t_party" }, { title: "Car", child: "t_car" }, { title: "People", child: "t_ppl" }];
const hub = (): J => {
  const home = surface("home", ["tabs"], [{ id: "tabs", component: "Tabs", tabs }], chatsTab(), callsTab(), partyTab(), carTab(), peopleTab());
  home.createSurface.dataModel = { ...structuredClone(SEED), ui: structuredClone(UI) };
  return {
    $schema: schemaUrl(), spec: "2", name: "Live Hub", description: "Chat with groups, replies, reactions and voice notes; calls; watch parties in sync; read-aloud and voice reply for the car; who is online.", messages: [home, chatScreen(), callScreen()],
    utopia: {
      id: "live-hub", icon: "forum-outline", color: "#0ea5e9", category: "Social", permissions: { grants: GRANTS },
      data: { shares: ["messages", "people", "calls", "party", "queue"], computed: computed(), schema: { type: "object", properties: schemaOf() } },
      actions: actions(), triggers: { events: ["party-game.ended"] }, keys: { "mod+Enter": { action: "send", label: "Send message" }, "mod+shift+m": { action: "toggle_mute", label: "Mute or unmute" } },
      widget: [{ label: "Unread", value: "/view/unread" }, { label: "Online", value: "/view/online" }],
    },
  };
};

export function liveHubFamily(base: J): Record<string, J> {
  const out: Record<string, J> = {}, keep = ["people", "rooms", "messages"];
  out["live-hub-simple"] = member(base, {
    id: "live-hub-simple", name: "Live Hub Simple", description: "One chat, one big Send button.", icon: "message-text-outline", category: "Social", lists: keep, grants: [], shares: ["messages"],
    ui: { ui: { me: "", room: "g1", draft: "", reply: "", sent: 0 } }, computed: { "/view/msgs": computed()["/view/msgs"] },
    surfaces: [surface("home", ["h", "ml", "c_f", "c_send"], text("h", "# Family"), list("ml", "/view/msgs", "m_row", { weight: 1 }), row("m_row", ["m_f", "m_t"]), text("m_f", P("from"), { variant: "caption" }), text("m_t", P("text"), { weight: 1 }),
      field("c_f", "Message", "/ui/draft", "shortText", { action: { event: { name: "send" } } }), btn("c_send", "Send", "send", { variant: "primary", size: "large" }))],
    actions: { send: actions().send.map((s) => ({ ...s, then: (s.then as J[]).filter((x) => x.name !== "notify") })) },
  });
  out["live-hub-pro"] = member(base, {
    id: "live-hub-pro", name: "Live Hub Pro", description: "Replies, reactions and voice notes, all rooms, and who is online.", icon: "forum", category: "Social", lists: keep, grants: ["notifications", "microphone", "share"], shares: ["messages", "people"],
    ui: { ui: { ...UI } }, computed: { "/view/msgs": computed()["/view/msgs"], "/view/room": computed()["/view/room"] },
    surfaces: [surface("home", ["h", "rl", "ml", "c_f", "c_send"], text("h", fsx("# ${/view/room/name}")), list("rl", "/rooms", "r_r", { weight: 0 }), row("r_r", ["r_n", "r_u"]), btn("r_n", "Open", "open_room", {}, { id: P("id") }), text("r_u", fsx("${name} · ${unread}")),
      list("ml", "/view/msgs", "m_row", { weight: 1 }), msgRow(), field("c_f", "Message", "/ui/draft", "shortText", { action: { event: { name: "send" } } }), btn("c_send", "Send", "send", { variant: "primary" }), iconBtn("t_mic", "microphone", "voice_toggle", "Voice note"))],
    actions: { ...Object.fromEntries(["send", "reply_to", "react_up", "react_heart", "play_voice", "share_media", "voice_toggle"].map((k) => [k, actions()[k]])), open_room: [{ op: "add", path: "/ui/room", value: ev("id") }] },
  });
  out["live-hub-ai"] = member(base, {
    id: "live-hub-ai", name: "Live Hub Assistant", description: "Ask what you missed in the chat; it answers from the messages.", icon: "creation", category: "Social", lists: keep, grants: ["ai"], ui: { ui: { q: "", answer: "" } },
    surfaces: [surface("home", ["h", "q", "go", "ans"], text("h", "# What did I miss?"), field("q", "Ask about the chats", "/ui/q", "longText"), btn("go", "Ask", "ask", { variant: "primary" }), text("ans", P("/ui/answer")))],
    actions: { ask: [{ op: "ask", prompt: F("formatString", { value: "Answer briefly from the chat messages in this app: ${/ui/q}" }), into: "/ui/answer" }] },
  });
  out["live-hub-glance"] = member(base, {
    id: "live-hub-glance", name: "Live Hub Glance", description: "Unread and who is online, on the home screen, the watch and the car.", icon: "watch-variant", category: "Social", lists: keep, grants: [],
    computed: { "/view/unread": computed()["/view/unread"], "/view/online": computed()["/view/online"], "/view/latest": computed()["/view/latest"] },
    widget: [{ label: "Unread", value: "/view/unread" }, { label: "Online", value: "/view/online" }],
    surfaces: [surface("home", ["g_h", "g_s", "g_l", "g_r"], text("g_h", "# Unread"), stat("g_s", "Unread", P("/view/unread")), text("g_l", fsx("${/view/latest/from}: ${/view/latest/text}")), btn("g_r", "Read aloud", "read", { variant: "primary", size: "large" }))],
    actions: { read: [{ op: "native", name: "speak", args: P("/view/latest/text") }] },
  });
  out["live-hub-shared"] = member(base, {
    id: "live-hub-shared", name: "Live Hub Together", description: "Invite friends to a room: messages and who is online are shared live.", icon: "account-group-outline", category: "Social", lists: ["people", "messages", "rooms"], grants: ["contacts"], shares: ["messages", "people"],
    ui: { ui: { me: "", room: "g1", draft: "", reply: "", sent: 0, invite: UI.invite, c: {} } }, computed: { "/view/msgs": computed()["/view/msgs"] },
    surfaces: [surface("home", ["h", "ml", "c_f", "bar"], text("h", "# Together"), list("ml", "/view/msgs", "m_row", { weight: 1 }), row("m_row", ["m_f", "m_t"]), text("m_f", P("from"), { variant: "caption" }), text("m_t", P("text"), { weight: 1 }),
      field("c_f", "Message", "/ui/draft", "shortText", { action: { event: { name: "send" } } }), row("bar", ["b_s", "b_i", "b_c"]), btn("b_s", "Send", "send", { variant: "primary" }), btn("b_i", "Invite", "invite"), btn("b_c", "Add a friend", "pick_friend"))],
    actions: { send: actions().send.map((s) => ({ ...s, then: (s.then as J[]).filter((x) => x.name !== "notify") })), invite: [{ op: "native", name: "invite" }], pick_friend: actions().pick_friend },
  });
  return out;
}

// ---- demo tracks (spec/v3/demo.schema.json), played over the real app
const cap = (text: string): J => ({ do: "caption", text }), tap = (label: string): J => ({ do: "tap", target: { label } }), hi = (label: string): J => ({ do: "highlight", target: { label } });
const tracks = (members: Record<string, J>): Record<string, { title: string; steps: J[] }> => ({
  "live-hub": { title: "Live Hub tour", steps: [
    cap("Live Hub: chat, calls, watch parties and the car, all shared live."), hi("Chats"), tap("Open the family chat"), cap("Reply, react and send voice notes."), hi("Send"),
    { do: "open", screen: "home" }, tap("Calls"), cap("Start a voice or video call; the other phone rings."), hi("Voice call"),
    tap("Party"), cap("A watch party: the host's play, pause and seek reach everyone."), hi("Play / Pause"),
    tap("Car"), cap("In the car: read the latest message aloud, reply by voice."), hi("Read aloud"), tap("People"), cap("Who is online, and their battery."), hi("Update my status"),
  ] },
  ...Object.fromEntries(Object.entries(members).map(([id, a]) => [id, { title: `${a.name} tour`, steps: [cap(`${a.name}: ${a.description}`), cap("Everything here is the same chat data as Live Hub.")] }])),
});

if (process.argv[1]?.endsWith("showcase-livehub.mts")) {
  const base = hub(), members = liveHubFamily(base);
  save("live-hub", base);
  for (const [id, app] of Object.entries(members)) save(id, app);
  mkdirSync("apps/demos", { recursive: true });
  for (const [id, t] of Object.entries(tracks(members))) writeFileSync(`apps/demos/${id}.demo.json`, JSON.stringify({ version: 1, title: t.title, steps: t.steps }, null, 1) + "\n");
  console.log(`wrote ${1 + Object.keys(members).length} apps`);
}
