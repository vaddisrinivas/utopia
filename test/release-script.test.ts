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

describe('release.sh --fast and --rollback', () => {
  const calls = () => readFileSync(join(R, 'calls.log'), 'utf8')
  const stub = (n: string, body: string) => { writeFileSync(join(R, 'bin', n), `#!/bin/bash\necho "${n} $*" >>"${R}/calls.log"\n${body}\n`); chmodSync(join(R, 'bin', n), 0o755) }
  const put = (f: string, text: string) => { mkdirSync(join(R, f, '..'), { recursive: true }); writeFileSync(join(R, f), text); sh(`git add ${f} && git commit -qm "change ${f}"`) }
  const main = (f = '%B') => sh(`git --git-dir o.git log -1 --format=${f} main`).trim()
  const head = () => sh('git rev-parse HEAD').trim()
  const real = (f: string) => copyFileSync(join(__dirname, '../scripts', f), join(R, 'scripts', f))
  // a snapshot of HEAD on top of main; deployed (a release) unless said otherwise
  const publish = (deployed = true) => { sh('git push -q origin "$(git commit-tree \'HEAD^{tree}\' -p origin/main -m snap -m "Mirror-Of: $(git rev-parse HEAD)"):refs/heads/main"'); if (deployed) sh('echo "$(printf %03d $(cat deploys 2>/dev/null | wc -l)) $(git --git-dir o.git rev-parse main)" >>deploys') }
  beforeEach(() => {
    for (const f of ['gate-steps.sh', 'release-fast-refuse.txt', 'mirror-flags.sh']) real(f)
    put('shown.txt', 'one'); sh('git add scripts && git commit -qm scripts')
    publish()
    sh('git push -q origin HEAD:refs/heads/updates && git clone -q --branch updates o.git up && git -C up config user.email a@example.com && git -C up config user.name t')
    stub('mirror', `[ "$1" = --push ] || exit 0\necho "fast=$MIRROR_FAST" >>"${R}/calls.log"\ngit push -q origin "$(git commit-tree 'HEAD^{tree}' -p origin/main -m snap -m "Mirror-Of: $(git rev-parse HEAD)"):main"`)
    stub('gh', `case "$1 $2" in "api "*) echo 2026-01-02T03:04:05Z;; "run watch") [ "$3" != 2 ] || printf '%03d %s\\n' "$(cat "${R}/deploys" | wc -l)" "$(git -C "${R}/o.git" rev-parse main)" >>"${R}/deploys";; "run list") case "$*" in *success*) case "$*" in *pages.yml*) cat "${R}/deploys";; esac;; *ci.yml*) echo 777;; *) if [ -f "${R}/dispatched" ]; then echo 2; rm "${R}/dispatched"; else echo 1; fi;; esac;; "workflow run") touch "${R}/dispatched";; esac`)
    stub('curl', `u="\${@: -1}"; u="\${u%%\\?*}"; case "$u" in */version.json) echo '{"version":"9.9.9"}';; */updates/*) git -C "${R}/o.git" show "updates:\${u#*/updates/}";; esac`)
    stub('wrapper', 'UTOPIA_UPDATE_KEYS_DIR=/very/secret/keys exec "$@"')
    // the "bundle" is the source's shown.txt, so the signed file says which source it came from
    stub('tsx', `while [ $# -gt 0 ]; do case "$1" in --out) out=$2;; --from) from=$2;; esac; shift; done\nmkdir -p "$out/files"; cp "$from/shown.txt" "$out/files/abc.js"; for r in ios-1 android-1; do echo "{\\"url\\":\\"https://x.test/updates/files/abc.js\\",\\"at\\":\\"$RANDOM$RANDOM\\"}" >"$out/$r"; done; echo '{}' >"$out/kept.json"`)
    Object.assign(env, { RELEASE_UPDATES_DIR: join(R, 'up'), RELEASE_LIVE_URL: 'https://x.test', REL_CMD_export: 'mkdir -p "$EXPORT" && cp shown.txt "$EXPORT/"', REL_CMD_wrapper: 'wrapper', REL_CMD_tsx: join(R, 'bin/tsx'), REL_CI_WAIT: '0', REL_LIVE_WAIT: '0', REL_CMD_typecheck: 'true', REL_CMD_related: `printf '%s\\n' related >>"${R}/calls.log"; printf '%s\\n' >>"${R}/calls.log"` })
  })
  it('releases without a dry run and never waits for CI; prints the run to watch and the rollback', () => {
    put('shown.txt', 'two'); const r = run('v9.9.9', '--fast'); expect(r.status, r.stdout + r.stderr).toBe(0)
    expect(r.stdout).toMatch(/PASS typecheck[\s\S]*PASS related[\s\S]*PASS web_export[\s\S]*PASS mirror\.sh[\s\S]*STATUS: released v9\.9\.9/)
    expect(r.stdout).toContain('gh run watch 777 --exit-status'); expect(r.stdout).toContain('scripts/release.sh v9.9.9 --rollback')
    expect(calls()).not.toMatch(/gh run watch 777/); expect(calls()).toMatch(/gh workflow run pages\.yml/); expect(calls()).toContain('fast=1'); expect(calls()).toMatch(/related\nshown\.txt/)
  })
  it.each(['packages/sync/x.ts', 'packages/spec/sign.ts', 'scripts/other.sh'])('a patch release with a change to %s goes out, warns, and tests what is related to it', (f) => {
    put(f, 'x'); const r = run('v9.9.9', '--fast'); expect(r.status, r.stdout + r.stderr).toBe(0)
    expect(r.stderr).toMatch(/WARNING: .*changed since/); expect(r.stderr).toContain(f); expect(r.stdout).toContain(`WARN changed: ${f}`)
    expect(calls().split('related\n')[1]).toContain(f)
  })
  it.each(['modules/m/a.kt', 'plugins/p.js', 'targets/t.swift', 'app.config.ts'])('refuses a native change to %s: nothing pushed or deployed', (f) => {
    put(f, 'x'); const r = run('v9.9.9', '--fast'); expect(r.status).toBe(1); expect(r.stderr).toContain(f); expect(r.stderr).toMatch(/native code they lack/)
    expect(calls()).not.toMatch(/mirror|workflow run/)
  })
  it('refuses a changed dependency, not a changed version number', () => {
    put('app.json', '{"expo":{"version":"9.9.9","ios":{"buildNumber":"1"}}}'); publish(); put('app.json', '{"expo":{"version":"9.9.9","ios":{"buildNumber":"2"}}}')
    const ok = run('v9.9.9', '--fast'); expect(ok.status, ok.stdout + ok.stderr).toBe(0); expect(ok.stderr).not.toContain('WARNING')
    put('package.json', '{"version":"9.9.9","dependencies":{"a":"2"}}'); const r = run('v9.9.9', '--fast'); expect(r.status).toBe(1); expect(r.stderr).toMatch(/package\.json[\s\S]*native code they lack/)
  })
  it('a snapshot pushed but never deployed hides no native change, and is not what rollback goes back to', () => {
    const first = head(); put('modules/m/a.kt', 'x'); publish(false); expect(run('v9.9.9', '--fast').stderr).toContain('modules/m/a.kt')
    sh('git rm -q modules/m/a.kt && git commit -qm undo'); put('shown.txt', 'unreleased'); publish(false); put('shown.txt', 'two')
    expect(run('v9.9.9', '--fast').status).toBe(0); const r = run('v9.9.9', '--rollback'); expect(r.status, r.stdout + r.stderr).toBe(0); expect(main()).toContain(`Mirror-Of: ${first}`)
  })
  it('rollback after a deploy that failed goes back to what is still live', () => {
    const first = head(); put('shown.txt', 'two'); const gh = readFileSync(join(R, 'bin/gh'), 'utf8')
    writeFileSync(join(R, 'bin/gh'), gh.replace('case "$1 $2" in', 'case "$1 $2" in "run watch") exit 1;;')); expect(run('v9.9.9', '--fast').stdout).toMatch(/FAIL wait for the Pages deploy/)
    writeFileSync(join(R, 'bin/gh'), gh); const r = run('v9.9.9', '--rollback'); expect(r.status, r.stdout + r.stderr).toBe(0); expect(main()).toContain(`Mirror-Of: ${first}`)
  })
  it('refuses a x.y.0 version before anything runs: it needs the full gate', () => {
    put('package.json', '{"version":"9.9.0"}'); put('app.json', '{"expo":{"version":"9.9.0"}}')
    const r = run('v9.9.0', '--fast'); expect(r.status).toBe(1); expect(r.stderr).toMatch(/--dry then --go or --web/)
    expect(existsSync(join(R, 'calls.log'))).toBe(false)
  })
  it('a failed typecheck stops before the push', () => {
    put('shown.txt', 'two'); env.REL_CMD_typecheck = 'echo "error TS1"; exit 1'; const before = main('%H')
    const r = run('v9.9.9', '--fast'); expect(r.status).toBe(1); expect(r.stdout).toMatch(/FAIL typecheck \(error TS1\)/); expect(main('%H')).toBe(before)
  })
  it('the other modes do not inherit MIRROR_FAST', () => {
    env.MIRROR_FAST = '1'; put('shown.txt', 'two'); run('v9.9.9', '--dry'); run('v9.9.9', '--web'); expect(calls()).toContain('fast=\n')
  })
  describe('with the real mirror.sh', () => {
    beforeEach(() => {
      real('mirror.sh'); put('.mirror-allow', '#\n'); sh('git add scripts && git commit -qm mirror')
      sh('git checkout -q --orphan t && git rm -qrf . && mkdir dist && echo 1 >dist/a && git add dist && git commit -qm tools && git push -q origin HEAD:refs/heads/tools && git checkout -qf master')
      publish(); put('shown.txt', 'two') // as released: only shown.txt differs
      for (const n of ['npm', 'npx', 'node', 'actionlint', 'gitleaks']) stub(n, 'exit 0')
      delete env.REL_CMD_mirror; env.HOME = R
    })
    it('a secret scan hit stops it: nothing pushed, nothing deployed', () => {
      stub('gitleaks', 'exit 1'); const before = main('%H'); const r = run('v9.9.9', '--fast')
      expect(r.status).toBe(1); expect(r.stdout).toMatch(/FAIL mirror\.sh master --push \(mirror: gitleaks found something/); expect(main('%H')).toBe(before); expect(calls()).not.toMatch(/gh workflow run/)
    })
    it('runs the scans, size, contracts, core guard, freeze and tools overlay, and says what it left out', () => {
      const r = run('v9.9.9', '--fast'); expect(r.status, r.stdout + r.stderr).toBe(0)
      for (const c of ['gitleaks dir', 'brand-check', 'npm run -s size:code', 'npm run -s contracts:check', 'core-guard.mts', 'freeze.mts', 'npm run -s tools:dev', 'actionlint']) expect(calls()).toContain(c)
      expect(calls()).not.toMatch(/npm ci|-s (typecheck|lint|knip|e2e)|vitest run|build:web/)
      expect(main()).toContain('Owner-Skip: fast release, full CI runs after'); expect(main()).toContain('Not run: web build')
    })
  })
  it('rollback republishes the previous source on top, without force, and signs that source again', () => {
    const first = head(); put('shown.txt', 'two'); expect(run('v9.9.9', '--fast').status).toBe(0)
    const released = main('%H'); const signed = sh('git --git-dir o.git show updates:ios-1')
    const r = run('v9.9.9', '--rollback'); expect(r.status, r.stdout + r.stderr).toBe(0); expect(r.stdout).toContain('STATUS: rolled back v9.9.9')
    expect(main('%P')).toBe(released); expect(main()).toContain(`Mirror-Of: ${first}`)
    expect(sh('git --git-dir o.git rev-parse "main^{tree}"')).toBe(sh(`git rev-parse "${first}^{tree}"`))
    expect(sh('git --git-dir o.git show updates:files/abc.js')).toBe('one'); expect(sh('git --git-dir o.git show updates:ios-1')).not.toBe(signed)
    expect(calls().match(/gh workflow run pages\.yml/g)).toHaveLength(2); expect(calls()).not.toMatch(/--force /)
    expect(existsSync(join(R, 'state/rollback-v9.9.9'))).toBe(false); expect(head()).not.toBe(first)
  })
  it('rollback refuses to put older storage code over newer data, or with nothing recorded', () => {
    expect(run('v9.9.9', '--rollback').stderr).toMatch(/no earlier release/)
    put('packages/sync/x.ts', 'new format'); run('v9.9.9', '--dry'); expect(run('v9.9.9', '--web').status).toBe(0)
    const before = main('%H'); const r = run('v9.9.9', '--rollback'); expect(r.status).toBe(1); expect(r.stderr).toContain('packages/sync/x.ts'); expect(main('%H')).toBe(before)
  })
})
