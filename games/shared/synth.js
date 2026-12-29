// The Board and Tap games' sound: WebAudio synthesis only, no samples and no licences. Starts after a first gesture; the mute choice is kept under `key`.
export const midi = (n) => 440 * 2 ** ((n - 69) / 12);

export function synth(key, volume) {
  let ctx = null, master = null, muted = false;
  try { muted = localStorage.getItem(key) === "1"; } catch { /* sealed frame: no storage */ }
  function ensure() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = volume;
      master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }
  function tone(freq, { at = 0, dur = 0.3, wave = "sine", gain = 0.2, attack = 0.006, slide = 0 } = {}) {
    const c = ensure();
    if (!c) return;
    const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = wave;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  return {
    ensure, tone, isMuted: () => muted,
    setMuted(m) {
      muted = m;
      try {
        localStorage.setItem(key, m ? "1" : "0");
      } catch {
        /* ignore */
      }
    },
  };
}
