import { describe, it, expect, beforeEach } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, chmodSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Hermetic: a throwaway repo, stub gh/curl/git-remote via PATH, stage commands stubbed via REL_CMD_*. Nothing real is pushed.
let R = '', env: Record<string, string> = {}
// the caller's release settings (RELEASE_*, MIRROR_*, REL_*) must not reach the script under test
// git's file monitor, on for the whole Mac here, starts a server for each of these small repos and fails some calls when it is busy
const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(RELEASE|MIRROR|REL)_/.test(k)).concat([['GIT_CONFIG_COUNT', '1'], ['GIT_CONFIG_KEY_0', 'core.fsmonitor'], ['GIT_CONFIG_VALUE_0', 'false']]))
const sh = (c: string, cwd = R) => execFileSync('bash', ['-c', c], { cwd, env: base as NodeJS.ProcessEnv, encoding: 'utf8' })
const run = (...a: string[]) => spawnSync('bash', ['scripts/release.sh', ...a], { cwd: R, env: { ...base, ...env } as NodeJS.ProcessEnv, encoding: 'utf8' })
beforeEach(() => {
  R = mkdtempSync(join(tmpdir(), 'rel-')); const bin = join(R, 'bin'); mkdirSync(bin); mkdirSync(join(R, 'scripts'))
  copyFileSync(join(__dirname, '../scripts/release.sh'), join(R, 'scripts/release.sh'))
  writeFileSync(join(R, 'package.json'), '{"version":"9.9.9"}'); writeFileSync(join(R, 'app.json'), '{"expo":{"version":"9.9.9"}}')
  const stub = (n: string, body: string) => { writeFileSync(join(bin, n), `#!/bin/bash\necho "${n} $*" >>"${R}/calls.log"\n${body}\n`); chmodSync(join(bin, n), 0o755) }
  stub('gh', `case "$1 $2" in "run list") if [ -f "${R}/dispatched" ]; then echo 4242; else echo 4241; fi;; "workflow run") touch "${R}/dispatched";; esac`) // a new run is listed only after a dispatch
  stub('curl', `echo '{"version":"9.9.9"}'`)
  stub('mirror', 'exit 0')
  sh('git init -q -b master && git config user.email a@example.com && git config user.name t && git add package.json app.json scripts && git commit -qm init && git remote add origin ' + R + '/o.git && git init -q --bare o.git && git push -q origin master:main 2>/dev/null; git commit -q --allow-empty -m "snap\n\nMirror-Of: ' + '0'.repeat(40) + '"; git push -q origin master:main')
  env = { PATH: `${bin}:${process.env.PATH}`, RELEASE_STATE_DIR: join(R, 'state'), REL_CMD_install: 'true', REL_CI_WAIT: '0', REL_CMD_build: 'true', REL_CMD_vitest: 'true', REL_CMD_bundle: 'true', REL_CMD_pregate: 'true', REL_CMD_smoke: 'true', REL_CMD_mirror: 'mirror', REL_CMD_ipa: 'true' }
})
describe('release.sh', () => {
  it('dry passes and records the sha', () => {
    const r = run('v9.9.9', '--dry'); expect(r.status).toBe(0); expect(r.stdout).toMatch(/PASS build[\s\S]*PASS mirror-dry/)
    expect(JSON.parse(readFileSync(join(R, 'state/v9.9.9.json'), 'utf8')).dry_sha).toBe(sh('git rev-parse HEAD').trim())
  })
  it("what an earlier run's browser checks left in test-results/matrix is moved aside, not deleted, before the tests: test/features.test.ts would read it", () => {
    const left = join(R, 'test-results/matrix'), leave = () => { mkdirSync(left, { recursive: true }); writeFileSync(join(left, 'web.jsonl'), 'an old record') }
    env.REL_CMD_vitest = `[ ! -e ${left} ]`; writeFileSync(join(R, 'bin/mirror'), `#!/bin/bash\n[ ! -e ${left} ] || { echo "read an old record"; exit 1; }\n`)
    leave(); const dry = run('v9.9.9', '--dry'); expect(dry.status, dry.stdout).toBe(0)
    leave(); expect(run('v9.9.9', '--go').stdout).toContain('PASS mirror') // the send runs the tests again, after the rehearsal's browser checks
    expect(sh('cat state/matrix-*/web.jsonl')).toBe('an old recordan old record')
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
    run('v9.9.9', '--dry'); writeFileSync(join(R, 'bin/gh'), `#!/bin/bash\necho "gh $*" >>"${R}/calls.log"\n[ "$2" = list ] && { [ -f "${R}/dispatched" ] && echo 4242 || echo 4241; }\n[ "$2" = watch ] && [ -f "${R}/dispatched" ] && [ ! -f "${R}/ok" ] && exit 1\n[ "$1" = workflow ] && touch "${R}/dispatched"\nexit 0\n`)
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
    const gh = (watch: number) => writeFileSync(join(R, 'bin/gh'), `#!/bin/bash\necho "gh $*" >>"${R}/calls.log"\n[ "$2" = list ] && { [ -f "${R}/dispatched" ] && echo 4242 || echo 4241; }\n[ "$2" = watch ] && exit ${watch}\n[ "$1" = workflow ] && touch "${R}/dispatched"\nexit 0\n`)
    gh(1); run('v9.9.9', '--dry'); expect(run('v9.9.9', '--go').stdout).toMatch(/FAIL CI passes/); expect(sh('git tag -l v9.9.9')).toBe('') // red CI leaves no tag
    sh('git commit -q --allow-empty -m fix'); gh(0); run('v9.9.9', '--dry'); expect(run('v9.9.9', '--go').stdout).toMatch(/released v9\.9\.9/)
    expect(readFileSync(join(R, 'calls.log'), 'utf8').match(/mirror .*--push/g)).toHaveLength(2)
    expect(sh('git log -1 --format=%B v9.9.9')).toContain(sh('git rev-parse HEAD').trim())
    sh('git commit -q --allow-empty -m again'); run('v9.9.9', '--dry'); const r = run('v9.9.9', '--go'); expect(r.status).toBe(1); expect(r.stdout).toMatch(/already names another commit/)
  })
  it('--dry installs before anything runs, and measures the bundle of this build, not of the last one', () => {
    Object.assign(env, { REL_CMD_install: 'sleep 0.3; touch installed', REL_CMD_vitest: '[ -f installed ]', REL_CMD_pregate: '[ -f installed ]', REL_CMD_build: '[ -f installed ] && sleep 0.3 && echo new >built', REL_CMD_bundle: 'grep -qx new built' })
    writeFileSync(join(R, 'built'), 'old\n'); const r = run('v9.9.9', '--dry'); expect(r.status, r.stdout).toBe(0); expect(r.stdout).toMatch(/PASS bundle/)
    env.REL_CMD_build = 'exit 1'; const r2 = run('v9.9.9', '--dry'); expect(r2.status).toBe(1); expect(r2.stdout).toMatch(/SKIP bundle/)
    env.REL_CMD_install = 'exit 1'; const r3 = run('v9.9.9', '--dry'); expect(r3.status).toBe(1); expect(r3.stdout).toMatch(/FAIL install/); expect(r3.stdout).not.toMatch(/PASS/)
  })
  it('--go never tags a snapshot whose files are not those of HEAD', () => {
    run('v9.9.9', '--dry'); env.RELEASE_STOP_BEFORE = 'tag'; run('v9.9.9', '--go'); delete env.RELEASE_STOP_BEFORE
    sh(`git push -q origin "$(git commit-tree "$(git mktree </dev/null)" -p origin/main -m other -m "Mirror-Of: ${'1'.repeat(40)}"):refs/heads/main"`) // a rollback, or another release, went out in between
    const r = run('v9.9.9', '--go'); expect(r.status).toBe(1); expect(r.stdout).toMatch(/FAIL snapshot/)
    expect(sh('git tag -l')).toBe(''); expect(readFileSync(join(R, 'calls.log'), 'utf8')).not.toMatch(/gh workflow run/)
  })
  it('--go starts no second run when gh lost the answer to the first, and starts one when none was taken', () => {
    const gh = (taken: boolean) => writeFileSync(join(R, 'bin/gh'), `#!/bin/bash\necho "gh $*" >>"${R}/calls.log"\ncase "$1 $2" in "run list") [ -f "${R}/dispatched" ] && echo 2 || echo 1;; "workflow run") ${taken ? `touch "${R}/dispatched"` : 'true'}; exit 1;; esac\n`)
    const started = () => readFileSync(join(R, 'calls.log'), 'utf8').match(/gh workflow run/g)?.length
    run('v9.9.9', '--dry'); gh(false); expect(run('v9.9.9', '--go').stdout).toMatch(/FAIL gh workflow run/); expect(started()).toBe(1)
    gh(true); const r = run('v9.9.9', '--go'); expect(r.status).toBe(1); expect(r.stdout).toMatch(/re-run --go/); expect(started()).toBe(2) // refused before: asked again, taken this time
    const r2 = run('v9.9.9', '--go'); expect(r2.status, r2.stdout).toBe(0); expect(started()).toBe(2); expect(readFileSync(join(R, 'calls.log'), 'utf8')).toMatch(/gh run watch 2 --exit-status/)
  })
  it('--go watches the run it started, never the one before; a re-run finds it once GitHub lists it', () => {
    const gh = (after: number) => writeFileSync(join(R, 'bin/gh'), `#!/bin/bash\necho "gh $*" >>"${R}/calls.log"\ncase "$1 $2" in "run list") case "$*" in *ci.yml*) echo 7;; *) [ -f "${R}/dispatched" ] && echo ${after} || echo 1;; esac;; "workflow run") touch "${R}/dispatched";; esac\n`)
    gh(1); run('v9.9.9', '--dry'); const r = run('v9.9.9', '--go') // not listed yet: only the old, green run is
    expect(r.status).toBe(1); expect(r.stdout).toMatch(/FAIL find run id/); expect(readFileSync(join(R, 'calls.log'), 'utf8')).not.toMatch(/gh run watch 1 /)
    gh(2); const r2 = run('v9.9.9', '--go'); expect(r2.status, r2.stdout).toBe(0)
    const calls = readFileSync(join(R, 'calls.log'), 'utf8'); expect(calls).toMatch(/gh run watch 2 --exit-status/); expect(calls.match(/gh workflow run/g)).toHaveLength(1)
  })
})

