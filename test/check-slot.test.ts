import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const hasPueue = (() => { try { execFileSync('pueue', ['--version'], { stdio: 'ignore' }); return true } catch { return false } })()

describe.skipIf(!hasPueue)('check-slot', () => {
  it('serializes jobs in a group with parallel 1 and passes exit codes through', async () => {
    const d = mkdtempSync(join(tmpdir(), 'slot-'))
    const group = `t${process.pid}`
    const run = (name: string, code: number) => new Promise<number>((res) => {
      const p = spawn('bash', ['scripts/check-slot.sh', 'bash', '-c', `echo start >> ${d}/log; sleep 1; echo end >> ${d}/log; exit ${code}`], { env: { ...process.env, CHECK_GROUP: group, CHECK_SLOTS: '1', CHECK_LOAD: '100000' }, stdio: 'ignore' })
      void name; p.on('close', (c) => res(c ?? -1))
    })
    try {
      const codes = await Promise.all([run('a', 0), run('b', 3)])
      expect(codes.sort()).toEqual([0, 3])
      expect(readFileSync(`${d}/log`, 'utf8').trim().split('\n')).toEqual(['start', 'end', 'start', 'end'])
    } finally {
      try { execFileSync('pueue', ['clean', '-g', group], { stdio: 'ignore' }) } catch { /* nothing to clean */ }
      try { execFileSync('pueue', ['group', 'remove', group], { stdio: 'ignore' }) } catch { /* jobs cleaned below */ }
    }
  }, 30000)
})
