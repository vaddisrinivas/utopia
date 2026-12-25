// @no-shell
import { describe, expect, it } from "vitest";
import { localFileIn } from "@utopia/runtime/onebox";

// ADR 0106 E: /open?url= takes an app file from this machine only.
describe("localFileIn", () => {
  it("accepts localhost, 127.0.0.1 and [::1] files", () => {
    expect(localFileIn("http://localhost:8081/open?url=http%3A%2F%2Flocalhost%3A9000%2Fa.utopia.json")).toBe("http://localhost:9000/a.utopia.json");
    expect(localFileIn("http://localhost:8081/open?url=http%3A%2F%2F127.0.0.1%3A9000%2Fa.json")).toBe("http://127.0.0.1:9000/a.json");
    expect(localFileIn("http://localhost:8081/open?url=http%3A%2F%2F%5B%3A%3A1%5D%3A9000%2Fa.json")).toBe("http://[::1]:9000/a.json");
  });
  it("ignores other hosts, other schemes, no url and non-URLs", () => {
    expect(localFileIn("http://localhost:8081/open?url=https%3A%2F%2Fevil.example%2Fa.json")).toBeUndefined();
    expect(localFileIn("http://localhost:8081/open?url=http%3A%2F%2Flocalhost.evil.example%2Fa.json")).toBeUndefined();
    expect(localFileIn("http://localhost:8081/open?url=file%3A%2F%2F%2Fetc%2Fpasswd")).toBeUndefined();
    expect(localFileIn("http://localhost:8081/open#zABC")).toBeUndefined();
    expect(localFileIn("not a url")).toBeUndefined();
  });
});
