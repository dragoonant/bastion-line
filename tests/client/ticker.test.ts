// The match screen crashed online with React error 185 ("Maximum update depth exceeded"): a timer's deferred state
// update, kept waiting under the stream of match-store updates, trips React's nested-update guard at fifty in a row.
// Timed redraws go through useTicker (it commits at once); nothing on the match screen sets state from a bare timer
// or from the body of an effect that runs on store data.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const dirs = ['src/client/match', 'src/client/tutorial']
const files = dirs.flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.tsx')).map((f) => join(d, f)))

describe('match screen redraw timers', () => {
  it('no component on the match screen runs its own setInterval: useTicker is the one place', () => {
    expect(files.length).toBeGreaterThan(5)
    for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/setInterval\(/)
    expect(readFileSync('src/client/match/useTicker.ts', 'utf8')).toMatch(/flushSync\(bump\)/)
  })
  it('a timeout on the match screen that sets component state commits it at once', () => {
    for (const f of files) {
      const src = readFileSync(f, 'utf8')
      for (const m of src.matchAll(/setTimeout\(\(\) => (set[A-Z]\w*)\(/g)) expect.fail(`${f}: ${m[1]} is set from a bare timeout; wrap it in flushSync`)
    }
  })
})
