#!/usr/bin/env node
// Per-test-file durations (ADR 0089): one vitest run with the built-in json reporter, cached (git-ignored) in .cache/test-durations.json,
// then the slowest N files. `node scripts/test-durations.mjs [--top 30] [--report-only] [-- vitest args]`
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const OUT = '.cache/test-durations.json', RAW = '.cache/vitest-raw.json'

// Pure: vitest json report -> [{file, ms, tests, setupMs}] slowest first.
export function slowest(report, n = 30) {
  return report.testResults.map((f) => {
    const ms = f.endTime - f.startTime, tests = f.assertionResults.length
    const inTests = f.assertionResults.reduce((a, t) => a + (t.duration || 0), 0)
    return { file: f.name.replace(process.cwd() + '/', ''), ms: Math.round(ms), tests, setupMs: Math.max(0, Math.round(ms - inTests)) }
  }).sort((a, b) => b.ms - a.ms).slice(0, n)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), top = +(a[a.indexOf('--top') + 1] || 30), rest = a.includes('--') ? a.slice(a.indexOf('--') + 1) : []
  mkdirSync('.cache', { recursive: true })
  if (!a.includes('--report-only')) spawnSync('npx', ['vitest', 'run', '--reporter=json', `--outputFile=${RAW}`, ...rest], { stdio: 'inherit' })
  const rows = slowest(JSON.parse(readFileSync(RAW, 'utf8')), top)
  writeFileSync(OUT, JSON.stringify(rows, null, 1))
  for (const r of rows) console.log(`${(r.ms / 1000).toFixed(1).padStart(6)}s  ${String(r.tests).padStart(4)} tests  ${(r.setupMs / 1000).toFixed(1).padStart(6)}s outside tests  ${r.file}`)
}
