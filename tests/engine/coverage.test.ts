// Every rule id in docs/spec/10-rules.md must appear in at least one test name (tests are named by rule id).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '..', '..')

describe('tests are named by rule id', () => {
  it('ARCH-1 every rule id in the spec appears in at least one test name (PROG-n milestones are exempt)', () => {
    const spec = readFileSync(join(root, 'docs/spec/10-rules.md'), 'utf8')
    const ids = [...new Set([...spec.matchAll(/\*\*([A-Z]+-\d+)\*\*/g)].map((m) => m[1]!))].filter((id) => !id.startsWith('PROG-'))
    expect(ids.length).toBeGreaterThan(120)
    let names = ''
    for (const f of readdirSync(join(root, 'tests/engine')).filter((x) => x.endsWith('.test.ts') && x !== 'coverage.test.ts')) {
      const src = readFileSync(join(root, 'tests/engine', f), 'utf8')
      for (const m of src.matchAll(/\bit\(\s*(['"`])([\s\S]*?)\1\s*,/g)) names += `${m[2]}\n`
    }
    const missing = ids.filter((id) => !new RegExp(`(^|[^A-Z0-9-])${id}(?![0-9])`).test(names))
    expect(missing).toEqual([])
  })
})
