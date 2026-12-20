#!/usr/bin/env node
// pregate: the release gate's checks minus the push (scripts/mirror.sh), incremental. ADR 0059 (tooling only).
//   node scripts/pregate.mjs [--all] [--only name,name] [--list] [--fast]
//   --fast: static checks + vitest only (no build, no e2e) for quick re-checks. Refuses to start while gradle/xcodebuild/qemu runs (load makes vitest time out).
// Stages run in order; steps inside a stage run in parallel. A step is skipped when the fingerprint of its inputs equals the one of its last
// green run, so a rerun after a failure resumes at the failed step, and a docs-only change skips build and e2e. State and caches live in
// ~/.cache/utopia-pregate (never the temp tree). --all ignores the state. node_modules is cloned (APFS) from a copy keyed by the lock hash.
import { spawn, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, createWriteStream } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(new URL('..', import.meta.url).pathname)
const HOME = process.env.PREGATE_HOME || join(homedir(), '.cache', 'utopia-pregate')
const KEY = createHash('sha1').update(ROOT).digest('hex').slice(0, 10)
const STATE = join(HOME, `state-${KEY}.json`), LOGS = join(HOME, 'logs'), C = join(HOME, 'tool-caches')
mkdirSync(LOGS, { recursive: true }); mkdirSync(C, { recursive: true })
const args = process.argv.slice(2)
const ALL = args.includes('--all'), only = (args.includes('--only') ? args[args.indexOf('--only') + 1] || '' : '').split(',').filter(Boolean)

const CODE = ['src/', 'packages/', 'spec/', 'contracts/', 'apps/', 'scripts/', 'targets/', 'public/', 'assets/', 'app.config.ts', 'tsconfig', 'package.json', 'package-lock.json', 'babel', 'metro', 'eslint', 'knip', '.gitleaks.toml']
const TESTS = [...CODE, 'test/', 'vitest']
const E2E = [...CODE, 'e2e/', 'test/e2e', 'playwright.config.ts']
const npm = (s, extra = []) => ['npm', ['run', '-s', s, ...(extra.length ? ['--', ...extra] : [])]]
const tsb = join(C, `tsc-${KEY}.tsbuildinfo`), esc = join(C, `eslint-${KEY}`)
const STAGES = [
  [{ name: 'install', inputs: ['package-lock.json'], run: install }],
  [
    { name: 'typecheck', inputs: CODE, cmd: npm('typecheck', ['--incremental', '--tsBuildInfoFile', tsb]) },
    { name: 'size:code', inputs: CODE, cmd: npm('size:code') },
    { name: 'contracts:check', inputs: CODE, cmd: npm('contracts:check') },
    { name: 'lint', inputs: CODE, cmd: ['npx', ['expo', 'lint', '--', '--cache', '--cache-location', esc]] },
    { name: 'knip', inputs: CODE, cmd: npm('knip') },
    { name: 'brand', inputs: CODE, cmd: ['npx', ['-s', 'tsx', 'scripts/brand-check.mts']] },
    { name: 'actionlint', inputs: ['.github/'], cmd: ['actionlint', []] },
  ],
  [{ name: 'vitest', inputs: TESTS, cmd: ['npx', ['vitest', 'run']] }],
  [{ name: 'build', inputs: CODE, cmd: ['sh', ['-c', 'npm run -s games && npm run -s build:web && cp dist/index.html dist/404.html && scripts/scan-release.sh dist && node scripts/budget.mjs dist public/toolpack && npm run -s bundle:check && . scripts/gate-steps.sh && gate_web_debug_build']] }],
  [{ name: 'e2e', inputs: E2E, needs: ['build'], cmd: npm('e2e') }], // own stage: both suites serve dist on :8095/:8094, so parallel runs die with EADDRINUSE
  [
    { name: 'e2e-apps', inputs: E2E, needs: ['build'], cmd: ['npx', ['playwright', 'test', '--project=apps', '--output=review/e2e-apps']] },
  ],
]

