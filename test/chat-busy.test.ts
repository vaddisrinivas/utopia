// A message sent while an answer is still coming is not taken: the words go back to the box, never dropped.
// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

vi.doMock("expo-router", () => ({ router: {} }));
vi.doMock("expo-local-authentication", () => ({}));
vi.doMock("@utopia/ai/agent", async (o) => ({ ...(await o<object>()), assistant: () => ({}) }));
vi.doMock("ai", async (o) => ({ ...(await o<object>()), DirectChatTransport: class { sendMessages() { return new Promise(() => {}); } } }));
const chat = await import("@utopia/device/chat");
await import("../src/shell/sys/chat");
(await import("@utopia/util/nativePort")).setNative((async () => "said while busy") as never);
const { scope } = await import("../src/shell/capabilities");

describe("a second message while the first is answering", () => {
  it("comes back to the box, typed or dictated", async () => {
    const sys = scope(["chat", "chat.send", "chat.dictate"], true);
    chat.open();
    void chat.send("first");
    await vi.waitFor(() => expect(chat.view().thinking.length).toBe(1));
    expect(await sys.run("chat.send", { text: "second" })).toBe("second");
    expect(await sys.run("chat.dictate", {})).toBe("said while busy");
  });
});
