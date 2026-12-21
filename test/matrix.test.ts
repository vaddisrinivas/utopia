// The proof matrix (MATRIX1): every feature row x device column is covered (a passing run record), n/a (with a reason) or pending (counted, ratchet only falls).
// Report-only by default: prints the summary and fails only on what is never legitimate. UTOPIA_MATRIX_STRICT=1 also fails on undeclared cells (a native or web cell no journey declares).
import { readFileSync } from "node:fs";
import Ajv from "ajv/dist/2020";
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { BASELINE, DEVICES, line, loadJourneys, loadRecords, proofOf, proven, refMatches, summarize } from "../scripts/matrix.mts";
// @ts-expect-error tsx-only script path
import { features } from "../scripts/features.mts";

type Node = { feature: string; kind: string; id: string; usedBy: string[]; devices: Record<string, string>; proof: Record<string, string>; proofBy: Record<string, string[]>; naWhy: Record<string, string> };
type Journey = { id: string; rows: string[]; columns: string[]; steps: { do: string }[] };
type Rec = { journey: string; column: string; commit: string; date: string; pass: boolean; "device-id": string };
const { nodes } = features() as { nodes: Node[] };
const journeys = loadJourneys() as Journey[], records = loadRecords() as Rec[];
const summary = summarize(nodes, nodes as never, journeys as never);
const strict = process.env.UTOPIA_MATRIX_STRICT === "1";
console.log(line(summary));

describe("matrix: journeys", () => {
  const validate = new Ajv({ strict: false }).compile(JSON.parse(readFileSync("test/journeys/journey.schema.json", "utf8")));
  it("every journey file matches test/journeys/journey.schema.json, with a unique id", () => {
    expect(journeys.length).toBeGreaterThan(0);
    for (const j of journeys) expect(validate(j), `${j.id}: ${JSON.stringify(validate.errors)}`).toBe(true);
    expect(new Set(journeys.map((j) => j.id)).size).toBe(journeys.length);
  });
  it("a journey never types a proof state", () => {
    for (const j of journeys) expect(Object.keys(j).filter((k) => /covered|proof|state|pass/i.test(k)), j.id).toEqual([]);
  });
  it("every row a journey names matches a feature row", () => expect(summary.orphanRefs).toEqual([]));
});

describe("matrix: cells", () => {
  it("every row has one proof state on every device column", () => {
    for (const n of nodes) for (const d of DEVICES) expect(["covered", "n/a", "pending"], `${n.kind}:${n.id} on ${d}`).toContain(n.proof[d]);
  });
  it("no cell is covered without a passing run record of a journey that lists the row and the column", () => {
    const passing = records.filter((r) => r.pass);
    const bad = nodes.flatMap((n) => DEVICES.filter((d: string) => n.proof[d] === "covered" && !passing.some((r) => r.column.split(":")[0] === d && journeys.some((j) => j.id === r.journey && j.columns.includes(d) && j.rows.some((x) => refMatches(x, n))))).map((d: string) => `${n.kind}:${n.id} on ${d}`));
    expect(bad).toEqual([]);
  });
  it("every n/a cell has a reason, and only a first-class n/a cell is n/a", () => {
    for (const n of nodes) for (const d of DEVICES) if (n.proof[d] === "n/a") {
      expect(n.devices[d], `${n.kind}:${n.id} on ${d}`).toBe("n/a");
      expect(n.naWhy[d]?.trim().length, `${n.kind}:${n.id} on ${d} needs a reason`).toBeGreaterThan(0);
    }
  });
  it("pending never exceeds the committed baseline (test/journeys/matrix-baseline.json)", () => {
    const base = JSON.parse(readFileSync(BASELINE, "utf8")) as { pending: number; perColumn: Record<string, number> };
    expect(summary.pending, "pending grew: add a journey or fix the cell; lower the baseline with `npx tsx scripts/features.mts --write-matrix-baseline`").toBeLessThanOrEqual(base.pending);
    for (const d of DEVICES) expect(summary.perColumn[d].pending, d).toBeLessThanOrEqual(base.perColumn[d]);
  });
  it.skipIf(!strict)("UTOPIA_MATRIX_STRICT=1: every native or web cell is declared by a journey column", () => expect(summary.undeclared).toEqual([]));
});

describe("matrix: how records turn into proof (synthetic, no git, no files)", () => {
  const row = { feature: "F", kind: "command", id: "x", usedBy: [], devices: { phoneIos: "native", phoneAndroid: "missing", tablet: "n/a", mac: "web", windows: "native", web: "native", watch: "native", androidTv: "native", car: "native" } };
  const j = [{ id: "j", rows: ["command:x"], columns: ["phoneIos", "phoneAndroid", "tablet", "web"], steps: [{ do: "open" }] }];
  const now = new Date("2026-12-20T00:00:00Z"), rec = (o: Partial<Rec>): Rec => ({ journey: "j", column: "web", commit: "a", date: "2026-12-19T00:00:00Z", pass: true, "device-id": "d", ...o });
  const run = (recs: Rec[], anc = () => true) => proofOf([row] as never, j as never, recs, anc, now)[0];
  it("covers only declared columns of supported cells, from a passing record", () => {
    const p = run([rec({}), rec({ column: "phoneIos:emu" }), rec({ column: "phoneAndroid" }), rec({ column: "mac" })]);
    expect(p.proof).toMatchObject({ web: "covered", phoneIos: "covered", phoneAndroid: "pending", tablet: "n/a", mac: "pending", windows: "pending" });
    expect(p.proofBy.web).toEqual(["j"]);
  });
  it("the latest record decides; a failing, stale or off-history record covers nothing", () => {
    expect(run([rec({}), rec({ date: "2026-12-19T01:00:00Z", pass: false })]).proof.web).toBe("pending");
    expect(run([rec({ date: "2026-10-01T00:00:00Z" })]).proof.web).toBe("pending");
    expect(run([rec({})], () => false).proof.web).toBe("pending");
    expect(proven([rec({ pass: false }), rec({ date: "2026-12-19T02:00:00Z" })], () => true, now).get("j")?.has("web")).toBe(true);
  });
});
