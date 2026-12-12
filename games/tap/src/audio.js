// Generated sound (WebAudio only: no files, no licences). A game's `sound` gives the voice and the scale; a streak climbs it, so playing well plays a tune.
let ctx = null, master = null, muted = false;
try {
  muted = localStorage.getItem("tap.mute") === "1";
} catch {
  /* sealed frame: no storage */
}

function ensure() {
  if (muted) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.55;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp);
    comp.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}
const midi = (n) => 440 * 2 ** ((n - 69) / 12);

function tone(freq, { at = 0, dur = 0.3, wave = "sine", gain = 0.2, slide = 0 } = {}) {
  const c = ensure();
  if (!c) return;
  const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
  o.type = wave;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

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
export const unlock = () => ensure();
export const isMuted = () => muted;
export function setMuted(m) {
  muted = m;
  try {
    localStorage.setItem("tap.mute", m ? "1" : "0");
  } catch {
    /* ignore */
  }
}
