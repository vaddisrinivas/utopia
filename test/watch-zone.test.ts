import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";
import { describe, expect, it } from "vitest";

/** ADR 0074: the watch's engine has no Intl. Its fallback must answer in the watch's own zone, as the phone does, and never in UTC unasked. */
const fallback = transformSync(readFileSync("packages/runtime/watchIntl.ts", "utf8"), { loader: "ts", format: "iife" }).code;
// its own process so TZ is real; `bare` takes Node's Intl and Temporal away, as quickjs-ng has neither
const CHILD = `const [code,bare,named]=JSON.parse(process.argv[1]);delete globalThis.Temporal;
if(bare){delete globalThis.Intl;if(named)globalThis.host={zone:()=>process.env.TZ};eval(code)}
const {Temporal}=require("temporal-polyfill"),zone=Intl.DateTimeFormat().resolvedOptions().timeZone,out={};
for(const at of ["2026-03-07T18:00:00Z","2026-10-31T18:00:00Z","2026-12-21T20:00:00Z"]){const z=Temporal.Instant.from(at).toZonedDateTimeISO(zone);
out[at]=[z.toPlainDateTime().toString(),z.add({days:1}).toInstant().toString(),new Intl.DateTimeFormat("en",{month:"short",day:"numeric",year:"numeric"}).format(new Date(at))]}
let far="answered";try{Temporal.Instant.from("2026-12-21T20:00:00Z").toZonedDateTimeISO("Asia/Tokyo").toString()}catch(e){far=e.message}
console.log(JSON.stringify({out,far,utc:zone==="UTC"}))`;
const run = (TZ: string, bare: boolean, named = true) => JSON.parse(execFileSync("node", ["-e", CHILD, "--", JSON.stringify([fallback, bare, named])], { env: { ...process.env, TZ }, encoding: "utf8" })) as { out: unknown; far: string; utc: boolean };

describe("the watch's zone", () => {
  for (const tz of ["Asia/Kolkata", "America/Chicago"])
    for (const named of [true, false])
      it(`works out days like the phone in ${tz}, ${named ? "told" : "not told"} the zone's name`, () => {
        const watch = run(tz, true, named);
        expect(watch.utc).toBe(false);
        expect(watch.out).toEqual(run(tz, false).out);
      });

  it("says so for another zone instead of answering in the wrong one", () => expect(run("Asia/Kolkata", true).far).toContain("its own time zone"));
});
