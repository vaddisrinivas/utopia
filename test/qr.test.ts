// @no-shell
import { qrCollector } from "@utopia/blocks/qr";

it("a scanned code is the whole text, however long", () => {
  const text = "x".repeat(500) + "y".repeat(3000) + "z";
  expect(qrCollector()("hello").done).toBe("hello");
  expect(qrCollector()(text)).toEqual({ done: text, have: 1, of: 1 });
});
