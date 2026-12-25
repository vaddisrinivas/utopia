import { expect, it } from "vitest";
import { until } from "../packages/native/until";

it("a device call still answers when stopping the sensor fails, and the failure is not hidden", async () => {
  let thrown: unknown;
  const heard = await until("notes", "dictate", null, 1000, () => "late", (done) => {
    setTimeout(() => { try { done("buy milk"); } catch (e) { thrown = e; } });
    return () => { throw new Error("stop failed"); };
  });
  await new Promise((r) => setTimeout(r));
  expect(heard).toBe("buy milk");
  expect((thrown as Error).message).toBe("stop failed");
}, 3000);
