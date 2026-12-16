// SC4: writes the AR sports family and its demo tracks. `npx tsx scripts/showcase-sports.mts`
import { mkdirSync, writeFileSync } from "node:fs";
import { sportsFamily } from "./showcase/sports.mts";
import { save, type J } from "./showcase/kit.mts";

const members = sportsFamily();
for (const [id, app] of Object.entries(members)) save(id, app);
const cap = (text: string): J => ({ do: "caption", text }), tap = (label: string): J => ({ do: "tap", target: { label } }), hi = (label: string): J => ({ do: "highlight", target: { label } }), open = (screen: string): J => ({ do: "open", screen });
const tracks: Record<string, J[]> = {
  "ar-sports": [cap("AR Sports: hoop, putt and darts. Flick to throw."), hi("Start a match"), tap("Start a match"), open("hoop"), cap("Real physics: the ball bounces off the rim."), open("darts"), cap("Darts: aim with the flick, the wobble is seeded."),
    open("room"), cap("Place the course on a table with AR, or use the 3D view. Tap the targets to throw."), open("scores"), cap("The leaderboard is shared with friends."), open("devices"), cap("The app says what each device cannot do.")],
  "ar-sports-pro": [cap("AR Sports Pro: stats by sport and a results export."), hi("Stats"), open("stats")],
  "ar-sports-simple": [cap("AR Sports Simple: one game on one screen."), hi("Your name")],
  "ar-sports-ai": [cap("AR Sports Coach: three tips from your own scores."), hi("Tips from my scores")],
  "ar-sports-glance": [cap("AR Sports Glance: leader, points and round at a glance."), hi("My points")],
  "ar-sports-shared": [cap("AR Sports Together: invite the group, every phone sees the same scores."), hi("Invite friends")],
};
mkdirSync("apps/demos", { recursive: true });
for (const [id, steps] of Object.entries(tracks)) writeFileSync(`apps/demos/${id}.demo.json`, JSON.stringify({ version: 1, title: `${members[id].name} tour`, steps }, null, 1) + "\n");
console.log(Object.keys(members).join(" "));
