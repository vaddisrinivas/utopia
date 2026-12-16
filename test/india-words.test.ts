// IN1: every word the India apps show is in the Indian languages' tables (te, hi, mr, kn, ta). The messages a link writes for a customer (WhatsApp text, PDF body) stay as the shop wrote them.
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { expand, blueprintOf } from "../packages/blocks/shortForm";
import { parseText } from "../packages/blocks/yaml";
import { compile } from "../scripts/lib/catalog";
vi.doMock("expo-localization", () => ({ getLocales: () => [] }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem() {}, removeItem() {} } });
const { untranslated } = await import("../src/shell/strings/localize");

const APPS = ["kirana-khata", "shop-orders", "shop-stock", "staff-salary", "gst-invoice", "society-maintenance", "society-desk"];
describe("India apps speak te, hi, mr, kn, ta", () => {
  for (const id of APPS) it(id, () => {
    const short = parseText(readFileSync(`templates/short/${id}.utopia.yaml`, "utf8")) as Record<string, unknown>;
    const message = new Set<string>(blueprintOf(short).lists.flatMap((l) => (l.links ?? []).flatMap((k) => Object.entries(k).filter(([p]) => ["pdf", "title"].includes(p)).flatMap(([, v]) => String(v).split(/\{[^}]*\}/)))).map((m) => m.trim()).filter(Boolean));
    const pkg = compile(expand(short) as never);
    const left = ["te", "hi", "mr", "kn", "ta"].flatMap((l) => untranslated(pkg, l).filter((s) => !message.has(s.trim())).map((s) => `${l}: ${s}`));
    if (process.env.DUMP) writeFileSync(`${process.env.DUMP}/${id}.json`, JSON.stringify(left));
    expect(left, id).toEqual([]);
  });
});