// scripts/site-sign.mts, as the stubbed tsx stands in for it: a list of its own each time, naming one page
const MACLIST = String.raw`case "$1" in *site-sign*) echo "key $UTOPIA_SITE_KEY"; mkdir -p "$2"; h=$(echo page | shasum -a 256 | cut -c1-64); echo "{\"at\":\"$RANDOM$RANDOM\",\"body\":\"$(printf '{"files":{"index.html":{"sha256":"%s"}}}' "$h" | base64 | tr -d '\n')\"}" >"$2/site.json"; exit;; esac`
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
    stub('curl', `u="\${@: -1}"; u="\${u%%\\?*}"; case "$u" in */version.json) echo '{"version":"9.9.9"}';; */site.json) git -C "${R}/o.git" show updates:site.json;; */index.html.*.bin) echo page;; */updates/*) git -C "${R}/o.git" show "updates:\${u#*/updates/}";; esac`)
    stub('wrapper', 'UTOPIA_UPDATE_KEYS_DIR=/very/secret/keys exec "$@"')
    stub('tsx', `${MACLIST}\nwhile [ $# -gt 0 ]; do case "$1" in --out) out=$2;; --key) echo "reading $2"; echo "WARN the yearly certificate ends in 12 days";; esac; shift; done\nmkdir -p "$out/files"; echo bundle >"$out/files/abc.js"; for r in ios-1 android-1; do echo '{"url":"https://x.test/updates/files/abc.js"}' >"$out/$r"; done; echo '{}' >"$out/kept.json"`)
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
    const logs = join(R, 'state/logs-v9.9.9'); expect(readFileSync(join(logs, 'web_sign.log'), 'utf8')).toContain('reading <keys>/work/year.key'); expect(r.stdout).toContain('WARN the yearly certificate ends in 12 days')
    const r2 = run('v9.9.9', '--web'); expect(r2.status).toBe(0); expect(r2.stdout).toMatch(/SKIP sign the phone updates \(already done\)/)
    expect(calls().match(/gh workflow run/g)).toHaveLength(1)
  })
  it('signs the Mac list of the same commit, sends it with the phone updates and looks for it online', () => {
    run('v9.9.9', '--dry'); const r = run('v9.9.9', '--web'); expect(r.status, r.stdout + r.stderr).toBe(0)
    expect(sh('git --git-dir o.git show updates:site.json')).toMatch(/"at"/); expect(r.stdout).toMatch(/PASS sign the Mac app's list[\s\S]*PASS live check: the Mac app's list/); expect(r.stdout).not.toMatch(/WARN Mac/)
    const log = readFileSync(join(R, 'state/logs-v9.9.9/mac_list.log'), 'utf8'); expect(log).toContain('key <keys>/work/web.key'); expect(log).not.toContain('/very/secret')
  })
  it('a Mac list that is not signed stops the release before anything is deployed; one that is not online, or a page the CDN changed, is no success', () => {
    const good = readFileSync(join(R, 'bin/tsx'), 'utf8'), curl = readFileSync(join(R, 'bin/curl'), 'utf8'); writeFileSync(join(R, 'bin/tsx'), good.replace('exit;;', 'exit 1;;'))
    run('v9.9.9', '--dry'); const r = run('v9.9.9', '--web'); expect(r.status).toBe(1); expect(r.stdout).toMatch(/STATUS: stopped at the Mac app's list, nothing deployed/); expect(calls()).not.toMatch(/workflow run/)
    writeFileSync(join(R, 'bin/tsx'), good)
    for (const [a, b] of [['show updates:site.json', 'show updates:none'], ['echo page', 'echo "page<script>"']]) {
      writeFileSync(join(R, 'bin/curl'), curl.replace(a!, b!)); const bad = run('v9.9.9', '--web'); expect(bad.status).toBe(1); expect(bad.stdout).toMatch(/FAIL live check: the Mac app's list[\s\S]*STATUS: deployed, but new Mac installs can't open/) }
    writeFileSync(join(R, 'bin/curl'), curl); const ok = run('v9.9.9', '--web'); expect(ok.status, ok.stdout + ok.stderr).toBe(0); expect(calls().match(/gh workflow run/g)).toHaveLength(1)
  })
  it("builds the Mac's list with the deploy's own commands: other ones could give other files, and `catalog` needs a key this does not", () => {
    const cmd = /mac_\(\)[^\n]*REL_CMD_build:-([^}]*)\}/.exec(readFileSync(join(__dirname, '../scripts/release.sh'), 'utf8'))![1]!
    expect(cmd).toContain('expo export -p web'); expect(readFileSync(join(__dirname, '../.github/workflows/pages.yml'), 'utf8')).toContain(cmd)
  })
  it('builds what it signs without the Metro cache: it kept the last version number, so GitHub built other files and left the Mac list out (2.8.11)', () => {
    const script = readFileSync(join(__dirname, '../scripts/release.sh'), 'utf8'), exports = script.split('\n').flatMap((l) => l.match(/expo export [^"&}]*/g) ?? [])
    expect(exports).toHaveLength(2); for (const e of exports) expect(e).toMatch(/ -c( |$)/)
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
    stub('curl', `u="\${@: -1}"; u="\${u%%\\?*}"; case "$u" in */version.json) echo '{"version":"9.9.9"}';; */site.json) git -C "${R}/o.git" show updates:site.json;; */index.html.*.bin) echo page;; */updates/*) git -C "${R}/o.git" show "updates:\${u#*/updates/}";; esac`)
    stub('wrapper', 'UTOPIA_UPDATE_KEYS_DIR=/very/secret/keys exec "$@"')
    // the "bundle" is the source's shown.txt, so the signed file says which source it came from
    stub('tsx', `${MACLIST}\nwhile [ $# -gt 0 ]; do case "$1" in --out) out=$2;; --from) from=$2;; esac; shift; done\nmkdir -p "$out/files"; cp "$from/shown.txt" "$out/files/abc.js"; for r in ios-1 android-1; do echo "{\\"url\\":\\"https://x.test/updates/files/abc.js\\",\\"at\\":\\"$RANDOM$RANDOM\\"}" >"$out/$r"; done; echo '{}' >"$out/kept.json"`)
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
  it.each(['--web', '--fast'])('%s goes out only to installers with the same native code', (mode) => {
    const lock = (a: string, b: string) => put('package-lock.json', JSON.stringify({ packages: { 'node_modules/js-only': { version: a }, 'node_modules/native-one': { version: b } } }))
    const tag = (t: string) => sh(`git tag ${t} && git push -q origin ${t}`)
    const go = () => { if (mode === '--web') run('v9.9.9', '--dry'); else publish(); put('shown.txt', `${Math.random()}`); if (mode === '--web') run('v9.9.9', '--dry'); return run('v9.9.9', mode) }
    mkdirSync(join(R, 'node_modules/js-only'), { recursive: true }); mkdirSync(join(R, 'node_modules/native-one/android'), { recursive: true })
    lock('1', '1'); tag('v9.9.7'); put('plugins/p.js', 'x'); lock('2', '1')
    const r = go(); expect(r.status).toBe(1); expect(r.stderr).toMatch(/^plugins\/p\.js\n.*native code changed since the installers of v9\.9\.7/m); expect(calls()).not.toMatch(/workflow run/)
    tag('v9.9.10'); lock('2', '2'); expect(go().stderr).toMatch(/^node_modules\/native-one 2\n.*installers of v9\.9\.10/m)
    lock('3', '1'); const ok = go(); expect(ok.status, ok.stdout + ok.stderr).toBe(0) // a library in JavaScript only goes out as an update
  }, 90_000) // three releases in one
  it('a rollback goes on without a signed Mac list, and says so', () => {
    put('shown.txt', 'two'); expect(run('v9.9.9', '--fast').status).toBe(0); const f = join(R, 'bin/tsx'); writeFileSync(f, readFileSync(f, 'utf8').replace('exit;;', 'exit 1;;'))
    const r = run('v9.9.9', '--rollback'); expect(r.status, r.stdout + r.stderr).toBe(0); expect(r.stdout).toMatch(/WARN Mac app \(no list signed[\s\S]*STATUS: rolled back v9\.9\.9/)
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
  it('rollback refuses with nothing recorded', () => { expect(run('v9.9.9', '--rollback').stderr).toMatch(/no earlier release/) })
  it('rollback refuses to put older storage code over newer data', () => {
    put('packages/sync/x.ts', 'new format'); run('v9.9.9', '--dry'); expect(run('v9.9.9', '--web').status).toBe(0)
    const before = main('%H'); const r = run('v9.9.9', '--rollback'); expect(r.status).toBe(1); expect(r.stderr).toContain('packages/sync/x.ts'); expect(main('%H')).toBe(before)
  })
})
