// Odd Pack registers with the Games hub (docs: games/README.md). The engine is a sealed web game; the game is data (games/odd-pack.party.json).
import entry from "./entry.json";
import type { Engine } from "../catalog";
export const party: Engine = {
  id: "party", name: "Party", entry,
  games: [{ id: "odd-pack", name: "Odd Pack", tagline: "Pick what nobody else picks", kinds: ["2D"], players: { min: 2, max: 12 }, online: true, accent: "#d6336c" }],
};
