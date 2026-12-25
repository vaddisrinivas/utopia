// @no-shell
// Which XR buttons show where, the AR failure sentence, and that the phone's in-app AR (ARScene) and the 3D scene read a node list the same way
import { describe, expect, it } from "vitest";
import { AR_NEEDS_SERVICES, parseNodes, parseScene, roomView, vrButtonFor } from "@utopia/blocks/scene3d";

const UA = {
  pixel: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36",
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  quest: "Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/33.0 Chrome/126.0 VR Safari/537.36",
  questAndroid: "Mozilla/5.0 (Linux; Android 12; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/33.0 Chrome/126.0 VR Safari/537.36",
  desktop: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36",
};
describe("Enter VR is only offered where a headset can be", () => {
  it("hides on ordinary phones and tablets", () => { expect(vrButtonFor(UA.pixel)).toBe(false); expect(vrButtonFor(UA.iphone)).toBe(false); });
  it("shows in headset browsers and on computers", () => { for (const u of [UA.quest, UA.questAndroid, UA.desktop]) expect(vrButtonFor(u)).toBe(true); });
});
it("the AR failure says what to install", () => expect(AR_NEEDS_SERVICES).toMatch(/Google Play Services for AR.*Play Store/));
describe("native ARScene and web Scene3D read one format", () => {
  const nodes = [{ id: "a", kind: "box", size: [0.5, 0.2, 0.3], position: [0, 0.1, 0] }, { id: "m", kind: "model", src: "https://h.example/a.glb", usdz: "https://h.example/a.usdz", size: 1 }];
  it("same nodes, in metres, either way", () => expect(parseScene({ nodes }, { accent: "#fff", bg: "#000" }).nodes.slice(0, 1).map((n) => [n.id, n.position])).toEqual(parseNodes(nodes).slice(0, 1).map((n) => [n.id, n.position])));
  it("a model offers the glb to Android's viewer and the usdz to iPhone's", () => {
    const n = parseNodes(nodes);
    expect(roomView(n, "ios", ["h.example"])).toEqual({ url: "https://h.example/a.usdz" });
    expect(roomView(n, "android", ["h.example"])).toMatchObject({ url: expect.stringContaining(encodeURIComponent("https://h.example/a.glb")) });
  });
  it("a phone without AR gets a sentence, not an exception", () => expect(roomView(parseNodes([nodes[0]]), "android", [])).toHaveProperty("note"));
});
