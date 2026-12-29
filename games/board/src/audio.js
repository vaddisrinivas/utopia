// Synthesised sound effects (WebAudio only). Starts after a user gesture; no samples, no licences.
import { midi, synth } from "../../shared/synth.js";

const { ensure, isMuted, setMuted, tone: note } = synth("bi.mute", 0.5);
export { ensure as unlockAudio, isMuted, setMuted };
const tone = (freq, at, o) => note(freq, { at, attack: 0.005, ...o });

// A marimba-ish pluck: a sine plus a short bright partial.
const pluck = (n, delay = 0, gain = 0.25) => {
  tone(midi(n), delay, { dur: 0.5, gain });
  tone(midi(n) * 4, delay, { dur: 0.09, gain: gain * 0.35 });
};

export const sfx = {
  tick: () => tone(1500, 0, { dur: 0.04, wave: "triangle", gain: 0.06 }),
  select: () => pluck(79, 0, 0.12),
  plant: (seat = 0) => {
    pluck(60 + seat * 2, 0, 0.3);
    tone(midi(48), 0, { dur: 0.25, wave: "triangle", gain: 0.2, slide: 0.6 });
  },
  raise: (h = 2) => {
    pluck(64 + h * 2, 0, 0.26);
    pluck(71 + h * 2, 0.09, 0.22);
  },
  capture: (k = 1) => {
    for (let i = 0; i < Math.min(5, 1 + k); i++) pluck(72 + i * 2, 0.04 * i, 0.07);
  },
  yourTurn: () => {
    tone(midi(84), 0, { dur: 0.7, gain: 0.12 });
    tone(midi(88), 0.12, { dur: 0.7, gain: 0.1 });
  },
  nope: () => tone(180, 0, { dur: 0.18, wave: "square", gain: 0.06, slide: 0.7 }),
  win: () => [60, 64, 67, 72, 76, 79].forEach((n, i) => pluck(n, i * 0.11, 0.22)),
  lose: () => [67, 64, 60].forEach((n, i) => pluck(n, i * 0.18, 0.18)),
};
