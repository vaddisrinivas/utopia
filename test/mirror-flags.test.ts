import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

test('a waiver keeps its reason and leaves mirror.sh’s temp dir W alone', () => {
  const flags = join(__dirname, '..', 'scripts', 'mirror-flags.sh');
  const out = execFileSync('bash', ['-c', `. "${flags}"; W=/tmp/keep; MIRROR_WAIVE='audit=known issue'; waive_parse; waive_for "dependency audit"; printf '%s|%s' "$W" "$WAIVE_WHY"; waive_unused`]);
  expect(String(out)).toBe('/tmp/keep|known issue');
});

test('the fix-needs-test rule fails as a step of its own, and can be waived by name', () => {
  const root = join(__dirname, '..');
  const sh = readFileSync(join(root, 'scripts', 'mirror.sh'), 'utf8');
  // the real helpers and the real step, cut out of mirror.sh: the rest of it needs a remote and a full build
  const cut = (from: string, to: string) => sh.slice(sh.indexOf(from), sh.indexOf('\n', sh.indexOf(to)) + 1);
  const script = `set -euo pipefail; . "${join(root, 'scripts', 'mirror-flags.sh')}"; waive_parse; ONLY=; LOGD=$PWD/logs; mkdir -p "$LOGD"; RANGE=base..HEAD
${cut('FAILS=; NF=0', 'needs() {')}${cut('fix_needs_test() {', 'run "fix commits carry a test"')}printf '%s|%s|%s' "$NF" "$FAILS" "$WAIVED"`;
  const dir = mkdtempSync(join(tmpdir(), 'mirror-fix-'));
  const env = { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
  const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, env });
  const commit = (file: string, subject: string) => { writeFileSync(join(dir, file), subject); git('add', file); git('commit', '-qm', subject); };
  const gate = (extra = {}) => spawnSync('bash', ['-c', script], { cwd: dir, env: { ...env, ...extra }, encoding: 'utf8' });
  try {
    git('init', '-q'); commit('a', 'start'); git('tag', 'base');
    commit('b.test.ts', 'fix: with a test');
    expect(gate().stdout).toBe('0||');
    commit('c', 'fix: one bare'); commit('d', 'Fix: two bare');
    const failed = gate();
    expect(failed.stdout).toBe('1|fix commits carry a test|');
    for (const s of ['fix: one bare', 'Fix: two bare', '2 fix commit(s) without a test']) expect(failed.stderr).toContain(s);
    expect(failed.stderr).not.toContain('with a test:');
    expect(gate({ MIRROR_WAIVE: 'fix commits carry a test=x' }).stdout).toBe('0||fix commits carry a test: x\n');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('RELEASE_OWNER_SKIP leaves out the tests only, writes no .ok for them, and another failing step still stops the run', () => {
  const root = join(__dirname, '..');
  const sh = readFileSync(join(root, 'scripts', 'mirror.sh'), 'utf8');
  // every step of mirror.sh as written, through the snapshot message; the commands themselves are stubs
  const steps = sh.slice(sh.indexOf('LAST=; ['), sh.indexOf('\n', sh.indexOf('cat "$MSG"')) + 1);
  const dir = mkdtempSync(join(tmpdir(), 'mirror-skip-'));
  mkdirSync(join(dir, 'scripts'));
  writeFileSync(join(dir, 'scripts', 'gate-steps.sh'), 'gate_tools_overlay() { :; }; gate_web_build() { npm run web-build; }\n');
  const stub = (n: string, body: string) => { writeFileSync(join(dir, n), `#!/bin/sh\n${body}\n`); chmodSync(join(dir, n), 0o755); };
  for (const n of ['npm', 'npx', 'node', 'actionlint']) stub(n, `echo "${n} $*" >>"${dir}/calls"; case "${n} $*" in *"$BREAK"*) exit 1;; esac`);
  stub('lsof', 'exit 1');
  stub('git', 'case "$*" in "log -1 --format=%B"*) echo "Mirror-Of: abc";; "rev-parse"*) echo abc;; esac');
  const script = `set -euo pipefail; . "${join(root, 'scripts', 'mirror-flags.sh')}"; waive_parse; ONLY=; BR=master; SNAP=x; W="${dir}"\n${steps}`;
  const gate = (extra = {}) => {
    rmSync(join(dir, 'calls'), { force: true }); rmSync(join(dir, '.cache'), { recursive: true, force: true });
    const r = spawnSync('bash', ['-c', script], { cwd: dir, env: { NODE_ENV: process.env.NODE_ENV, PATH: `${dir}:${process.env.PATH}`, HOME: dir, BREAK: 'nothing', ...extra }, encoding: 'utf8' });
    const logs = join(dir, '.cache', 'utopia-mirror');
    return { ...r, calls: readFileSync(join(dir, 'calls'), 'utf8'), ok: readdirSync(join(logs, readdirSync(logs)[0])).filter((f) => f.endsWith('.ok')) };
  };
  const tests = [/^npx vitest run$/m, /^npm run -s e2e$/m, /^npm run -s e2e:more$/m, /^npx playwright test --project=apps$/m];
  try {
    const full = gate({ RELEASE_OWNER_SKIP: '' });
    expect(full.status, full.stderr).toBe(0);
    for (const t of tests) expect(full.calls).toMatch(t);
    expect(full.stderr).toContain('mirror: all steps passed (logs');
    expect(full.stdout + full.stderr).not.toMatch(/SKIP|Not run|Owner-Skip/);
    expect(full.ok).toContain('every_test.ok');
    const cut = gate({ RELEASE_OWNER_SKIP: 'ship it' });
    expect(cut.status, cut.stderr).toBe(0);
    for (const t of tests) expect(cut.calls).not.toMatch(t);
    for (const n of ['every test', 'browser checks', 'browser checks: more suites', 'browser: every app']) {
      expect(cut.stderr).toContain(`SKIP: ${n} (owner's decision: ship it)`);
      expect(cut.stdout).toContain(`Not run: ${n}\n`);
    }
    expect(cut.stdout).toContain('Owner-Skip: ship it');
    expect(cut.stderr).toContain('all steps that ran passed');
    expect(cut.ok.filter((f) => /^(every_test|browser)/.test(f))).toEqual([]);
    expect(cut.ok.length).toBe(full.ok.length - 4);
    const red = gate({ RELEASE_OWNER_SKIP: 'ship it', BREAK: 'core-guard' });
    expect(red.status).toBe(1);
    expect(red.stderr).toContain('1 failed: core guard');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('MIRROR_PLAIN_SUBJECTS hides the named subjects from the message, and a sha it would not list stops the run', () => {
  const root = join(__dirname, '..');
  const sh = readFileSync(join(root, 'scripts', 'mirror.sh'), 'utf8');
  const line = (from: string) => sh.slice(sh.indexOf(from), sh.indexOf('\n', sh.indexOf(from)) + 1);
  expect(sh).toContain('plain_check "$RANGE" || die');
  const message = sh.slice(sh.indexOf('MSG=$W/msg'), sh.indexOf('\n', sh.indexOf('cat "$MSG"')) + 1);
  const dir = mkdtempSync(join(tmpdir(), 'mirror-plain-'));
  const env = { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
  const git = (...a: string[]) => String(execFileSync('git', a, { cwd: dir, env })).trim();
  const commit = (s: string) => { git('commit', '-q', '--allow-empty', '-m', s); return git('rev-parse', '--short', 'HEAD'); };
  const script = `set -euo pipefail; . "${join(root, 'scripts', 'mirror-flags.sh')}"; die() { echo "$*" >&2; exit 1; }; BR=HEAD; RANGE=base..HEAD; W="${dir}"; TOOLS=t\n${line('plain_check "$RANGE"')}${message}`;
  const run = (extra = {}) => spawnSync('bash', ['-c', script], { cwd: dir, env: { ...env, ...extra }, encoding: 'utf8' });
  try {
    git('init', '-q'); const old = commit('start'); git('tag', 'base');
    const a = commit('quiet one'); commit('open one');
    expect(run().stdout).toContain('- open one\n- quiet one\n');
    const plain = run({ MIRROR_PLAIN_SUBJECTS: a });
    expect(plain.stdout).toContain(': 2 changes\n\n- open one\n- fix: a stricter check\n');
    expect(plain.stdout).not.toContain('quiet one');
    for (const bad of [old, 'abcdef1', `${a} nope`]) {
      const r = run({ MIRROR_PLAIN_SUBJECTS: bad });
      expect(r.status).toBe(1); expect(r.stdout).toBe(''); expect(r.stderr).toContain('is not a commit this snapshot lists');
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the freeze check is waived on 2.8.x for exactly the 26 accepted commits, the other protected checks never', () => {
  const root = join(__dirname, '..'), dir = mkdtempSync(join(tmpdir(), 'mirror-freeze-')), step = 'freeze after v2.7.0 (ADR 0075)';
  const ids = /^FREEZE_288="(.*)"$/m.exec(readFileSync(join(root, 'scripts', 'mirror-flags.sh'), 'utf8'))![1].split(' ');
  const waived = (list: string[], waive = `${step}=x`, version = '2.8.8', name = step) => {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ version }));
    writeFileSync(join(dir, 'log'), `::error::frozen since v2.7.0:\n${list.map((c) => `  ${c} fix: a change: src/app/_layout.tsx`).join('\n')}\n`);
    return spawnSync('bash', ['-c', `. "${join(root, 'scripts', 'mirror-flags.sh')}"; waive_parse || exit 2; waive_for "$NAME" log`], { cwd: dir, env: { ...process.env, MIRROR_WAIVE: waive, NAME: name } }).status;
  };
  try {
    expect(new Set(ids).size).toBe(26);
    expect(waived([...ids].reverse())).toBe(0);
    expect(waived([...ids, 'aaaaaaaaa'])).toBe(1);
    expect(waived(ids.slice(1))).toBe(1);
    expect(waived([...ids.slice(1), 'aaaaaaaaa'])).toBe(1);
    expect(waived([])).toBe(1);
    for (const [v, status] of [['2.8.9', 0], ['2.8.10', 0], ['2.9.0', 1], ['2.8.7', 1], ['3.8.9', 1]] as const) expect(waived(ids, `${step}=x`, v), v).toBe(status); // the owner: every 2.8 patch from 2.8.8
    expect(waived([...ids, 'aaaaaaaaa'], `${step}=x`, '2.8.9')).toBe(1);
    expect(waived([...ids, 'aaaaaaaaa'], 'after v2.7.0=x')).toBe(1); // a part of the name gets no further
    for (const p of ['freeze', 'core guard (ADR 0059)', 'gitleaks', 'email scan', 'brand']) expect(waived(ids, `${p}=x`), p).toBe(2);
    expect(waived(ids, 'ADR 0059=x', '2.8.9', 'core guard (ADR 0059)')).toBe(1); // another word of a protected step's name does not open it
    expect(waived(ids, 'ADR 0075=x', '2.8.9')).toBe(1); // the freeze check only by its whole name
    expect(waived(ids, 'every=x', '2.8.9', 'every test')).toBe(0); // the rest as before
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
