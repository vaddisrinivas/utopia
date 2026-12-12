// Synthesised sound effects (WebAudio only). Starts after a user gesture; no samples, no licences.
let ctx = null;
let master = null;
let muted = false;
try {
  muted = localStorage.getItem("bi.mute") === "1";
} catch {
  /* ignore */
}

function ensure() {
  if (muted) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp);
    comp.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

const midi = (n) => 440 * 2 ** ((n - 69) / 12);

function tone(freq, t0, { dur = 0.4, type = "sine", gain = 0.25, attack = 0.005, slide = 0, delay = 0 } = {}) {
  const c = ensure();
  if (!c) return;
  const t = c.currentTime + delay + t0;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

// A marimba-ish pluck: a sine plus a short bright partial.
const pluck = (n, delay = 0, gain = 0.25) => {
  tone(midi(n), 0, { dur: 0.5, gain, delay });
  tone(midi(n) * 4, 0, { dur: 0.09, gain: gain * 0.35, delay });
};

export const sfx = {
  tick: () => tone(1500, 0, { dur: 0.04, type: "triangle", gain: 0.06 }),
  select: () => pluck(79, 0, 0.12),
  plant: (seat = 0) => {
    pluck(60 + seat * 2, 0, 0.3);
    tone(midi(48), 0, { dur: 0.25, type: "triangle", gain: 0.2, slide: 0.6 });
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
  nope: () => tone(180, 0, { dur: 0.18, type: "square", gain: 0.06, slide: 0.7 }),
  win: () => [60, 64, 67, 72, 76, 79].forEach((n, i) => pluck(n, i * 0.11, 0.22)),
  lose: () => [67, 64, 60].forEach((n, i) => pluck(n, i * 0.18, 0.18)),
};

export const unlockAudio = () => ensure();
export const isMuted = () => muted;
export function setMuted(m) {
  muted = m;
  try {
    localStorage.setItem("bi.mute", m ? "1" : "0");
  } catch {
    /* ignore */
  }
}
