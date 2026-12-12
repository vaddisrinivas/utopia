// What the Games hub (src/app/games.tsx) lists for the Board engine: one entry per game file, derived, never typed by hand.
// build.mjs writes games/board/catalog.json from this; a test fails when the committed file is out of date.
export function boardCatalog(games) {
  return games
    .map((g) => ({
      id: g.id,
      name: g.name,
      tagline: g.tagline ?? "",
      kinds: ["2D", "3D", "AR", "VR"], // AR and VR show only on devices that support them; the engine says so itself
      players: { min: 1, max: g.players.max }, // against the AI, or up to `max` people on one device or in a room
      online: true,
      accent: g.look?.accent ?? "#E69F00",
    }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}
