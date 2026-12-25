// @vitest-environment jsdom
// Create's templates don't depend on whether the built-in tools (their own chunk) registered before the screen opened.
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({}) }));
const app = (id: string, name: string) => ({ name, description: "", utopia: { v: 1, id }, url: `apps/${id}.utopia.json` });
vi.stubGlobal("fetch", async (u: string) => new Response(JSON.stringify({ apps: u.includes("games") ? [] : [app("book-notes", "Book notes")] })));

const slow = vi.hoisted(() => ({ done: null as null | ((app: unknown) => void) }));
vi.mock("@utopia/ai/ai", async (o) => ({ ...(await o<object>()), generate: () => new Promise((r) => { slow.done = r; }) }));
const { library } = await import("@utopia/device/device");
const { create } = await import("../src/shell/sys/create");
const { registerTools } = await import("@utopia/runtime/toolhost");

it("lists the same families, in the same order, when the tools register after the screen opened", async () => {
  const families = () => (create.state!() as { templates: { families: { id: string }[] }[] }).templates[0].families.map((f) => f.id);
  await create.warm!();
  registerTools({ apps: () => [app("tool-checklist", "Checklist") as never], group: () => undefined, run: () => null });
  expect(families()).toEqual(["tasks", "notes"]);
});

it("a late answer never lands in the conversation started after it (AI-9)", async () => {
  vi.spyOn(library, "ai").mockReturnValue({ name: "fake" } as never);
  const pkg = (id: string, name: string) => ({ name, description: "", messages: [], utopia: { v: 1, id } }) as never;
  library.install(pkg("mine", "Mine"));
  type Talk = { talk: { diff: unknown[]; status: unknown[]; install: { label: string }[]; preview: { app: string }[] }[] };
  const talk = () => (create.state!() as Talk).talk[0];
  create.reset!({ d: "a plant log" });
  const sent = create.ops!.send({ text: "a plant log" }, {});
  await vi.waitFor(() => expect(slow.done).not.toBeNull());
  create.reset!({ base: "mine" });
  slow.done!(pkg("plants", "Plants"));
  await sent;
  expect(JSON.parse(talk().preview[0].app)).toMatchObject({ name: "Mine" });
  expect(talk().diff).toEqual([]);
});
