import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { theme } from "@utopia/theme/theme";

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? (f === "strings" ? [] : walk(join(d, f))) : /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f) ? [join(d, f)] : []));
// Literal durations/easings anywhere in the shell or renderer: none, except these (file -> why).
const ALLOW: Record<string, string> = {
  "packages/core/animate.tsx": "duration 0 = reduced motion: land at once",
};
describe("motion tokens", () => {
  it("defaults: normal speed, gentle style, every token present", () => {
    const m = theme.motion;
    expect(m.scale).toBe(1); expect(m.stagger).toBe(40); expect(m.distance).toBe(8);
    expect(m.ease.standard).toBe("cubic-bezier(.4,0,.2,1)"); expect(m.curve).toBe(m.ease.decelerate);
    expect(m.spring).toEqual({ damping: 22, stiffness: 120, mass: 1 });
    expect(m.base).toBeGreaterThan(m.fast);
  });
  it("no hard-coded durations or easings in packages/core and src/shell", () => {
    const bad = [...walk("packages/core"), ...walk("src/shell")].filter((f) => !ALLOW[f]).flatMap((f) =>
      readFileSync(f, "utf8").split("\n").flatMap((l, i) => (/(duration|transitionDuration)\s*[:=]\s*["`]?\d|\b\d+ms\b|cubic-bezier\(\d|withTiming\(|withSpring\([^)]*\b(damping|stiffness)\s*:\s*\d/.test(l) && !/^\s*(\/\/|\*)/.test(l) ? [`${f}:${i + 1}: ${l.trim().slice(0, 100)}`] : [])));
    expect(bad).toEqual([]);
  });
});
