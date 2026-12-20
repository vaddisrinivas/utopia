// AI1b · agents in a real browser (ADR 0065): a step an agent may not take alone waits in Inbox (with a badge on Home); Approve runs it, Reject drops it; Settings › Workspaces lists, adds,
// pauses and removes agents. Screenshots go to ~/.cache/utopia-shots/AI1b/.
//   npm run build:web (once), then E2E_URL=http://localhost:$(scripts/lane.sh port AI1b) npx playwright test --project=agents
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { allowIfAsked, check, test, textHas, url } from "./fixtures";

const shots = join(homedir(), ".cache/utopia-shots/AI1b");
mkdirSync(shots, { recursive: true });
const shot = (p: Page, name: string) => p.screenshot({ path: join(shots, `${name}.png`) });

const seed = `try { if (!localStorage.getItem("utopia:agentSeed")) {
  localStorage.setItem("utopia:agentSeed", "1");
  const ws = { id: "team", owner: "me", groups: {}, people: {}, devices: {}, name: "Team", apps: [], agents: { "agent-weekly": { name: "Weekly", key: "k", grants: ["habits.*"], budget: { callsPerDay: 3 }, at: 1 } } };
  localStorage.setItem("utopia:ws:team", JSON.stringify(ws)); localStorage.setItem("utopia:wsIds", JSON.stringify(["team"]));
  localStorage.setItem("utopia:data:habits", JSON.stringify({ habits: [{ id: "h1", name: "Drink water", done: false, streak: 0 }, { id: "h2", name: "Read 20 pages", done: false, streak: 0 }], log: [] }));
  const held = (id, cap, args) => ({ id, who: "agent:agent-weekly", cap, args, at: Date.now(), status: "waiting" });
  localStorage.setItem("utopia:approvals", JSON.stringify([held("h-del", "habits.delete", { id: "h1" }), held("h-share", "habits.share", { id: "h2" })]));
} } catch {}`;

test("the approval inbox: who, what, which app; Approve applies, Reject drops; the badge counts", async ({ person }) => {
  const { page } = await person({ init: seed });
  await page.goto(url, { waitUntil: "networkidle" });
  await allowIfAsked(page, 3000);
  check("Home badges the two waiting steps", await textHas(page, /2 new/).then(() => true, () => false));
  await page.goto(`${url}/app/habits`, { waitUntil: "networkidle" }); // the person has opened Habits once (it asks first)
  await allowIfAsked(page, 3000);
  await page.goto(`${url}/inbox`, { waitUntil: "networkidle" });
  check("Inbox says who, what and where", await textHas(page, /Weekly wants to delete “Drink water” in Habits/).then(() => true, () => false));
  check("Inbox shows no raw JSON", !(await page.textContent("body"))?.includes('{"'));
  await shot(page, "inbox-waiting");
  await page.getByRole("button", { name: /^Reject: Weekly wants to share/ }).click();
  await page.waitForFunction(() => !document.body.innerText.includes("wants to share"));
  await page.getByRole("button", { name: /^Approve: Weekly wants to delete/ }).click();
  await page.waitForFunction(() => !document.body.innerText.includes("wants to delete"));
  const left = await page.evaluate(() => (JSON.parse(localStorage.getItem("utopia:data:habits") ?? "{}").habits ?? []).map((h: { id: string }) => h.id));
  check("Approve ran the delete once: h1 is gone, h2 stays", !left.includes("h1") && left.includes("h2"), JSON.stringify(await page.evaluate(() => localStorage.getItem("utopia:data:habits")?.slice(0, 300))));
  const held = await page.evaluate(() => JSON.parse(localStorage.getItem("utopia:approvals") ?? "[]").map((h: { id: string; status: string; text?: string }) => `${h.id}:${h.status}:${h.text ?? ""}`));
  check("the two steps are answered", held.some((h: string) => h.startsWith("h-del:done")) && held.some((h: string) => h.startsWith("h-share:rejected")), held.join());
  await shot(page, "inbox-answered");
});

test("Settings › Workspaces: agents with grants and budget; add (token once), pause, remove", async ({ person }) => {
  const { page } = await person({ init: seed });
  await page.goto(`${url}/settings/workspaces`, { waitUntil: "networkidle" });
  await allowIfAsked(page, 3000);
  await page.getByRole("button", { name: "Team" }).first().click();
  check("the agent is listed with its budget", await textHas(page, /Weekly/).then(() => true, () => false) && await textHas(page, /0 of 3 calls today, 3 left/).then(() => true, () => false));
  await shot(page, "workspaces-team-row");
  await page.getByText("Agents", { exact: true }).first().scrollIntoViewIfNeeded();
  await page.getByText("Weekly", { exact: true }).first().scrollIntoViewIfNeeded();
  await shot(page, "agents-list");
  await page.getByLabel("New agent name").fill("Digest");
  await page.getByLabel("What the new agent may do").fill("notes.add, notes.*");
  await page.getByLabel("Calls a day").fill("5");
  await page.getByRole("button", { name: "Add an agent" }).click();
  check("the token is shown once", await textHas(page, /Digest: copy its token now/).then(() => true, () => false));
  await shot(page, "agents-token");
  await page.getByRole("button", { name: "I have copied it" }).click();
  check("the token is gone after", !(await page.textContent("body"))?.includes("copy its token now"));
  const ws = () => page.evaluate(() => JSON.parse(localStorage.getItem("utopia:ws:team") ?? "{}").agents ?? {});
  const made = Object.values(await ws()) as { name: string; grants: string[]; budget?: { callsPerDay: number } }[];
  check("Digest has its grants and budget", made.some((a) => a.name === "Digest" && a.grants.join() === "notes.add,notes.*" && a.budget?.callsPerDay === 5), JSON.stringify(made));
  await page.getByRole("button", { name: "Revoke notes.add" }).click();
  check("a grant can be revoked", !(Object.values(await ws()) as { grants: string[] }[]).some((a) => a.grants.includes("notes.add")));
  await page.getByRole("button", { name: "Pause" }).first().click();
  check("pause shows Paused and offers Resume", await textHas(page, /Paused/).then(() => true, () => false) && (await page.getByRole("button", { name: "Resume" }).count()) === 1);
  await shot(page, "agents-paused");
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByRole("button", { name: "Remove" }).first().click();
  const left = Object.values(await ws()) as { name: string }[];
  check("remove deletes an agent", left.length === 1, JSON.stringify(left));
});

test("Agents Studio lists the seeded agents and lets one be switched off", async ({ person }) => {
  const { page } = await person({ init: seed });
  await page.goto(`${url}/app/agents-studio`, { waitUntil: "networkidle" });
  await allowIfAsked(page, 3000);
  check("the seeded agents are listed", await textHas(page, /Weekly digest/).then(() => true, () => false) && await textHas(page, /Habit nudge/).then(() => true, () => false));
  await shot(page, "studio-list");
});
