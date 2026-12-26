import { describe, it, expect, beforeEach } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, chmodSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Hermetic: a throwaway repo, stub gh/curl/git-remote via PATH, stage commands stubbed via REL_CMD_*. Nothing real is pushed.
let R = '', env: Record<string, string> = {}
// the caller's release settings (RELEASE_*, MIRROR_*, REL_*) must not reach the script under test
const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(RELEASE|MIRROR|REL)_/.test(k)))
const sh = (c: string, cwd = R) => execFileSync('bash', ['-c', c], { cwd, encoding: 'utf8' })
const run = (...a: string[]) => spawnSync('bash', ['scripts/release.sh', ...a], { cwd: R, env: { ...base, ...env } as NodeJS.ProcessEnv, encoding: 'utf8' })
beforeEach(() => {
  R = mkdtempSync(join(tmpdir(), 'rel-')); const bin = join(R, 'bin'); mkdirSync(bin); mkdirSync(join(R, 'scripts'))
  copyFileSync(join(__dirname, '../scripts/release.sh'), join(R, 'scripts/release.sh'))
  writeFileSync(join(R, 'package.json'), '{"version":"9.9.9"}'); writeFileSync(join(R, 'app.json'), '{"expo":{"version":"9.9.9"}}')
  const stub = (n: string, body: string) => { writeFileSync(join(bin, n), `#!/bin/bash\necho "${n} $*" >>"${R}/calls.log"\n${body}\n`); chmodSync(join(bin, n), 0o755) }
  stub('gh', 'case "$1" in run) [ "$2" = list ] && echo 4242; exit 0;; *) exit 0;; esac')
  stub('curl', `echo '{"version":"9.9.9"}'`)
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
  it('RELEASE_OWNER_SKIP: go runs without a dry pass, says so, and records none; empty is as today', () => {
    writeFileSync(join(R, 'bin/mirror'), `#!/bin/bash\n[ -z "$RELEASE_OWNER_SKIP" ] || echo "SKIP: every test (owner's decision: $RELEASE_OWNER_SKIP)" >&2\n`)
    env.RELEASE_OWNER_SKIP = ''; const no = run('v9.9.9', '--go'); expect(no.status).toBe(1); expect(no.stderr).toMatch(/no passing --dry/)
    env.RELEASE_OWNER_SKIP = 'ship it'; const r = run('v9.9.9', '--go'); expect(r.status).toBe(0)
    for (const s of ["SKIP dry run (owner's decision: ship it)", "SKIP: every test (owner's decision: ship it)"]) expect(r.stdout).toContain(s)
    expect(r.stderr).toContain("SKIP dry run (owner's decision: ship it)")
    expect(JSON.parse(readFileSync(join(R, 'state/v9.9.9.json'), 'utf8'))).not.toHaveProperty('dry_sha')
    delete env.RELEASE_OWNER_SKIP; expect(run('v9.9.9', '--go').stderr).toMatch(/no passing --dry/)
  })
  it('RELEASE_STOP_BEFORE=tag stops after CI; a re-run without it resumes, keeping the done steps even with no dry_sha', () => {
    Object.assign(env, { RELEASE_OWNER_SKIP: 'ship it', RELEASE_STOP_BEFORE: 'tag' })
    const r = run('v9.9.9', '--go'); expect(r.status).toBe(1); expect(r.stdout).toContain('STATUS: stopped before tag (asked); re-run --go resumes')
    expect(sh('git tag -l v9.9.9')).toBe(''); expect(readFileSync(join(R, 'calls.log'), 'utf8')).not.toMatch(/gh workflow run/)
    delete env.RELEASE_STOP_BEFORE; const r2 = run('v9.9.9', '--go'); expect(r2.status).toBe(0)
    expect(r2.stdout).toMatch(/SKIP mirror\.sh master --push \(already done\)[\s\S]*SKIP CI passes[\s\S]*PASS annotated tag/)
  })
  it('go runs every step, never force-pushes, and a re-run skips done steps', () => {
    run('v9.9.9', '--dry'); const r = run('v9.9.9', '--go'); expect(r.stdout + r.stderr).toMatch(/released v9\.9\.9/)
    expect(r.stderr).toMatch(/ABOUT TO: annotated tag/); expect(sh('git tag -l v9.9.9').trim()).toBe('v9.9.9')
    const calls = readFileSync(join(R, 'calls.log'), 'utf8'); expect(calls).toMatch(/gh workflow run release.yml --ref main -f tag=v9.9.9/); expect(calls).toMatch(/gh run watch 4242 --exit-status/); expect(calls).toMatch(/gh run list --workflow ci\.yml[^]*gh run watch[^]*gh workflow run release/); expect(calls).not.toMatch(/force|-f origin/)
    const n = calls.split('\n').filter((l) => l.startsWith('gh workflow')).length
    const r2 = run('v9.9.9', '--go'); expect(r2.stdout).toMatch(/SKIP gh workflow run/); expect(readFileSync(join(R, 'calls.log'), 'utf8').split('\n').filter((l) => l.startsWith('gh workflow')).length).toBe(n)
  })
  it('go does not dispatch the release while CI has not passed on the snapshot', () => {
    run('v9.9.9', '--dry'); writeFileSync(join(R, 'bin/gh'), `#!/bin/bash\necho "gh $*" >>"${R}/calls.log"\n[ "$2" = list ] && echo 4242\n[ "$2" = watch ] && exit 1\nexit 0\n`)
    const r = run('v9.9.9', '--go'); expect(r.status).toBe(1); expect(r.stdout).toMatch(/FAIL CI passes/); expect(readFileSync(join(R, 'calls.log'), 'utf8')).not.toMatch(/gh workflow run/)
  })
  it('resumes at the failed step (watch fails, then passes) reusing the run id', () => {
    run('v9.9.9', '--dry'); writeFileSync(join(R, 'bin/gh'), `#!/bin/bash\necho "gh $*" >>"${R}/calls.log"\n[ "$2" = list ] && echo 4242\n[ "$2" = watch ] && [ -f "${R}/dispatched" ] && [ ! -f "${R}/ok" ] && exit 1\n[ "$1" = workflow ] && touch "${R}/dispatched"\nexit 0\n`)
    const r = run('v9.9.9', '--go'); expect(r.status).toBe(1); expect(r.stdout).toMatch(/FAIL gh run watch/)
    writeFileSync(join(R, 'ok'), ''); const r2 = run('v9.9.9', '--go'); expect(r2.status).toBe(0); expect(r2.stdout).toMatch(/SKIP gh workflow run/)
    expect(existsSync(join(R, 'state/v9.9.9.json'))).toBe(true)
  })
  it('the live check asks version.json for the version (AUDIT285-28)', () => {
    writeFileSync(join(R, 'bin/curl'), `#!/bin/bash\ncase "$*" in *version.json*) echo '{"version":"9.9.9"}';; *) echo '<!doctype html>';; esac\n`)
    run('v9.9.9', '--dry'); expect(run('v9.9.9', '--go').stdout).toMatch(/released v9\.9\.9/)
  })
  it('a fix after a red CI is published and tagged afresh, and a tag on another commit is never reused (REL-5)', () => {
    writeFileSync(join(R, 'bin/mirror'), `#!/bin/bash\necho "mirror $*" >>"${R}/calls.log"\n[ "$1" = --push ] || exit 0\ngit push -q origin "$(git commit-tree 'HEAD^{tree}' -p origin/main -m "snap $(git rev-parse HEAD)" -m "Mirror-Of: $(git rev-parse HEAD)"):main"\n`)
    const gh = (watch: number) => writeFileSync(join(R, 'bin/gh'), `#!/bin/bash\necho "gh $*" >>"${R}/calls.log"\n[ "$2" = list ] && echo 4242\n[ "$2" = watch ] && exit ${watch}\nexit 0\n`)
    gh(1); run('v9.9.9', '--dry'); expect(run('v9.9.9', '--go').stdout).toMatch(/FAIL CI passes/); expect(sh('git tag -l v9.9.9')).toBe('') // red CI leaves no tag
    sh('git commit -q --allow-empty -m fix'); gh(0); run('v9.9.9', '--dry'); expect(run('v9.9.9', '--go').stdout).toMatch(/released v9\.9\.9/)
    expect(readFileSync(join(R, 'calls.log'), 'utf8').match(/mirror .*--push/g)).toHaveLength(2)
    expect(sh('git log -1 --format=%B v9.9.9')).toContain(sh('git rev-parse HEAD').trim())
    sh('git commit -q --allow-empty -m again'); run('v9.9.9', '--dry'); const r = run('v9.9.9', '--go'); expect(r.status).toBe(1); expect(r.stdout).toMatch(/already names another commit/)
  })
})

