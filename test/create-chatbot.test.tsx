// @vitest-environment jsdom
// Create without a key: copy the prompt, paste a chatbot's reply, see problems or preview, install. No network.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SYSTEM, userPrompt } from "../src/utopia/prompt";

const copied: string[] = [];
vi.doMock("expo-clipboard", () => ({ setStringAsync: async (t: string) => void copied.push(t) }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const fetchCalls: unknown[] = [];
beforeEach(() => {
  copied.length = 0;
  fetchCalls.length = 0;
  vi.stubGlobal("fetch", (...a: unknown[]) => { fetchCalls.push(a); throw new Error("no network in the no-key path"); });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const { Chatbot } = await import("../src/shell/create/Chatbot");
const { parseReply } = await import("../src/shell/create/reply");
const { Toasts } = await import("../src/renderer/ui");
const habits = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"));

const setup = () => {
  const onInstall = vi.fn();
  render(<><Chatbot onInstall={onInstall} /><Toasts /></>);
  return onInstall;
};
const paste = (text: string) => {
  fireEvent.change(screen.getByLabelText("The chatbot's reply"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Check reply" }));
};

describe("Create with any chatbot", () => {
  it("Copy prompt copies the same text the AI path sends", async () => {
    setup();
    fireEvent.change(screen.getByLabelText("Your idea"), { target: { value: "plant reminders" } });
    fireEvent.click(screen.getByRole("button", { name: "Copy prompt" }));
    await waitFor(() => expect(copied).toHaveLength(1));
    expect(copied[0]).toContain(SYSTEM);
    expect(copied[0]).toContain(userPrompt("plant reminders"));
    await screen.findByText(/Prompt copied/);
  });

  it("a good paste, with prose and a code fence around it, previews and installs", async () => {
    const onInstall = setup();
    paste("Sure! Here is your app:\n```json\n" + JSON.stringify(habits) + "\n```\nHope it helps {really}.");
    const install = await screen.findByRole("button", { name: `Install ${habits.name}` });
    fireEvent.click(install);
    expect(onInstall).toHaveBeenCalledOnce();
    expect(onInstall.mock.calls[0][0].utopia.id).toBe(habits.utopia.id);
  });

  it("a paste with problems lists them, blocks install, and the fix request carries them", async () => {
    setup();
    const broken = { ...habits, messages: [] };
    const { errors } = parseReply(JSON.stringify(broken));
    expect(errors.length).toBeGreaterThan(0);
    paste(JSON.stringify(broken));
    await screen.findByText(/can't be installed yet/);
    expect(screen.queryByRole("button", { name: /^Install/ })).toBeNull();
    for (const e of errors) expect(screen.getByText(`• ${e}`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy fix request" }));
    await waitFor(() => expect(copied).toHaveLength(1));
    for (const e of errors) expect(copied[0]).toContain(e);
    expect(copied[0]).toContain("Fix every problem");
  });

  it("prose with no JSON gets a plain message", async () => {
    setup();
    paste("I can't do that, sorry.");
    await screen.findByText(/No app found in that reply/);
    expect(screen.queryByRole("button", { name: "Copy fix request" })).toBeNull();
  });

  it("cut-off JSON gets a plain message", () => {
    expect(parseReply('```json\n{"name": "x", \n```').message).toMatch(/cut off or has a typo/);
  });

  it("makes no network call", () => {
    setup();
    paste("```json\n" + JSON.stringify(habits) + "\n```");
    paste("no json");
    expect(fetchCalls).toEqual([]);
  });
});
