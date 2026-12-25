// @no-shell
import { describe, expect, it } from 'vitest'
import { appTests, plan } from '../scripts/check-pr.mjs'
import { slowest } from '../scripts/test-durations.mjs'

const names = (f: string[]) => plan(f).map((s) => s[0])
describe('check:pr plan', () => {
  it('docs-only diffs run no code checks', () => expect(names(['docs/a.md'])).toEqual(['docs-only']))
  it('a src change runs typecheck, lint, related tests, generated and size checks', () =>
    expect(names(['src/x.ts'])).toEqual(['typecheck', 'lint', 'vitest related', 'contracts', 'docs current', 'size:code']))
  it('never drops full checks: only related tests are scoped', () => expect(names(['apps/a.json'])).not.toContain('lint'))
})
describe('check:pr on an apps-only diff (AUDIT285-22)', () => {
  const usage = { 'test/a.test.ts': ['habits'], 'test/b.test.ts': ['food'], 'test/c.test.ts': 'all', 'test/d.test.ts': 'none', 'test/e2e/x.spec.ts': 'all' }
  it('picks the tests that read the app, not every test the catalog reaches', () => {
    expect(appTests(['apps/habits.utopia.json'], usage)).toEqual(['test/a.test.ts', 'test/c.test.ts'])
    const step = plan(['apps/habits.utopia.json']).find((s) => s[0] === 'vitest related')!
    expect(step[2].slice(0, 2)).toEqual(['vitest', 'run']) // the listed tests, not `related` on the app file
    expect(step[2]).not.toContain('apps/habits.utopia.json')
  })
  it('anything else keeps vitest related', () => {
    for (const f of [['apps/system/home.utopia.json'], ['apps/habits.utopia.json', 'src/x.ts'], []]) expect(appTests(f, usage)).toBeNull()
  })
})
describe('test durations', () => {
  it('sorts slowest first and splits setup time from test time', () => {
    const r = slowest({ testResults: [
      { name: '/a', startTime: 0, endTime: 100, assertionResults: [{ duration: 10 }] },
      { name: '/b', startTime: 0, endTime: 900, assertionResults: [{ duration: 100 }] }] }, 1)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ file: '/b', ms: 900, setupMs: 800 })
  })
})
