// @no-shell
import { describe, expect, it } from 'vitest'
import { affected, explain } from '../scripts/affected.mjs'
import { plan } from '../scripts/check-pr.mjs'

// a -> b -> c, d standalone, a also imports src
const graph = new Map([
  ['a', new Map([['b', 1], ['src', 2]])],
  ['b', new Map([['c', 1]])],
  ['d', new Map()],
])

describe('affected', () => {
  it('a package change selects it and its transitive dependents', () => {
    const r = affected(['packages/c/x.ts'], graph)
    expect(r).toMatchObject({ kind: 'code', all: false, packages: ['a', 'b', 'c'] })
    expect(r.why).toMatchObject({ c: 'changed packages/c/x.ts', b: 'imports c', a: 'imports b' })
  })
  it('a src change selects the packages that import src', () => expect(affected(['src/s.ts'], graph).packages).toEqual(['a', 'src']))
  it('a single-file package (packages/d.ts) maps to its node', () => expect(affected(['packages/d.ts'], graph).packages).toEqual(['d']))
  it.each(['tsconfig.json', 'vitest.config.mts', 'package-lock.json', 'packages/c/package.json', 'scripts/shared.mjs', 'metro.config.js', 'knip.ts'])(
    '%s is unknown to the graph and selects everything', (f) => {
      const r = affected([f, 'packages/c/x.ts'], graph)
      expect(r.kind).toBe('all')
      expect(explain(r)).toContain(f)
    })
  it('docs-only and apps-only diffs are fast paths', () => {
    expect(affected(['docs/a.md', 'README.md'], graph)).toMatchObject({ kind: 'docs', packages: [] })
    expect(affected(['apps/x.utopia.json', 'docs/a.md'], graph)).toMatchObject({ kind: 'apps', packages: [] })
  })
  it('a test file is code without a package', () => expect(affected(['test/x.test.ts'], graph)).toMatchObject({ kind: 'code', packages: [] }))
})

describe('check:pr plan uses it', () => {
  const names = (f: string[]) => plan(f).map((s) => s[0])
  it('apps-only skips the project typecheck but keeps related tests and generated checks', () =>
    expect(names(['apps/a.utopia.json'])).toEqual(['vitest related', 'contracts', 'docs current', 'size:code']))
  it('an unknown path or a package change keeps the typecheck', () => {
    expect(names(['tsconfig.json', 'src/x.ts'])).toContain('typecheck')
    expect(names(['packages/c/x.ts'])).toContain('typecheck')
  })
})

describe('check:pr runs the related tests of every code folder', () => {
  it.each(['desktop/shell.ts', 'modules/x/index.ts', 'plugins/p.js', 'games/g/src/main.js'])('%s is code, with its tests', (f) =>
    expect(plan([f]).map((s) => s[0])).toContain('vitest related'))
})
