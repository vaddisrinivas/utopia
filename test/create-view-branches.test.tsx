// @vitest-environment jsdom
// What the create screen is told to show, state by state: templates, the gate, the chatbot path, the confirm screen and the conversation.
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({}) }));
const app = (id: string, name: string) => ({ name, description: "About " + name, utopia: { v: 1, id }, url: `apps/${id}.utopia.json` });
vi.stubGlobal("fetch", async (u: string) => new Response(JSON.stringify({ apps: u.includes("games") ? [] : [app("book-notes", "Book notes")] })));

const next = vi.hoisted(() => ({ run: null as null | ((o: any, status: (s: string) => void) => Promise<unknown>) }));
vi.mock("@utopia/ai/ai", async (o) => ({ ...(await o<object>()), generate: (_ai: unknown, _d: string, _b: unknown, status: (s: string) => void, opts: unknown) => next.run!(opts, status) }));
vi.mock("@utopia/ai/selfcheck", () => ({ probeNotes: async () => [] }));
const { library } = await import("@utopia/device/device");
const { create } = await import("../src/shell/sys/create");
const { Talk } = await import("@utopia/ai/ai");

const view = () => create.state!() as Record<string, any>;
const op = (n: string, a: Record<string, unknown> = {}) => create.ops![n](a, {});
const pkg = (id: string, name: string) => ({ name, description: "", messages: [], utopia: { v: 1, id } }) as never;

it("templates, a family, and the path with no key", async () => {
  vi.spyOn(library, "ai").mockReturnValue(null as never);
  create.reset!({});
  await create.warm!();
  expect(view()).toMatchSnapshot("templates");
  await op("family", { id: "notes" });
  expect(view()).toMatchSnapshot("family");
  await op("family", {});
  await op("blank");
  expect(view()).toMatchSnapshot("no key, blank");
  await op("check", { reply: "I can't help with that" });
  expect(view()).toMatchSnapshot("a reply with no app");
  await op("chatbot", { on: true });
  await op("check", { reply: JSON.stringify({ name: "Pasted", utopia: { id: "p" } }) });
  expect(view()).toMatchSnapshot("a broken app pasted");
});

it("the conversation: asking, a question back, an error, a draft, a change, and the confirm screen", async () => {
  vi.spyOn(library, "ai").mockReturnValue({ name: "fake" } as never);
  create.reset!({ d: "a plant log" });
  expect(view()).toMatchSnapshot("start");
  let finish!: (v: unknown) => void;
  next.run = (_o, status) => { status("Imagining…"); return new Promise((r) => (finish = r)); };
  const sent = op("send", { text: "a plant log" });
  await vi.waitFor(() => expect(finish).toBeDefined());
  expect(view()).toMatchSnapshot("working");
  finish(pkg("plants", "Plants"));
  await sent;
  expect(view()).toMatchSnapshot("draft");
  next.run = async () => { throw new Talk("Which one?", ["indoor or out?"], [{ name: "A", tradeoff: "small" }], true); };
  await op("send", { text: "more" });
  expect(view()).toMatchSnapshot("question");
  next.run = async () => { throw new Error("no luck"); };
  await op("send", { text: "again" });
  expect(view()).toMatchSnapshot("error");
  library.install(pkg("mine", "Mine"));
  create.reset!({ base: "mine" });
  expect(view()).toMatchSnapshot("changing an app");
  next.run = async () => pkg("mine", "Mine too");
  await op("send", { text: "rename" });
  expect(view()).toMatchSnapshot("a change to approve");
  create.reset!({ d: "x" });
  const spec = { family: "notes", color: "#000", name: "Plants", icon: "leaf", noun: "plant", fields: [{ key: "title", label: "Title", type: "text" }] };
  next.run = async (o) => { await o.confirm(spec); return pkg("plants", "Plants"); };
  const asked = op("send", { text: "plants" });
  await vi.waitFor(() => expect(view().confirm).toHaveLength(1), 30_000);
  expect(view()).toMatchSnapshot("confirm");
  await op("confirmDone", { ok: false });
  await asked;
});
