// Sound: WebAudio synthesis only, no samples and no licences. Starts after a first gesture; `?mute` or the Sound button silences it.
let ac, muted = /[?&]mute\b/.test(location.search);
export const context = () => (muted ? null : (ac ??= new (window.AudioContext || window.webkitAudioContext)()));
export const isMuted = () => muted;
export const setMuted = (m) => (muted = m);

/** One note: a pitch that may slide, and fades out. */
export function tone(hz, { len = 0.12, type = "sine", vol = 0.06, to = 0, at = 0 } = {}) {
  try {
    const c = context();
    if (!c) return;
    if (c.state === "suspended") c.resume();
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
    o.type = type;
    o.frequency.setValueAtTime(hz, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + len + 0.05);
  } catch {
    /* no audio here */
  }
}
