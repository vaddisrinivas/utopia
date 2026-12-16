// L33a: the Fitness and Food showcase apps, six family members each (ADR 0073).
//   npx tsx scripts/showcase-fitfood.mts          adds the showcase screens to apps/fitness and apps/food (once: it reads them as they are), writes the other ten members and the twelve demo tracks
//   npx tsx scripts/showcase-fitfood.mts --members   only the members and demos, from the workspace apps as they are now (use this after the first run)
// The members are small screens over the same lists (same names and fields, seed rows copied from the workspace app); nothing here touches the core.
import { mkdirSync, writeFileSync } from "node:fs";
import { augmentFitness, fitnessFamily } from "./showcase/fitness.mts";
import { augmentFood, foodFamily } from "./showcase/food.mts";
import { load, save, type J } from "./showcase/kit.mts";

const onlyMembers = process.argv.includes("--members");
const fit = onlyMembers ? load("fitness") : augmentFitness(load("fitness")), food = onlyMembers ? load("food") : augmentFood(load("food"));
if (!onlyMembers) { save("fitness", fit); save("food", food); }
const members = { ...fitnessFamily(fit), ...foodFamily(food) };
for (const [id, app] of Object.entries(members)) save(id, app);

// ---- demo tracks (spec/v3/demo.schema.json), played over the real app by the demo player ----
type Step = J;
const cap = (text: string): Step => ({ do: "caption", text });
const tap = (label: string): Step => ({ do: "tap", target: { label } });
const hi = (label: string): Step => ({ do: "highlight", target: { label } });
const open = (screen: string): Step => ({ do: "open", screen });
const tracks: Record<string, { title: string; steps: Step[] }> = {
  fitness: { title: "Fitness tour", steps: [
    cap("Fitness: lift, run, stretch and keep every record in one place."), hi("Today"), tap("Train"), cap("Everything new lives on the Train tab."),
    hi("Progress charts"), tap("Progress charts"), cap("Volume by day and best lifts, counted by the data tools."), hi("Personal records"),
    open("templates"), cap("Workout templates: start one, or save today's session as a new one."), hi("Save as template"),
    open("challenge"), cap("Invite friends and the board updates live for everyone."), hi("Invite friends"), tap("Post my week"), cap("Your week is posted."),
    open("formcheck"), cap("Form check: a depth guide you can place in the room with AR; on a screen it is a 3D view."), { do: "set", path: "/sx/form/note", value: "Knees tracked well" }, tap("Save form check"),
    open("watch"), cap("The watch view uses only simple parts: text, buttons, a list and a progress bar."), cap("That is Fitness."),
  ] },
  food: { title: "Food tour", steps: [
    cap("Food: recipes, a meal plan, and a diary with macros and micros."), hi("Today"), tap("Fuel"), cap("Fuel holds the logging helpers."),
    open("fx_hub"), hi("Daily totals"), tap("Daily totals"), cap("Calories, macros, fibre, sodium and sugar for the day, from the data tools."),
    open("fx_saved"), cap("Saved meals log with one tap."), hi("Log"), tap("Log"),
    open("fx_label"), cap("Photograph a nutrition label: the text is read on the device and fills the numbers."), hi("Take or pick a photo"),
    open("fx_photo"), cap("Or photograph the plate, say what it is, and log it."), { do: "set", path: "/fx/f/name", value: "Chicken rice bowl" }, hi("Log it"),
    cap("Barcodes work too: scan one live, or from a picture of it."),
  ] },
};
const lines: Record<string, [string, string[]]> = {
  "fitness-simple": ["Log set", ["Fitness Simple: one screen.", "Type the lift, tap Log set."]], "fitness-pro": ["Log set", ["Fitness Pro: tabs for log, progress and templates.", "Each set can carry RPE and a rest timer."]],
  "fitness-ai": ["Ask", ["Fitness Assistant: one box.", "Say what you lifted, or ask how a lift is going."]], "fitness-glance": ["+ Set", ["Fitness Glance: today at a glance.", "One tap adds a set."]],
  "fitness-shared": ["Post my week", ["Fitness Together: a challenge with friends.", "Invite them; the board is shared live."]],
  "food-simple": ["Log", ["Food Simple: calories left, saved meals.", "Tap Log to add a saved meal."]], "food-pro": ["Recount with data tools", ["Food Pro: totals by the data tools.", "Barcode, label and photo logging are on the Add tab."]],
  "food-ai": ["What next?", ["Food Assistant: say what you ate.", "Or ask what to eat next."]], "food-glance": ["Log", ["Food Glance: calories left at a glance.", "Saved meals are one tap."]],
  "food-shared": ["Invite the household", ["Food Together: shared saved meals.", "Invite the household; anyone can log."]],
};
for (const [id, [button, [a, b]]] of Object.entries(lines)) tracks[id] = { title: `${members[id].name} tour`, steps: [cap(a), hi(button), cap(b)] };
mkdirSync("apps/demos", { recursive: true });
for (const [id, t] of Object.entries(tracks)) writeFileSync(`apps/demos/${id}.demo.json`, JSON.stringify({ version: 1, title: t.title, steps: t.steps }, null, 1) + "\n");
console.log(`wrote ${Object.keys(members).length} members and ${Object.keys(tracks).length} demo tracks`);
