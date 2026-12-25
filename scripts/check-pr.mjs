#!/usr/bin/env node
// check:pr (ADR 0089): the checks a scoped PR needs, from the diff vs the merge-base with origin/main. The full suite stays in the release gate.
// Steps: typecheck, eslint on changed files, vitest related to the diff, contracts + docs current, size:code. Prints wall time per step.
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { affected, explain } from './affected.mjs'
import { edges } from './pkg-graph.mjs'

const CODE = /\.(m?[jt]sx?|json)$/
const LINT = /\.(m?[jt]sx?)$/
// Named the other way round, so that a new folder is code until shown otherwise (desktop, modules, plugins and games once passed as docs).
const DOCS = /^(docs\/|LICENSE)|\.md$/

// Every app is in the catalog and the catalog reaches nearly every test, so `vitest related` on one app file runs the whole suite. test/apps-usage.json
// (ADR 0096) says which tests read each app: those that read it, or all of them. apps/system/ is the shell's own code and keeps `related`.
const APP = /^apps\/([^/]+)\.utopia\.json$/
export function appTests(files, usage = JSON.parse(readFileSync('test/apps-usage.json', 'utf8'))) {
  const ids = files.map((f) => APP.exec(f)?.[1])
  if (!ids.length || ids.includes(undefined)) return null
  return Object.entries(usage).filter(([t, u]) => /\.test\.tsx?$/.test(t) && (u === 'all' || (Array.isArray(u) && ids.some((id) => u.includes(id))))).map(([t]) => t).sort()
}

// Pure: which steps a set of changed files needs. Each step is [name, cmd, args].
export function plan(files) {
  const code = files.filter((f) => !DOCS.test(f))
  if (!code.length) return [['docs-only', 'true', []]]
  const lint = files.filter((f) => LINT.test(f))
  // WS3: an apps-only diff skips the project-wide typecheck (no tsc -b yet, so a package-scoped typecheck is not possible); every other kind keeps it.
  const steps = affected(files, new Map()).kind === 'apps' ? [] : [['typecheck', 'npx', ['tsgo', '--noEmit']]] // the native preview, as lane.sh and the merge step use: 14 to 22 s where tsc took 113 to 123
  if (lint.length) steps.push(['lint', 'npx', ['eslint', '--cache', ...lint]])
  const rel = files.filter((f) => CODE.test(f) && /^(src|packages|apps|scripts|test|desktop|modules|plugins|games)\//.test(f))
  const apps = appTests(rel)
  if (apps) steps.push(['vitest related', 'npx', ['vitest', 'run', '--passWithNoTests', ...apps]])
  else if (rel.length) steps.push(['vitest related', 'npx', ['vitest', 'related', '--run', '--passWithNoTests', ...rel]])
  steps.push(['contracts', 'npm', ['run', '-s', 'contracts:check']], ['docs current', 'npm', ['run', '-s', 'docs', '--', '--check']], ['size:code', 'npm', ['run', '-s', 'size:code']])
  return steps
}

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim()
function changed() {
  const range = process.argv.slice(2).find((a) => !a.startsWith('--'))
  if (range) return git("diff", "--name-only", "--diff-filter=d", range).split("\n").filter(Boolean) // explicit range, for timing a past diff
  const base = ['origin/main', 'origin/master', 'main', 'master'].find((r) => { try { git('rev-parse', '--verify', r); return true } catch { return false } })
  const mb = git('merge-base', base, 'HEAD')
  const out = git('diff', '--name-only', '--diff-filter=d', mb, 'HEAD') + '\n' + git('diff', '--name-only', '--diff-filter=d', 'HEAD')
  return [...new Set(out.split('\n').filter(Boolean))]
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = changed(), t0 = Date.now(), times = []
  console.log(`check:pr: ${files.length} changed files`)
  if (process.argv.includes('--explain')) console.log(explain(affected(files, edges(process.cwd(), { tests: true }))))
  for (const [name, cmd, args] of plan(files)) {
    const s = Date.now(), r = spawnSync(cmd, args, { stdio: 'inherit' })
    times.push(`${name} ${((Date.now() - s) / 1000).toFixed(1)}s`)
    if (r.status) { console.error(`check:pr FAILED at ${name} (${times.join(', ')})`); process.exit(r.status || 1) }
  }
  console.log(`check:pr ok in ${((Date.now() - t0) / 1000).toFixed(1)}s: ${times.join(', ')}`)
}
