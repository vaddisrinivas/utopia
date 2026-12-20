#!/usr/bin/env bash
# pq-doctor: set pueue default group to 4 parallel and list stuck jobs (running >30 min with no CPU, or a `tail -f --pid` wait) with the kill command. Read-only except the parallel setting.
export RUST_LOG=warn; root=$(cd "$(dirname "$0")/.." && pwd)
pueue parallel 4 >/dev/null 2>&1 && echo "pueue parallel: 4"
pueue status --json | python3 -c '
import json,sys,subprocess,datetime as d
out=[]
for t in json.load(sys.stdin)["tasks"].values():
    r=t["status"].get("Running")
    if not r: continue
    st=d.datetime.fromisoformat(r["start"]); now=d.datetime.now(st.tzinfo)
    pid=subprocess.run(["pgrep","-P",str(r.get("pid",0))],capture_output=True,text=True).stdout.split()+[str(r.get("pid",0))]
    cpu=sum(float(x or 0) for x in subprocess.run(["ps","-o","%cpu=","-p",",".join(pid)],capture_output=True,text=True).stdout.split())
    out.append({"id":t["id"],"command":t["command"],"status":"Running","startedMin":(now-st).total_seconds()/60,"cpu":cpu})
print(json.dumps(out))' | npx tsx -e 'import{stuckJobs}from"'"$root"'/scripts/plumb.mts";import{readFileSync}from"node:fs";const s=stuckJobs(JSON.parse(readFileSync(0,"utf8")));for(const{job,why}of s)console.log(`stuck job ${job.id} (${why}): pueue kill ${job.id}`);if(!s.length)console.log("no stuck jobs")'
