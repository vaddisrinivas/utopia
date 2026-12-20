// Lists every align:"center" in system apps and classifies it.
// bug = centred Row inside a non-primary Button (alignSelf centres the body, so rows look indented).
// Centred Columns (tiles) and primary buttons are left as 'review'.
// Allowed ones live in scripts/align-allow.json as "file#id".
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';

const dir = 'apps/system';
const allow: string[] = JSON.parse(readFileSync('scripts/align-allow.json', 'utf8')).allow;
const out: {file: string; id: string; comp: string; parent: string; kind: string}[] = [];
for (const f of readdirSync(dir).filter((n) => n.endsWith('.utopia.json'))) {
  const doc = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  const comps: any[] = [];
  const walk = (v: any) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      if (typeof v.id === 'string' && typeof v.component === 'string') comps.push(v);
      Object.values(v).forEach(walk);
    }
  };
  walk(doc);
  const byId = new Map(comps.map((c) => [c.id, c]));
  const parent = new Map<string, any>();
  for (const c of comps) {
    const kids = [c.child, c.content, c.trigger, ...(Array.isArray(c.children) ? c.children : [c.children?.componentId])];
    for (const k of kids) if (typeof k === 'string' && byId.has(k)) parent.set(k, c);
  }
  for (const c of comps.filter((c) => c.align === 'center')) {
    const p = parent.get(c.id);
    const key = `${f}#${c.id}`;
    const bodyOfButton = p?.component === 'Button' && p.variant !== 'primary' && c.component === 'Row';
    const kind = allow.includes(key) ? 'allowed' : bodyOfButton ? 'bug' : 'review';
    out.push({file: f, id: c.id, comp: c.component, parent: p?.component ?? '-', kind});
  }
}
for (const o of out) console.log(`${o.kind}\t${o.file}#${o.id}\t${o.comp} in ${o.parent}`);
if (process.argv.includes('--check') && out.some((o) => o.kind === 'bug')) process.exit(1);
