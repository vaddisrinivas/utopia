/** X labels that stay whole: a label too wide for its bar (on two lines) takes its neighbours' room, and theirs are left out. */
export const fitLabels = (labels: string[], slot: number, size: number) => {
  const need = Math.ceil(Math.max(0, ...labels.map((l) => Math.max(l.length / 2, ...l.split(" ").map((w) => w.length)))) * size * 0.6) + 4;
  const every = Math.max(1, Math.ceil(need / Math.max(1, slot)));
  const last = labels.length - 1 - Math.max(0, Math.ceil(need / 2 / Math.max(1, slot) - 0.5)); // the chart's end has no room for half a name
  return labels.map((l, i) => (i % every || i > Math.max(0, last) ? { label: "" } : { label: l, labelWidth: Math.max(need, Math.floor(slot * every)) }));
};

/** A line chart's name, centred under its point: the chart's own box for it is one step between points wide, so the text sets its width itself (else it breaks letter by letter). */
export const underPoint = (width: number, step: number) => ({ width, minWidth: width, marginLeft: (step - width) / 2, textAlign: "center" as const });
