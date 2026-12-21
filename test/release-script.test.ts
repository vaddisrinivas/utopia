import { describe, it, expect, beforeEach } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, chmodSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Hermetic: a throwaway repo, stub gh/curl/git-remote via PATH, stage commands stubbed via REL_CMD_*. Nothing real is pushed.
let R = '', env: Record<string, string> = {}
const sh = (c: string, cwd = R) => execFileSync('bash', ['-c', c], { cwd, encoding: 'utf8' })
const run = (...a: string[]) => spawnSync('bash', ['scripts/release.sh', ...a], { cwd: R, env: { ...process.env, ...env }, encoding: 'utf8' })
beforeEach(() => {
  R = mkdtempSync(join(tmpdir(), 'rel-')); const bin = join(R, 'bin'); mkdirSync(bin); mkdirSync(join(R, 'scripts'))
  copyFileSync(join(__dirname, '../scripts/release.sh'), join(R, 'scripts/release.sh'))
  writeFileSync(join(R, 'package.json'), '{"version":"9.9.9"}'); writeFileSync(join(R, 'app.json'), '{"expo":{"version":"9.9.9"}}')
  const stub = (n: string, body: string) => { writeFileSync(join(bin, n), `#!/bin/bash\necho "${n} $*" >>"${R}/calls.log"\n${body}\n`); chmodSync(join(bin, n), 0o755) }
  stub('gh', 'case "$1" in run) [ "$2" = list ] && echo 4242; exit 0;; *) exit 0;; esac')
  stub('curl', 'echo 9.9.9')
  stub('mirror', 'exit 0')
  sh('git init -q -b master && git config user.email a@example.com && git config user.name t && git add package.json app.json scripts && git commit -qm init && git remote add origin ' + R + '/o.git && git init -q --bare o.git && git push -q origin master:main 2>/dev/null; git commit -q --allow-empty -m "snap\n\nMirror-Of: ' + '0'.repeat(40) + '"; git push -q origin master:main')
  env = { PATH: `${bin}:${process.env.PATH}`, RELEASE_STATE_DIR: join(R, 'state'), REL_CMD_build: 'true', REL_CMD_vitest: 'true', REL_CMD_bundle: 'true', REL_CMD_pregate: 'true', REL_CMD_smoke: 'true', REL_CMD_mirror: 'mirror', REL_CMD_ipa: 'true' }
})
describe('release.sh', () => {
  it('dry passes and records the sha', () => {
    const r = run('v9.9.9', '--dry'); expect(r.status).toBe(0); expect(r.stdout).toMatch(/PASS build[\s\S]*PASS mirror-dry/)
    expect(JSON.parse(readFileSync(join(R, 'state/v9.9.9.json'), 'utf8')).dry_sha).toBe(sh('git rev-parse HEAD').trim())
  })
  it('dry reports FAIL with first error and skips mirror', () => {
    env.REL_CMD_vitest = 'echo "Error: boom"; exit 1'; const r = run('v9.9.9', '--dry')
    expect(r.status).toBe(1); expect(r.stdout).toMatch(/FAIL vitest \(Error: boom\)/); expect(r.stdout).toMatch(/SKIP mirror-dry/)
  })
  it('go refuses without dry, on moved HEAD, on dirty tree, without a flag', () => {
    expect(run('v9.9.9', '--go').stderr).toMatch(/no passing --dry/)
    run('v9.9.9', '--dry'); sh('git commit -q --allow-empty -m more'); expect(run('v9.9.9', '--go').stderr).toMatch(/no passing --dry/)
    run('v9.9.9', '--dry'); writeFileSync(join(R, 'package.json'), '{"version":"9.9.9","x":1}'); expect(run('v9.9.9', '--go').stderr).toMatch(/dirty/)
    expect(run('v9.9.9').status).toBe(2)
  })
  it('go runs every step, never force-pushes, and a re-run skips done steps', () => {
    run('v9.9.9', '--dry'); const r = run('v9.9.9', '--go'); expect(r.stdout + r.stderr).toMatch(/released v9\.9\.9/)
    expect(r.stderr).toMatch(/ABOUT TO: annotated tag/); expect(sh('git tag -l v9.9.9').trim()).toBe('v9.9.9')
    const calls = readFileSync(join(R, 'calls.log'), 'utf8'); expect(calls).toMatch(/gh workflow run release.yml --ref main -f tag=v9.9.9/); expect(calls).toMatch(/gh run watch 4242 --exit-status/); expect(calls).not.toMatch(/force|-f origin/)
    const n = calls.split('\n').filter((l) => l.startsWith('gh workflow')).length
    const r2 = run('v9.9.9', '--go'); expect(r2.stdout).toMatch(/SKIP gh workflow run/); expect(readFileSync(join(R, 'calls.log'), 'utf8').split('\n').filter((l) => l.startsWith('gh workflow')).length).toBe(n)
  })
  it('resumes at the failed step (watch fails, then passes) reusing the run id', () => {
    run('v9.9.9', '--dry'); writeFileSync(join(R, 'bin/gh'), `#!/bin/bash\necho "gh $*" >>"${R}/calls.log"\n[ "$2" = list ] && echo 4242\n[ "$2" = watch ] && [ ! -f "${R}/ok" ] && exit 1\nexit 0\n`)
    const r = run('v9.9.9', '--go'); expect(r.status).toBe(1); expect(r.stdout).toMatch(/FAIL gh run watch/)
    writeFileSync(join(R, 'ok'), ''); const r2 = run('v9.9.9', '--go'); expect(r2.status).toBe(0); expect(r2.stdout).toMatch(/SKIP gh workflow run/)
    expect(existsSync(join(R, 'state/v9.9.9.json'))).toBe(true)
  })
})
