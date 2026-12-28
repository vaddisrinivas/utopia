// Runs the click-everything crawler (test/e2e/crawl.spec.ts) and builds the review bundle: review/bundle/<run>/index.html, one static page with every app,
// its pass/flag counts and a timeline of steps (thumbnail, action, UI diff, data diff). Script only, no model. Output is gitignored (review/).
//   npx tsx scripts/crawl-bundle.mts --apps fuel-log,showcase --sizes phone,desktop --themes light
//   --apps a,b | --family money     which apps (default: every kept app and system app)
//   --sizes phone,tablet,desktop,tv  --themes light,dark   (default phone,desktop and light)
//   --steps 40 --depth 3 --no-axe    bounds per app and size; --no-axe skips the contrast and a11y rules
//   --run <id>                       the run id (default: the time); --shard 1/4 runs a quarter (every shard of one run writes the same folder, then --index-only)
//   --index-only                     build the page, compare and zip from what is already in the run folder
//   --compare <run-id>               what changed since that run: steps, UI, data and screenshots, per app (written to compare.json, shown on the page)
//   --zip                            review/bundle/<run>.zip
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { diff } from "./pixeldiff.mts";
import { FLAGS, runId } from "./lib/crawl";

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? undefined : process.argv[i + 1]?.startsWith("--") ? "" : (process.argv[i + 1] ?? ""); };
const has = (k: string) => process.argv.includes(`--${k}`);
const RUN = arg("run") || runId(), ROOT = "review/bundle", dir = join(ROOT, RUN);

if (!has("index-only")) {
  const env = { ...process.env, CRAWL_RUN: RUN, ...(arg("apps") ? { CRAWL_APPS: arg("apps")! } : {}), ...(arg("family") ? { CRAWL_FAMILY: arg("family")! } : {}), ...(arg("sizes") ? { CRAWL_SIZES: arg("sizes")! } : {}), ...(arg("themes") ? { CRAWL_THEMES: arg("themes")! } : {}), ...(arg("steps") ? { CRAWL_STEPS: arg("steps")! } : {}), ...(arg("depth") ? { CRAWL_DEPTH: arg("depth")! } : {}), ...(has("no-axe") ? { CRAWL_AXE: "0" } : {}) };
  const t = Date.now();
  const r = spawnSync("npx", ["playwright", "test", "--project=crawl", "--reporter=line", ...(arg("shard") ? [`--shard=${arg("shard")}`] : []), ...(arg("workers") ? [`--workers=${arg("workers")}`] : [])], { stdio: "inherit", env });
  console.log(`crawl ${RUN}: ${((Date.now() - t) / 1000).toFixed(0)}s, playwright exit ${r.status}`);
}

