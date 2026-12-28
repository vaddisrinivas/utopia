// Pure helpers the charts share: round axis ticks, short date labels, month labels that never collide, and the Vega-Lite config that makes a spec wear the theme.

const STEPS = [1, 2, 2.5, 5, 10];
/** A round scale for 0..max: 3 to 5 equal sections of 1, 2, 2.5 or 5 x a power of ten (90 gives 0, 25, 50, 75, 100). Closest to 4 sections wins, then the smaller top. `whole`: only whole numbers are counted, so only whole numbers stand on the axis. */
export function niceTicks(max: number, whole = false): { max: number; step: number; sections: number } {
  if (!(max > 0) || !Number.isFinite(max)) return { max: 1, step: 0.25, sections: 4 };
  if (whole && max < 3) return { max, step: 1, sections: max };
  const p = Math.floor(Math.log10(max));
  let best: { max: number; step: number; sections: number } | undefined;
  for (const e of [p - 1, p, p + 1]) for (const m of STEPS) {
    const step = +(m * 10 ** e).toPrecision(12), sections = Math.ceil(max / step - 1e-9);
    if (sections < 3 || sections > 5 || (whole && !Number.isInteger(step))) continue;
    const c = { max: +(step * sections).toPrecision(12), step, sections };
    if (!best || Math.abs(c.sections - 4) < Math.abs(best.sections - 4) || (c.sections === best.sections && c.max < best.max)) best = c;
  }
  return best ?? { max, step: max / 4, sections: 4 };
}

/** "2026-12-03" is "3 Dec" and "2026-12" is "Dec" in the person's language; any other label stays as written. */
export function shortDate(label: string, locale?: string): string {
  const d = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:$|[T\s])/.exec(label);
  if (!d) return label;
  const at = new Date(+d[1], +d[2] - 1, d[3] ? +d[3] : 1, 12);
  if (Number.isNaN(+at)) return label;
  return at.toLocaleDateString(locale, d[3] ? { day: "numeric", month: "short" } : { month: "short" });
}

/** Month labels for a heatmap's weeks: a label only where a month starts and the previous label is at least `gap` weeks back, so none is cut or overlaps. */
export function monthLabels(starts: string[], gap = 3): string[] {
  let last = -gap;
  return starts.map((s, i) => (s && i - last >= gap ? ((last = i), s) : ""));
}

/** A Vega-Lite `config` in the app's colours: transparent background, theme text and grid, the accent for marks, the series colours for categories. A spec's own config wins. */
export function vegaTheme(c: { text: string; muted: string; border: string; accent: string; series: readonly string[] }, font?: string) {
  const axis = { labelColor: c.muted, titleColor: c.muted, domainColor: c.border, gridColor: c.border, tickColor: c.border, labelFont: font, titleFont: font };
  return {
    background: "transparent", font, view: { stroke: null }, axis, title: { color: c.text, font },
    legend: { labelColor: c.muted, titleColor: c.muted, labelFont: font, titleFont: font },
    mark: { color: c.accent }, bar: { fill: c.accent }, line: { stroke: c.accent }, area: { fill: c.accent }, point: { fill: c.accent, stroke: c.accent }, rect: { fill: c.accent },
    range: { category: [...c.series], ordinal: [...c.series] },
  };
}
