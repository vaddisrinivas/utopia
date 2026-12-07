/** Design tokens for the basic catalog. Branding lives here, not in A2UI messages (v1.0 removed `theme`). */
export const theme = {
  color: {
    bg: "#0b0f17",
    surface: "#141a26",
    raised: "#1b2332",
    border: "#2a3445",
    text: "#e8edf5",
    muted: "#8b97ab",
    accent: "#7c9cff",
    accentText: "#0b0f17",
    danger: "#ff6b81",
  },
  radius: 12,
  space: (n: number) => n * 4,
  font: { body: 16, caption: 13, h1: 28, h2: 22, h3: 18 },
} as const;
