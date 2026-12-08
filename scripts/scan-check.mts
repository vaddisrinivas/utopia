// Scanning in a real browser: tsx scripts/scan-check.mts [url=http://localhost:8094]
// A fake camera shows a QR code; Business Card's Scan button reads it through the in-page sheet, once with the browser's own
// BarcodeDetector and once with it removed (the bundled polyfill's wasm, the CDN blocked, under the page's content policy).
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import QRCode from "qrcode";

const url = process.argv[2] ?? "http://localhost:8094";
const out = "review/scan";
mkdirSync(out, { recursive: true });
const code = "UTOPIA-SCAN-CHECK-42";

// The fake camera's clip: a Y4M (raw YUV 4:2:0) of the code, black on white, a few identical frames.
const { modules } = QRCode.create(code, { errorCorrectionLevel: "M" }), n = modules.size, W = 640, H = 480, cell = Math.floor(400 / (n + 8));
const y = Buffer.alloc(W * H, 235), x0 = (W - n * cell) >> 1, y0 = (H - n * cell) >> 1;
for (let r = 0; r < n * cell; r++) for (let c = 0; c < n * cell; c++) if (modules.get(Math.floor(r / cell), Math.floor(c / cell))) y[(y0 + r) * W + x0 + c] = 16;
const frame = Buffer.concat([Buffer.from("FRAME\n"), y, Buffer.alloc(W * H / 2, 128)]);
const clip = resolve(out, "qr.y4m");
writeFileSync(clip, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), ...Array(10).fill(frame)]));

const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${clip}`] });
const ok: string[] = [], bad: string[] = [], errors: string[] = [];
const expect = (name: string, pass: boolean) => (pass ? ok : bad).push(name);

for (const native of [true, false]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark", permissions: ["camera"], serviceWorkers: "block" });
  if (!native) await ctx.addInitScript({ content: "delete window.BarcodeDetector" });
  const cdn: string[] = [], wasm: string[] = [];
  await ctx.route(/jsdelivr|unpkg|cdn/, (r) => (cdn.push(r.request().url()), r.abort()));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && /Content Security Policy|wasm/i.test(m.text()) && errors.push(m.text()));
  page.on("request", (r) => r.url().endsWith(".wasm") && wasm.push(r.url()));
  await page.goto(`${url}/app/business-card`, { waitUntil: "networkidle" });
  const has = await page.evaluate(() => "BarcodeDetector" in window);
  const how = native ? "native BarcodeDetector" : "polyfill";
  if (native && !has) console.log("  (this Chromium has no BarcodeDetector of its own: the first run also uses the polyfill)");
  const allow = page.getByRole("button", { name: "Allow & open" });
  if (await allow.isVisible()) await allow.click();
  await page.getByRole("button", { name: "Scan a card's QR code" }).click();
  const got = await page.getByText(code).waitFor({ timeout: 20000 }).then(() => true, () => false);
  await page.screenshot({ path: `${out}/${native ? "1-native" : "2-polyfill"}.png` });
  expect(`${how}: the code lands in the form`, got);
  expect(`${how}: the camera sheet closed after the scan`, !(await page.getByText("Point the camera at a QR code").isVisible()));
  expect(`${how}: nothing fetched from a CDN`, !cdn.length);
  if (!native || !has) expect(`${how}: the wasm came from this site`, wasm.length > 0 && wasm.every((u) => u.startsWith(url)));
  await ctx.close();
}
expect("no page errors", !errors.length);

await browser.close();
ok.forEach((n) => console.log(`  ✓ ${n}`));
bad.forEach((n) => console.log(`  ✗ ${n}`));
errors.forEach((e) => console.log(`  page error: ${e}`));
console.log(`${ok.length}/${ok.length + bad.length} passed`);
process.exit(bad.length ? 1 : 0);