describe('release.sh --web: web and phone updates, no tag, no installers', () => {
  const calls = () => readFileSync(join(R, 'calls.log'), 'utf8')
  const stub = (n: string, body: string) => { writeFileSync(join(R, 'bin', n), `#!/bin/bash\necho "${n} $*" >>"${R}/calls.log"\n${body}\n`); chmodSync(join(R, 'bin', n), 0o755) }
  beforeEach(() => {
    copyFileSync(join(__dirname, '../scripts/gate-steps.sh'), join(R, 'scripts/gate-steps.sh'))
    sh('git add scripts/gate-steps.sh && git commit -qm gate')
    // the updates branch, and a clone of it where the signed files go
    sh('git push -q origin HEAD:refs/heads/updates && git clone -q --branch updates o.git up && git -C up config user.email a@example.com && git -C up config user.name t && git -C up remote remove origin') // as the real folder is: no remote of its own
    // mirror publishes a real snapshot; the live site serves what the updates branch holds on the remote
    stub('mirror', `[ "$1" = --push ] || exit 0\ngit push -q origin "$(git commit-tree 'HEAD^{tree}' -p origin/main -m snap -m "Mirror-Of: $(git rev-parse HEAD)"):main"`)
    stub('gh', `case "$1 $2" in "api "*) echo 2026-01-02T03:04:05Z;; "run list") if [ -f "${R}/dispatched" ]; then echo 2; else echo 1; fi;; "workflow run") touch "${R}/dispatched";; esac`)
    stub('curl', `u="\${@: -1}"; u="\${u%%\\?*}"; case "$u" in */version.json) echo '{"version":"9.9.9"}';; */updates/*) git -C "${R}/o.git" show "updates:\${u#*/updates/}";; esac`)
    stub('wrapper', 'UTOPIA_UPDATE_KEYS_DIR=/very/secret/keys exec "$@"')
    stub('tsx', `while [ $# -gt 0 ]; do case "$1" in --out) out=$2;; --key) echo "reading $2";; esac; shift; done\nmkdir -p "$out/files"; echo bundle >"$out/files/abc.js"; for r in ios-1 android-1; do echo '{"url":"https://x.test/updates/files/abc.js"}' >"$out/$r"; done; echo '{}' >"$out/kept.json"`)
    Object.assign(env, { RELEASE_UPDATES_DIR: join(R, 'up'), RELEASE_LIVE_URL: 'https://x.test', REL_CMD_export: 'mkdir -p "$EXPORT"', REL_CMD_wrapper: 'wrapper', REL_CMD_tsx: join(R, 'bin/tsx'), REL_CI_WAIT: '0', REL_LIVE_WAIT: '0' })
  })
  it('refuses without a passing --dry on this HEAD, even with the owner skip', () => {
    env.RELEASE_OWNER_SKIP = 'ship it'
    const r = run('v9.9.9', '--web'); expect(r.status).toBe(1); expect(r.stderr).toMatch(/no passing --dry/)
  })
  it('publishes, signs, pushes the updates branch, deploys and compares the live files; no tag, no key path printed', () => {
    run('v9.9.9', '--dry'); const r = run('v9.9.9', '--web'); expect(r.status, r.stdout + r.stderr).toBe(0); expect(r.stdout).toContain('STATUS: released v9.9.9')
    expect(sh('git --git-dir o.git log -1 --format=%s updates').trim()).toBe('Signed updates 9.9.9')
    expect(calls()).toMatch(/tsx scripts\/update\.mts --key .* --installer-date 2026-01-02T03:04:05Z/)
    expect(calls()).toMatch(/gh workflow run pages\.yml --ref main/); expect(calls()).not.toMatch(/release\.yml|--force/); expect(sh('git tag -l')).toBe('')
    for (const f of ['ios-1', 'android-1', 'files/abc.js']) expect(calls()).toContain(`https://x.test/updates/${f}`)
    const logs = join(R, 'state/logs-v9.9.9'); expect(readFileSync(join(logs, 'web_sign.log'), 'utf8')).toContain('reading <keys>/work/year.key')
    const r2 = run('v9.9.9', '--web'); expect(r2.status).toBe(0); expect(r2.stdout).toMatch(/SKIP sign the phone updates \(already done\)/)
    expect(calls().match(/gh workflow run/g)).toHaveLength(1)
  })
  it('fails when a live file differs, and a re-run resumes at the live check', () => {
    const good = readFileSync(join(R, 'bin/curl'), 'utf8')
    stub('curl', `case "\${@: -1}" in *version.json*) echo '{"version":"9.9.9"}';; *) echo rewritten;; esac`)
    run('v9.9.9', '--dry'); const r = run('v9.9.9', '--web'); expect(r.status).toBe(1); expect(r.stdout).toMatch(/FAIL live check/)
    writeFileSync(join(R, 'bin/curl'), good); const r2 = run('v9.9.9', '--web'); expect(r2.status).toBe(0); expect(r2.stdout).toMatch(/SKIP sign the phone updates/)
  })
})