const FAST = args.includes('--fast')
if (FAST) STAGES.length = 3
if (args.includes('--list')) { for (const s of STAGES) console.log(s.map((x) => x.name).join(' | ')); process.exit(0) }

if (!args.includes('--list')) {
  const busy = execFileSync('ps', ['-axo', 'comm='], { encoding: 'utf8' }).split('\n').map((l) => l.split('/').pop().trim()).filter((c) => /^(gradle|java.*[Gg]radle|xcodebuild|qemu-system.*)$/.test(c) || c.startsWith('qemu-system') || c.toLowerCase().includes('gradledaemon'))
  if (busy.length) { console.error(`pregate: refusing to start, load makes vitest time out; stop first: ${[...new Set(busy)].join(', ')}`); process.exit(2) }
}
const sh = (c, a) => execFileSync(c, a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 })
function fingerprint(prefixes) {
  const files = sh('git', ['ls-files', '-co', '--exclude-standard', '-z']).split('\0').filter((f) => f && prefixes.some((p) => f.startsWith(p)) && existsSync(join(ROOT, f)))
  const h = createHash('sha1')
  const out = execFileSync('git', ['hash-object', '--stdin-paths'], { cwd: ROOT, input: files.join('\n') + '\n', encoding: 'utf8' }).split('\n')
  files.forEach((f, i) => h.update(f + ':' + out[i] + '\n'))
  return h.digest('hex')
}
const state = !ALL && existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {}
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 1))

async function install() {
  const lock = createHash('sha1').update(readFileSync(join(ROOT, 'package-lock.json'))).digest('hex').slice(0, 16)
  const cache = join(HOME, 'node_modules', lock), nm = join(ROOT, 'node_modules')
  const stamp = join(nm, '.pregate-lock')
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === lock) return 0
  if (existsSync(cache)) { rmSync(nm, { recursive: true, force: true }); execFileSync('cp', ['-cR', cache, nm]); return 0 } // APFS clone
  const code = await exec('npm', ['ci', '--no-audit', '--no-fund'], 'install')
  if (code) return code
  writeFileSync(stamp, lock); mkdirSync(join(HOME, 'node_modules'), { recursive: true })
  execFileSync('cp', ['-cR', nm, cache]); return 0
}
function exec(cmd, a, name) {
  return new Promise((res) => {
    const log = createWriteStream(join(LOGS, `${name.replace(/\W/g, '_')}.log`))
    const p = spawn(cmd, a, { cwd: ROOT, env: { ...process.env, FORCE_COLOR: '0' } })
    p.stdout.pipe(log, { end: false }); p.stderr.pipe(log); p.on('error', (e) => { log.write(String(e)); res(127) }); p.on('close', (c) => res(c ?? 1))
  })
}
const tail = (n) => { try { return readFileSync(join(LOGS, `${n.replace(/\W/g, '_')}.log`), 'utf8').split('\n').slice(-25).join('\n') } catch { return '' } }

const t0 = Date.now(); let failed = []
for (const stage of STAGES) {
  const todo = stage.filter((s) => !only.length || only.includes(s.name))
  await Promise.all(todo.map(async (s) => {
    const fp = fingerprint(s.inputs)
    if (state[s.name] === fp) return console.log(`pregate: ${s.name} skipped (unchanged)`)
    const t = Date.now(); console.error(`pregate: ${s.name}`)
    const code = s.run ? await s.run() : await exec(s.cmd[0], s.cmd[1], s.name)
    if (code) { failed.push(s.name); delete state[s.name]; console.error(`pregate: ${s.name} FAILED\n${tail(s.name)}`) }
    else { state[s.name] = fp; console.error(`pregate: ${s.name} ok ${Math.round((Date.now() - t) / 1000)}s`) }
    save()
  }))
  if (failed.length) break
}
console.log(failed.length ? `pregate: FAILED ${failed.join(', ')} (logs ${LOGS}); fix and rerun to resume` : `pregate: green in ${Math.round((Date.now() - t0) / 1000)}s`)
process.exit(failed.length ? 1 : 0)
