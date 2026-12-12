// WebXR emulation for Playwright (Meta's IWER runtime + @iwer/sem rooms), installed before any page script runs.
// "quest": a Quest 3 (immersive-vr and immersive-ar). "phone": an Android Chrome phone (immersive-ar only, with hit-test and dom-overlay).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { BrowserContext, Page } from "playwright";

const need = createRequire(import.meta.url);
const lib = (p: string) => readFileSync(need.resolve(p), "utf8");
export type Profile = "quest" | "phone";
/** Chromium flags that give headless a WebGL2 context. */
export const GL_ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"];

/** Installs IWER on every page of `ctx`; `window.__xr` is the device. */
export async function emulateXr(ctx: BrowserContext, profile: Profile, room = "living_room", noHitTest = false) {
  await ctx.addInitScript({ content: lib("iwer/build/iwer.min.js") });
  await ctx.addInitScript({ content: lib("@iwer/sem/build/iwer-sem.min.js") });
  await ctx.addInitScript({
    content: `(() => {
      window.__name = (f) => f; // tsx wraps named functions in page.evaluate callbacks
      const base = IWER.metaQuest3;
      const cfg = ${JSON.stringify(profile)} === "phone"
        ? { ...base, name: "Pixel (emulated)", supportedSessionModes: ["inline", "immersive-ar"], supportedFeatures: [...base.supportedFeatures.filter((f) => !(${noHitTest} && f === "hit-test")), "dom-overlay"] }
        : base;
      const dev = new IWER.XRDevice(cfg);
      dev.installRuntime({ forceInstall: true }); // a secure page has Chromium's own navigator.xr, which says "unsupported"; IWER skips installing unless forced
      dev.installSEM(IWER_SEM.SyntheticEnvironmentModule);
      window.__xr = dev;
      dev.sem.loadDefaultEnvironment(${JSON.stringify(room)});
      if (${noHitTest}) XRSession.prototype.requestHitTestSource = () => Promise.reject(new DOMException("hit-test isn't enabled", "NotSupportedError")); // a phone without it
      // IWER's XRWebGLLayer has no framebuffer (it draws to the canvas); three's WebGL2 backend keys a WeakMap on it, which throws for null on every XR frame. A real device has a framebuffer.
      const ws = WeakMap.prototype.set; WeakMap.prototype.set = function (k, v) { return k == null ? this : ws.call(this, k, v); };
      // the live session and its mode, for the checks
      const rs = XRSystem.prototype.requestSession;
      XRSystem.prototype.requestSession = function (m, o) { return rs.call(this, m, o).then((s) => { s.__mode = m; window.__xrSession = s; s.addEventListener("end", () => { if (window.__xrSession === s) window.__xrSession = null; }); return s; }); };
      // count the animation frames an XR session delivers
      window.__xrFrames = 0;
      const old = XRSession.prototype.requestAnimationFrame;
      XRSession.prototype.requestAnimationFrame = function (cb) { return old.call(this, (t, f) => { window.__xrFrames++; cb(t, f); }); };
    })()`,
  });
}
/** Frames an XR session has delivered so far. */
export const frames = (p: Page) => p.evaluate(() => (window as unknown as { __xrFrames: number }).__xrFrames);