type Summary = { app: string; size: string; theme: string; steps: number; states: number; flags: Record<string, number>; flaggedSteps: number; openFailed: string; ms: number; drift: number; leftApp: number; dirName: string; key: string };
const readSummaries = (run: string): Summary[] =>
  !existsSync(join(ROOT, run)) ? [] : readdirSync(join(ROOT, run), { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((a) =>
    readdirSync(join(ROOT, run, a.name), { withFileTypes: true }).filter((d) => existsSync(join(ROOT, run, a.name, d.name, "summary.json"))).map((c) => {
      const s = JSON.parse(readFileSync(join(ROOT, run, a.name, c.name, "summary.json"), "utf8")) as Summary;
      return { ...s, dirName: `${a.name}/${c.name}`, key: `${a.name}/${c.name}` };
    })).sort((x, y) => (x.key < y.key ? -1 : 1));
const steps = (run: string, key: string) => readFileSync(join(ROOT, run, key, "steps.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

const sums = readSummaries(RUN);
if (!sums.length) { console.error(`nothing in ${dir}`); process.exit(1); }
for (const s of sums) writeFileSync(join(dir, s.key, "steps.js"), `window.__steps(${JSON.stringify(s.key)}, ${JSON.stringify(steps(RUN, s.key))});\n`); // a script, not fetch(): the page works from file://

// --- compare with an earlier run
type Delta = { key: string; steps: [number, number]; actions: number; states: number; ui: number; data: number; shots: number; notes: string[] };
let compare: { against: string; deltas: Delta[]; missing: string[]; added: string[] } | undefined;
const against = arg("compare");
if (against) {
  const old = readSummaries(against), oldKeys = new Set(old.map((s) => s.key)), deltas: Delta[] = [];
  for (const s of sums.filter((x) => oldKeys.has(x.key))) {
    const a = steps(against, s.key), b = steps(RUN, s.key), d: Delta = { key: s.key, steps: [a.length, b.length], actions: 0, states: 0, ui: 0, data: 0, shots: 0, notes: [] };
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const same = JSON.stringify(a[i].action) === JSON.stringify(b[i].action);
      if (!same) { d.actions++; d.notes.push(`step ${i}: ${a[i].action.kind} "${a[i].target?.name ?? ""}" became ${b[i].action.kind} "${b[i].target?.name ?? ""}"`); continue; }
      if (a[i].hash !== b[i].hash) d.states++;
      if (JSON.stringify(a[i].ui) !== JSON.stringify(b[i].ui)) d.ui++;
      if (JSON.stringify(a[i].data) !== JSON.stringify(b[i].data)) d.data++;
      try { if (!diff(readFileSync(join(ROOT, against, s.key, a[i].shot)), readFileSync(join(ROOT, RUN, s.key, b[i].shot))).ok) d.shots++; } catch { d.notes.push(`step ${i}: screenshot missing`); }
    }
    if (d.steps[0] !== d.steps[1] || d.actions || d.states || d.ui || d.data || d.shots) deltas.push(d);
  }
  compare = { against, deltas, missing: [...oldKeys].filter((k) => !sums.some((s) => s.key === k)), added: sums.filter((s) => !oldKeys.has(s.key)).map((s) => s.key) };
  writeFileSync(join(dir, "compare.json"), JSON.stringify(compare, null, 1));
  console.log(`compare with ${against}: ${deltas.length} of ${sums.length - compare.added.length} combos changed (${deltas.reduce((n, d) => n + d.shots, 0)} screenshots, ${deltas.reduce((n, d) => n + d.ui, 0)} UI diffs, ${deltas.reduce((n, d) => n + d.data, 0)} data diffs); ${compare.added.length} new, ${compare.missing.length} missing`);
}

// --- the page
const meta = { run: RUN, at: new Date().toISOString(), flags: FLAGS };
writeFileSync(join(dir, "index.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Crawl ${RUN}</title>
<style>
:root{color-scheme:light dark;--b:#8884;--bad:#c2410c;--ok:#15803d}body{font:14px/1.4 system-ui,sans-serif;margin:0;padding:16px 20px;max-width:1500px}
h1{font-size:20px;margin:0 0 4px}.sub{opacity:.7;margin-bottom:12px}.bar{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;margin:10px 0;position:sticky;top:0;background:Canvas;padding:6px 0;z-index:2}
label{white-space:nowrap}input[type=search],select{font:inherit;padding:3px 6px}table{border-collapse:collapse;width:100%}th,td{padding:5px 8px;border-bottom:1px solid var(--b);text-align:left;vertical-align:top}
th{cursor:pointer;position:sticky;top:44px;background:Canvas}tr.app{cursor:pointer}tr.app:hover{background:#8881}.n{text-align:right;font-variant-numeric:tabular-nums}
.pill{display:inline-block;padding:0 6px;border-radius:9px;font-size:12px;margin:0 2px 2px 0;border:1px solid var(--b)}.pill.f{border-color:var(--bad);color:var(--bad)}.ok{color:var(--ok)}
.tl{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:10px;padding:8px 0 14px}.st{border:1px solid var(--b);border-radius:8px;padding:8px;display:flex;gap:8px}.st.flag{border-color:var(--bad)}
.st img{width:96px;height:auto;max-height:200px;object-fit:cover;object-position:top;border:1px solid var(--b);border-radius:4px;flex:none}.st .t{min-width:0;font-size:12px;overflow-wrap:anywhere}
.st b{font-size:13px}details{margin-top:3px}code{font:11px ui-monospace,monospace}.add{color:var(--ok)}.rem{color:var(--bad)}.cmp{background:#fb923c22;padding:8px 12px;border-radius:8px;margin:8px 0}
</style></head><body>
<h1>Crawl ${RUN}</h1><div class="sub" id="sub"></div><div id="cmp"></div>
<div class="bar"><input type="search" id="q" placeholder="Find an app"><span id="flagbox"></span><label><input type="checkbox" id="onlyflag"> only apps with flags</label><label><input type="checkbox" id="onlysteps"> only flagged steps</label><select id="combo"><option value="">all sizes and themes</option></select></div>
<table><thead><tr id="head"></tr></thead><tbody id="rows"></tbody></table>
<script>
const SUMS=${JSON.stringify(sums.map((s) => ({ app: s.app, key: s.key, size: s.size, theme: s.theme, steps: s.steps, states: s.states, flags: s.flags, flagged: s.flaggedSteps, failed: s.openFailed, ms: s.ms, drift: s.drift, left: s.leftApp })))},META=${JSON.stringify(meta)},CMP=${JSON.stringify(compare ?? null)};
const $=(i)=>document.getElementById(i),esc=(s)=>String(s??"").replace(/[&<>"]/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const on=new Set(),loaded={};let sort="app",desc=false;
const tot=SUMS.reduce((a,s)=>(a.steps+=s.steps,a.flagged+=s.flagged,a.ms+=s.ms,a),{steps:0,flagged:0,ms:0});
$("sub").textContent=SUMS.length+" runs of "+new Set(SUMS.map(s=>s.app)).size+" apps, "+tot.steps+" steps, "+tot.flagged+" flagged, "+Math.round(tot.ms/1000)+" s of crawling. Click a row for its timeline.";
if(CMP)$("cmp").innerHTML='<div class="cmp"><b>Against '+esc(CMP.against)+':</b> '+CMP.deltas.length+' combos changed, '+CMP.added.length+' new, '+CMP.missing.length+' missing.<details><summary>Details</summary>'+CMP.deltas.map(d=>'<div><code>'+esc(d.key)+'</code> steps '+d.steps.join(" to ")+', '+d.actions+' actions, '+d.states+' states, '+d.ui+' UI, '+d.data+' data, '+d.shots+' screenshots '+esc(d.notes.slice(0,3).join("; "))+'</div>').join("")+'</details></div>';
$("flagbox").innerHTML=META.flags.map(f=>'<label><input type="checkbox" data-f="'+f+'"> '+f+' ('+SUMS.reduce((n,s)=>n+(s.flags[f]||0),0)+')</label>').join(" ");
$("combo").innerHTML+=[...new Set(SUMS.map(s=>s.size+"-"+s.theme))].map(c=>'<option>'+c+'</option>').join("");
const cols=[["app","App"],["combo","Size / theme"],["steps","Steps"],["states","States"],["flagged","Flagged"],["flags","Flags"],["ms","Time"]];
$("head").innerHTML=cols.map(([k,t])=>'<th data-k="'+k+'">'+t+'</th>').join("");
$("head").onclick=(e)=>{const k=e.target.dataset.k;if(!k)return;desc=sort===k?!desc:false;sort=k;draw()};
document.querySelectorAll("input,select").forEach(i=>i.addEventListener("input",(e)=>{if(e.target.dataset.f)e.target.checked?on.add(e.target.dataset.f):on.delete(e.target.dataset.f);draw()}));
const pills=(f)=>Object.entries(f).map(([k,v])=>'<span class="pill f">'+k+' '+v+'</span>').join("")||'<span class="ok">clean</span>';
function draw(){
  const q=$("q").value.toLowerCase(),combo=$("combo").value;
  let rows=SUMS.filter(s=>(!q||s.app.toLowerCase().includes(q))&&(!combo||s.size+"-"+s.theme===combo)&&(!$("onlyflag").checked||s.flagged)&&[...on].every(f=>s.flags[f]));
  const val=(s)=>sort==="combo"?s.size+s.theme:sort==="flags"?Object.keys(s.flags).length:s[sort];
  rows=rows.sort((a,b)=>(val(a)>val(b)?1:-1)*(desc?-1:1));
  $("rows").innerHTML=rows.map(s=>'<tr class="app" data-key="'+s.key+'"><td>'+esc(s.app)+(s.failed?' <span class="pill f">did not open</span>':"")+'</td><td>'+s.size+' '+s.theme+'</td><td class="n">'+s.steps+'</td><td class="n">'+s.states+'</td><td class="n">'+s.flagged+'</td><td>'+pills(s.flags)+'</td><td class="n">'+(s.ms/1000).toFixed(0)+' s</td></tr>'+(loaded[s.key]?'<tr><td colspan="7" id="t-'+s.key.replace(/\\W/g,"_")+'"></td></tr>':"")).join("");
  for(const s of rows)if(loaded[s.key])timeline(s.key);
}
$("rows").onclick=(e)=>{const tr=e.target.closest("tr.app");if(!tr)return;const k=tr.dataset.key;
  if(loaded[k]){delete loaded[k];return draw()}
  const sc=document.createElement("script");sc.src=k+"/steps.js";sc.onload=()=>draw();document.head.appendChild(sc)};
window.__steps=(k,st)=>{loaded[k]=st};
function timeline(k){
  const td=$("t-"+k.replace(/\\W/g,"_"));if(!td)return;const only=$("onlysteps").checked;
  td.innerHTML='<div class="tl">'+loaded[k].filter(s=>!only||s.flags.length).map(s=>'<div class="st'+(s.flags.length?' flag':"")+'"><a href="'+k+'/'+s.shot+'" target="_blank"><img loading="lazy" src="'+k+'/'+s.shot+'"></a><div class="t"><b>#'+s.n+' '+esc(s.action.kind)+' '+esc(s.target?s.target.role+' "'+s.target.name+'"':"")+'</b> <span style="opacity:.6">'+s.ms+' ms '+esc(s.route)+'</span><br>'
   +s.flags.map(f=>'<span class="pill f" title="'+esc(f.note)+'">'+f.flag+'</span>').join("")+s.flags.map(f=>'<div><code>'+esc(f.note)+'</code></div>').join("")
   +'<details><summary>UI +'+s.ui.added.length+' -'+s.ui.removed.length+'</summary><code>'+s.ui.added.slice(0,25).map(l=>'<div class="add">+ '+esc(l)+'</div>').join("")+s.ui.removed.slice(0,25).map(l=>'<div class="rem">- '+esc(l)+'</div>').join("")+'</code></details>'
   +'<details><summary>Data '+s.dataChanges+'</summary><code>'+s.data.slice(0,20).map(c=>'<div>'+esc(c.path)+': '+esc(JSON.stringify(c.before))+' to '+esc(JSON.stringify(c.after)).slice(0,160)+'</div>').join("")+'</code></details>'
   +(s.egress.length?'<div>egress: '+esc(s.egress.join(", "))+'</div>':"")+'</div></div>').join("")+'</div>';
}
draw();
</script></body></html>`);
console.log(`bundle: ${join(dir, "index.html")} (${sums.length} runs, ${sums.reduce((n, s) => n + s.steps, 0)} steps, ${sums.reduce((n, s) => n + s.flaggedSteps, 0)} flagged)`);
if (has("zip")) { const z = spawnSync("zip", ["-qr", `${RUN}.zip`, RUN], { cwd: ROOT, stdio: "inherit" }); console.log(z.status === 0 ? `zip: ${join(ROOT, `${RUN}.zip`)}` : "zip failed (is `zip` installed?)"); }
