// The chat engine loads lazily (src/shell/sys/chat.ts): one failed import must not stay cached.
const imports = vi.hoisted(() => ({ n: 0 }));
vi.mock("@utopia/device/chat", () => {
  if (++imports.n === 1) throw new Error("chunk failed");
  return { open: vi.fn(), view: () => ({}) };
});
vi.mock("../src/shell/capabilities", () => ({ ops: vi.fn(), provide: vi.fn(), system: vi.fn() }));

it("a failed import is retried by the next call", async () => {
  const { provide } = await import("../src/shell/capabilities");
  await import("../src/shell/sys/chat");
  const warm = (vi.mocked(provide).mock.calls[0][3] as { warm: (p?: { q?: string }) => Promise<unknown> }).warm;
  await expect(warm()).rejects.toThrow();
  await expect(warm()).resolves.toBeUndefined();
  expect(imports.n).toBe(2);
});
