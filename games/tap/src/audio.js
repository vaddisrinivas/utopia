// Generated sound (WebAudio only: no files, no licences). A game's `sound` gives the voice and the scale; a streak climbs it, so playing well plays a tune.
import { midi, synth } from "../../shared/synth.js";

const { ensure, isMuted, setMuted, tone } = synth("tap.mute", 0.55);
export { ensure as unlock, isMuted, setMuted };

/** Play the sound an event deserves. `snd` is the game's `sound` block. */
export function play(e, snd) {
  const note = (i) => snd.root + snd.scale[i % snd.scale.length] + 12 * Math.min(2, Math.floor(i / snd.scale.length));
  const n = Math.max(0, (e.combo ?? 1) - 1);
  switch (e.k) {
    case "hit":
      tone(midi(note(n)), { dur: 0.32, wave: snd.wave, gain: 0.22 });
      tone(midi(note(n)) * 2, { dur: 0.08, wave: "sine", gain: 0.05 });
      break;
    case "perfect":
      tone(midi(note(n)), { dur: 0.4, wave: snd.wave, gain: 0.24 });
      tone(midi(note(n) + 7), { at: 0.05, dur: 0.4, wave: "sine", gain: 0.14 });
      tone(midi(note(n) + 12), { at: 0.1, dur: 0.3, wave: "sine", gain: 0.08 });
      break;
    case "miss":
      tone(midi(snd.root - 12), { dur: 0.3, wave: "square", gain: 0.1, slide: 0.55 });
      break;
    case "over":
      [0, 3, 7].reverse().forEach((s, i) => tone(midi(snd.root + 7 - s), { at: 0.14 * i + 0.1, dur: 0.5, wave: snd.wave, gain: 0.16, slide: 0.97 }));
      break;
    case "go":
      tone(midi(snd.root + 12), { dur: 0.12, wave: snd.wave, gain: 0.12, slide: 1.5 });
      break;
    case "beat":
      tone(1400, { dur: 0.03, wave: "triangle", gain: 0.035 });
      break;
    case "bounce":
      tone(midi(snd.root - 5), { dur: 0.1, wave: "sine", gain: 0.1, slide: 0.8 });
      break;
    case "ui":
      tone(midi(snd.root + 19), { dur: 0.06, wave: "triangle", gain: 0.06 });
      break;
  }
}
