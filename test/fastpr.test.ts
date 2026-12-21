import { describe, expect, it } from 'vitest'
import { plan } from '../scripts/check-pr.mjs'
import { slowest } from '../scripts/test-durations.mjs'

const names = (f: string[]) => plan(f).map((s) => s[0])
describe('check:pr plan', () => {
  it('docs-only diffs run no code checks', () => expect(names(['docs/a.md'])).toEqual(['docs-only']))
  it('a src change runs typecheck, lint, related tests, generated and size checks', () =>
    expect(names(['src/x.ts'])).toEqual(['typecheck', 'lint', 'vitest related', 'contracts', 'docs current', 'size:code']))
  it('never drops full checks: only related tests are scoped', () => expect(names(['apps/a.json'])).not.toContain('lint'))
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
