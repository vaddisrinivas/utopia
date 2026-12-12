// Move rules: the chart a routine makes at a difficulty, and the run that judges hits against a clock. Pure: the views (2D, 3D, VR, AR) feed it time and taps.
export const LEVELS = ["easy", "normal", "hard"];

/** Targets and duck bars from the routine's sections, at a difficulty. Times are seconds from the start. */
export function buildChart(R, level = "normal") {
  const lv = R.levels[level] || {}, beat = 60 / (R.bpm * (lv.tempo ?? 1)), lane = Object.fromEntries(R.lanes.map((l) => [l.id, l]));
  const notes = [], bars = [], sections = [];
  let t0 = 8 * beat, k = 0;
  for (const s of R.sections) {
    sections.push({ name: s.name, at: t0, end: t0 + s.beats * beat });
    let i = 0;
    for (let b = 0; b < s.beats; b += s.every, i++) {
      const at = t0 + b * beat, id = s.pattern[i % s.pattern.length];
      if (++k % (lv.thin ?? 1) === 0) {
        notes.push({ lane: id, at });
        if (s.doubles && i % s.doubles === s.doubles - 1) notes.push({ lane: lane[id].hand === "left" ? R.lanes.find((l) => l.hand === "right").id : R.lanes.find((l) => l.hand === "left").id, at });
      }
      if (lv.bars !== false && s.bars && b > 0 && b % s.bars === 0) bars.push({ at: at + beat / 2 });
    }
    t0 += s.beats * beat;
  }
  const live = notes.filter((n) => !bars.some((b) => Math.abs(n.at - b.at) < beat * 0.75));
  live.forEach((n, i) => Object.assign(n, { id: i, done: false }));
  bars.forEach((b) => (b.done = false));
  const w = R.scoring.windowMs, f = lv.window ?? 1;
  return { beat, notes: live, bars, sections, end: t0 + 2 * beat, window: { perfect: w.perfect * f, good: w.good * f }, travel: R.travelBeats * beat };
}

export function newRun(R, level = "normal") {
  const c = buildChart(R, level), lane = Object.fromEntries(R.lanes.map((l) => [l.id, l]));
  const s = { ...c, level, lane, score: 0, combo: 0, best: 0, hits: 0, misses: 0, perfects: 0, ducks: 0, done: false, ducking: false, flash: null, events: [], t: 0 };
  const mult = () => 1 + Math.min(R.scoring.comboMax - 1, Math.floor(s.combo / R.scoring.comboStep));
  const say = (flash) => (s.flash = { text: flash, t: s.t });
  /** A target is hit at time `t`: perfect or good by how close, or not at all (false) when out of the window. */
  s.judge = (n, t) => {
    const d = Math.abs(t - n.at) * 1000;
    if (n.done || d > s.window.good) return false;
    n.done = true;
    s.hits++;
    s.combo++;
    s.best = Math.max(s.best, s.combo);
    const perfect = d <= s.window.perfect;
    perfect && s.perfects++;
    s.score += (perfect ? R.scoring.perfect : R.scoring.good) * mult();
    s.events.push({ type: perfect ? "perfect" : "good", lane: n.lane, hand: lane[n.lane].hand });
    say(perfect ? "Perfect" : "Good");
    return true;
  };
  /** A lane is struck (a key, a tap on its column): the nearest target in it, if one is in the window. */
  s.strike = (id, t) => {
    let best = null;
    for (const n of s.notes) if (!n.done && n.lane === id && Math.abs(t - n.at) * 1000 <= s.window.good && (!best || Math.abs(t - n.at) < Math.abs(t - best.at))) best = n;
    if (best) return s.judge(best, t);
    s.events.push({ type: "whiff", lane: id });
    return false;
  };
  /** Advance to time `t`: targets that got past are misses; a duck bar is passed by ducking (or it breaks the streak). */
  s.tick = (t) => {
    s.t = t;
    if (s.done) return;
    for (const n of s.notes) if (!n.done && t - n.at > s.window.good / 1000) (n.done = true), s.misses++, (s.combo = 0), say("Miss");
    for (const b of s.bars) if (!b.done && t >= b.at) {
      b.done = true;
      if (s.ducking) (s.ducks++, (s.score += R.scoring.good), say("Ducked"), s.events.push({ type: "duck" }));
      else (s.combo = 0), say("Duck!");
    }
    if (t > s.end) (s.done = true), s.events.push({ type: "done" });
  };
  s.mult = mult;
  s.minutes = () => Math.min(s.t, s.end) / 60;
  s.accuracy = () => (s.hits + s.misses ? s.hits / (s.hits + s.misses) : 1);
  s.section = () => s.sections.find((x) => s.t >= x.at && s.t < x.end)?.name ?? (s.t < s.sections[0].at ? "Get ready" : s.sections.at(-1).name);
  /** About how many kcal: met x 3.5 x kg / 200 per minute, for a 70 kg person. An estimate from the routine's own intensity, never a measurement. */
  s.kcal = () => Math.round(((R.effort.met * 3.5 * 70) / 200) * (s.end / 60));
  s.drain = () => s.events.splice(0);
  return s;
}

/** An automatic player for the checks: strikes every target dead on time. */
export function perfectPlayer(run) {
  run.ducking = true; // ducks the whole way: bars never break the streak
  for (const n of [...run.notes].sort((a, b) => a.at - b.at)) { run.tick(n.at - 0.001); run.strike(n.lane, n.at); }
  run.tick(run.end + 1);
  return run;
}
