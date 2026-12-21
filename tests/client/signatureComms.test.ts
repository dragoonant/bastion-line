// The pilot's comms lines in every signature: no line is cut off by the next, each stays fully shown long enough to
// read, and the last box is gone before the sequence ends.
import { describe, expect, it } from 'vitest'
import { COMM, planComms, type CommSlot } from '../../src/scene/signature/comms'
import { SIGNATURES } from '../../src/scene/signature'
import type { CommContext } from '../../src/scene/signature/types'

const outcomes: CommContext[] = []
for (const timing of ['perfect', 'good', 'miss'] as const)
  for (const braced of [false, true])
    for (const kill of [false, true]) outcomes.push({ name: '', timing, braced, kill })

describe('signature comms', () => {
  for (const def of Object.values(SIGNATURES)) {
    describe(def.chassis, () => {
      for (const o of outcomes) {
        const label = `${o.timing}${o.braced ? ' braced' : ''}${o.kill ? ' kill' : ''}`
        it(`plays every line whole (${label})`, () => {
          const slots = planComms(def.lines(o))
          expect(slots.length).toBeGreaterThan(0)
          expect(slots.filter(s => s.shout).length).toBeLessThanOrEqual(1)
          slots.forEach((s, i) => {
            expect(s.cut, `"${s.text}" is cut off`).toBe(false)
            expect(s.out - s.shown, `"${s.text}" is fully shown for ${(s.out - s.shown).toFixed(2)} s`).toBeGreaterThanOrEqual(COMM.read - 1e-9)
            const prev = slots[i - 1]
            if (prev) expect(s.start, `"${s.text}" starts before "${prev.text}" has left`).toBeGreaterThanOrEqual(prev.end + COMM.gap - 1e-9)
          })
          expect(slots[slots.length - 1]?.end ?? 0).toBeLessThanOrEqual(def.duration)
          // at most two spoken lines before the shout
          const shoutAt = slots.findIndex(s => s.shout)
          if (shoutAt >= 0) expect(shoutAt).toBeLessThanOrEqual(2)
        })
      }
      it('stays inside 8 to 10 seconds', () => {
        expect(def.duration).toBeGreaterThanOrEqual(8)
        expect(def.duration).toBeLessThanOrEqual(10)
      })
    })
  }
})

describe('planComms', () => {
  it('queues a line behind one still on screen', () => {
    const [a, b] = planComms([{ at: 0, text: 'A line that takes a while.' }, { at: 0.5, text: 'Next.' }]) as [CommSlot, CommSlot]
    expect(b.start).toBeCloseTo(a.end + COMM.gap)
  })
  it('holds a shout on its beat and sends a late line out early', () => {
    const [a, b] = planComms([{ at: 0, text: 'A line that takes a while.' }, { at: 1.2, text: 'NOW!', shout: true }]) as [CommSlot, CommSlot]
    expect(b.start).toBe(1.2)
    expect(a.cut).toBe(true)
    expect(a.end).toBeCloseTo(1.2 - COMM.gap)
  })
})
