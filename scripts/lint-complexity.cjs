// The complexity ratchet: ESLint's own `complexity` rule at 15, except for the functions named in complexity-allow.json with today's number.
// The list only shrinks: a function not in it, a higher number, a lower one not written down and an entry that is simple now all fail lint.
const path = require('node:path');
const { builtinRules } = require('eslint/use-at-your-own-risk');

const MAX = 15;
const core = builtinRules.get('complexity');
const keyName = (n) => n?.key && (n.key.name ?? n.key.value);
/** A function's name as the list writes it: its own, else what it is assigned to, else its place inside the nearest named one. */
function nameOf(node) {
  const p = node.parent;
  const own = node.id?.name ?? keyName(node) ?? (p?.type === 'VariableDeclarator' ? p.id.name : undefined) ?? keyName(p);
  if (own !== undefined) return String(own);
  for (let up = p; up; up = up.parent) {
    const outer = up.id?.name ?? keyName(up);
    if (outer !== undefined) return `${outer}>anon`;
  }
  return 'anon';
}

const rule = {
  meta: { type: 'suggestion', schema: [{ type: 'object' }], messages: core.meta.messages },
  create(context) {
    const file = path.relative(context.cwd, context.filename).split(path.sep).join('/');
    const listed = (context.options[0]?.allow?.[file] ?? []).map((e) => { const i = e.lastIndexOf(' '); return { name: e.slice(0, i), n: Number(e.slice(i + 1)) }; }).sort((a, b) => b.n - a.n);
    const found = [];
    const listener = core.create(Object.create(context, {
      options: { value: [{ max: MAX }] },
      report: { value: (r) => found.push({ node: r.node, loc: r.loc, name: nameOf(r.node), n: r.data.complexity }) },
    }));
    const after = listener['Program:exit'];
    return {
      ...listener,
      'Program:exit'(program) {
        after?.(program);
        const say = (at, message) => context.report({ node: at.node ?? program, loc: at.loc, message });
        for (const f of found.sort((a, b) => b.n - a.n)) {
          const i = listed.findIndex((e) => e.name === f.name);
          const was = i < 0 ? undefined : listed.splice(i, 1)[0].n;
          if (was === undefined) say(f, `complexity of '${f.name}' is ${f.n}, over ${MAX}: make it simpler`);
          else if (f.n > was) say(f, `complexity of '${f.name}' rose from ${was} to ${f.n}: make it simpler`);
          else if (f.n < was) say(f, `complexity of '${f.name}' is down to ${f.n}: lower its entry in scripts/complexity-allow.json`);
        }
        for (const e of listed) say({}, `'${e.name}' is no longer at ${e.n}: remove its entry from scripts/complexity-allow.json`);
      },
    };
  },
};
module.exports = { rules: { max: rule } };
