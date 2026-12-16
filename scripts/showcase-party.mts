// SC2: the Party game showcase app (Odd Pack) in six family members, with demo tracks. `npx tsx scripts/showcase-party.mts`
import { mkdirSync, writeFileSync } from "node:fs";
import { partyFamily } from "./showcase/party.mts";
import { save, type J } from "./showcase/kit.mts";

const members = partyFamily();
for (const [id, app] of Object.entries(members)) save(id, app);
type Step = J;
const cap = (text: string): Step => ({ do: "caption", text }), tap = (label: string): Step => ({ do: "tap", target: { label } }), hi = (label: string): Step => ({ do: "highlight", target: { label } }), open = (screen: string): Step => ({ do: "open", screen });
const tracks: Record<string, { title: string; steps: Step[] }> = {
  "party-game": { title: "Party Game tour", steps: [
    cap("Party Game: Odd Pack for a living room. Everyone picks in secret; the answer fewest picked scores most."), hi("Host a party"), tap("Host a party"), cap("Phones join by code or QR."),
    open("tv"), cap("The TV board shows the question, a timer, the QR to join and the points."), hi("Reveal"), open("scores"), cap("Totals across every party, shareable as a file."), open("deck"), cap("Write your own questions."),
  ] },
};
const lines: Record<string, [string, string[]]> = {
  "party-game-simple": ["Reveal", ["Party Game Simple: one screen.", "Type your name, tap an answer."]], "party-game-pro": ["Host a party", ["Party Game Pro: your own deck, exports and a warm-up game.", "The host controls the rounds."]],
  "party-game-ai": ["Write one", ["Party Game Assistant: name a topic.", "It writes a question with four answers."]], "party-game-glance": ["Reveal", ["Party Game Glance: leader and round at a glance.", "One tap reveals."]],
  "party-game-shared": ["Host a party", ["Party Game Together: invite the group.", "Every phone sees the same rounds live."]],
};
for (const [id, [button, [a, b]]] of Object.entries(lines)) tracks[id] = { title: `${members[id].name} tour`, steps: [cap(a), hi(button), cap(b)] };
mkdirSync("apps/demos", { recursive: true });
for (const [id, t] of Object.entries(tracks)) writeFileSync(`apps/demos/${id}.demo.json`, JSON.stringify({ version: 1, title: t.title, steps: t.steps }, null, 1) + "\n");
console.log(Object.keys(members).join(" "));
