// A message that could not be answered for want of an AI comes with the button to set one up, not only the words.
// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

vi.doMock("expo-router", () => ({ router: {} }));
vi.doMock("@utopia/ai/agent", async (o) => ({ ...(await o<object>()), assistant: () => (broken ? null : {}) }));
let broken = false;
const chat = await import("@utopia/device/chat");

describe("chat without a working AI", () => {
  it("shows the set-up button under the error", async () => {
    chat.open();
    expect(chat.view().noKey).toEqual([]);
    broken = true;
    await chat.send("add oat milk");
    broken = false; // the device still claims a model that does not work
    expect(chat.view().error.length).toBe(1);
    expect(chat.view().noKey.length).toBe(1);
  });
});
