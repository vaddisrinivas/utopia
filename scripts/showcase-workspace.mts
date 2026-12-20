// SC1: the Workspace showcase app (Notes + five template databases) and its five family members, plus demo tracks.
//   npx tsx scripts/showcase-workspace.mts      reads apps/notes.utopia.json, writes apps/workspace*.utopia.json and apps/demos/workspace*.demo.json
import { mkdirSync, writeFileSync } from "node:fs";
import { fmt, type J } from "./showcase/kit.mts";
import { workspaceApp, workspaceFamily } from "./showcase/workspace.mts";

const ws = workspaceApp(), members = workspaceFamily(ws);
const save = (id: string, app: J) => writeFileSync(`apps/${id}.utopia.json`, fmt(app) + "\n"); // one line per node, like the big apps
for (const [id, app] of Object.entries({ workspace: ws, ...members })) save(id, app);
type Step = Record<string, unknown>;
const cap = (text: string): Step => ({ do: "caption", text }), hi = (label: string): Step => ({ do: "highlight", target: { label } }), tap = (label: string): Step => ({ do: "tap", target: { label } }), open = (screen: string): Step => ({ do: "open", screen });
const tracks: Record<string, { title: string; steps: Step[] }> = {
  workspace: { title: "Workspace tour", steps: [
    cap("Workspace: pages, tasks, a calendar, people and money in one app."), hi("Tasks"), cap("One hub for every database, with your latest notes from the Notes app."),
    open("ws_tasks"), cap("Tasks on a board: drag a card to another column."), hi("Add"),
    open("ws_cal"), cap("The calendar: add an event, send it to the phone calendar, share it as .ics."), hi("Share .ics"),
    open("ws_people"), cap("People: pick from your contacts, call, email, or show a QR card."), hi("Add from my contacts"),
    open("ws_money"), cap("Money: totals and spending by category."), hi("Work out totals"),
    open("ws_share"), cap("Share and import: copy, PDF, email, a QR, or a file."), hi("PDF"),
  ] },
  "workspace-simple": { title: "Workspace Simple tour", steps: [cap("Workspace Simple: one screen of tasks."), hi("Add"), cap("Type a task and tap Add.")] },
  "workspace-pro": { title: "Workspace Pro tour", steps: [cap("Workspace Pro: board, calendar and money in tabs."), hi("Share calendar"), cap("Share the calendar as a file.")] },
  "workspace-ai": { title: "Workspace Assistant tour", steps: [cap("Workspace Assistant: say what you need."), hi("Do it"), cap("It writes the task for you.")] },
  "workspace-glance": { title: "Workspace Glance tour", steps: [cap("Workspace Glance: open tasks and the next event."), hi("Open tasks"), cap("Also on the home screen and the watch.")] },
  "workspace-shared": { title: "Workspace Together tour", steps: [cap("Workspace Together: a shared team board."), hi("Invite the team"), cap("Everyone sees the same cards."), hi("Add task"), cap("Anyone can edit a card; only its owner can delete it.")] },
};
mkdirSync("apps/demos", { recursive: true });
for (const [id, t] of Object.entries(tracks)) writeFileSync(`apps/demos/${id}.demo.json`, JSON.stringify({ version: 1, title: t.title, steps: t.steps }, null, 1) + "\n");
console.log(`wrote ${1 + Object.keys(members).length} apps and ${Object.keys(tracks).length} demo tracks`);
