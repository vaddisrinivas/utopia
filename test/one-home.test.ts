// One home per setting (ADR 0029): a per-app setting is editable on the app's page and nowhere else.
// Every state-changing op of the shell screens that list apps is classified; a new one must say which kind it is.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Settings of one app, and the control on its page that owns each.
const PAGE: Record<string, string> = {
  "approval (allowed to use what it asks for)": 'sw("grant"',
  "workflows may use the app": 'sw("flows"',
  "links may run its actions": 'sw("links"',
  "an option of its own": "sys.appsettings.option",
};
// What the three summary screens may do: open a page, or act on the whole device, never flip one app's setting.
const SHELL: Record<string, "opens a page" | "device-wide" | "workflow rule"> = {
  "sys.nav.go": "opens a page",
  "sys.privacy.relock": "device-wide",
  "sys.privacy.copyEgress": "device-wide",
  "sys.privacy.copyAudit": "device-wide",
  "sys.privacy.forgetAll": "device-wide",
  "sys.privacy.metricsToggle": "device-wide",
  "sys.privacy.copyMetrics": "device-wide",
  "sys.privacy.clearMetrics": "device-wide",
  "sys.privacy.copyShares": "device-wide",
  "sys.privacy.exportMine": "device-wide",
  "sys.privacy.deleteMine": "device-wide",
  "sys.flows.refresh": "device-wide",
  "sys.flows.test": "workflow rule",
  "sys.flows.approve": "workflow rule",
  "sys.flows.revoke": "workflow rule",
};
const ops = (id: string) => [...new Set([...readFileSync(`apps/system/${id}.utopia.json`, "utf8").matchAll(/"(sys\.[a-z]+\.[A-Za-z]+)"/g)].map((m) => m[1]))];

describe("one home per setting", () => {
  it("every control that edits one app's setting is on the app's page", () => {
    const page = readFileSync("src/shell/sys/appsettings.ts", "utf8") + readFileSync("apps/system/appsettings.utopia.json", "utf8");
    for (const [what, id] of Object.entries(PAGE)) expect(page, what).toContain(id);
  });
  it("the shell's app lists only open that page: every op is classified, and none flips an app's setting", () => {
    const seen = ["privacy", "flows"].flatMap(ops);
    expect(seen.filter((o) => !(o in SHELL)), "classify new ops here, and put per-app settings on the app's page").toEqual([]);
    expect(Object.keys(SHELL).filter((o) => !seen.includes(o)), "stale entries").toEqual([]);
  });
  it("no shell screen has a switch for what the page owns", () => {
    for (const id of ["privacy", "flows"]) {
      const text = readFileSync(`apps/system/${id}.utopia.json`, "utf8").replace(/^.*"id": "metricsSw".*$/m, ""); // the device-wide usage-counts switch is not a per-app setting
      expect(text, id).not.toMatch(/"component":\s*"(Switch|CheckBox)"/);
      expect(text, id).not.toMatch(/sys\.[a-z]+\.(allow|grant|setLinks|setFlows|setRead|toggle)/);
    }
  });
  it("an app's own option path is declared once per app", () => {
    for (const f of readdirSync("apps").filter((x) => x.endsWith(".json"))) {
      const paths = (JSON.parse(readFileSync(`apps/${f}`, "utf8")).utopia?.settings ?? []).map((s: { path: string }) => s.path);
      expect(new Set(paths).size, f).toBe(paths.length);
    }
  });
});
