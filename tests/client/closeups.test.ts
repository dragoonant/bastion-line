// The ration for automatic close-ups: the playtest found the field letterboxed for most of the first minute.
import { describe, expect, it } from 'vitest'
import { CLOSEUP_GAP_MS, closeUpAllowed, type CloseUpAsk } from '../../src/client/match/closeups'
import { defaultSettings, freshSave, migrate } from '../../src/client/save'

const free: CloseUpAsk = { kind: 'kill', enabled: true, remote: false, finished: false, busy: false, aiming: false, sinceLastMs: 1e9 }

describe('automatic close-ups', () => {
  it('a kill-cam plays on a free screen, and the next one waits its gap from the end of the last shot', () => {
    expect(closeUpAllowed(free)).toBe(true)
    expect(closeUpAllowed({ ...free, sinceLastMs: 0 })).toBe(false)
    expect(closeUpAllowed({ ...free, sinceLastMs: CLOSEUP_GAP_MS - 1 })).toBe(false)
    expect(closeUpAllowed({ ...free, sinceLastMs: CLOSEUP_GAP_MS })).toBe(true)
  })
  it('none while a ring, a Strike or another shot has the screen, none while the player aims, none after the end', () => {
    expect(closeUpAllowed({ ...free, busy: true })).toBe(false)
    expect(closeUpAllowed({ ...free, aiming: true })).toBe(false)
    expect(closeUpAllowed({ ...free, finished: true })).toBe(false)
    expect(closeUpAllowed({ ...free, kind: 'bastion', busy: true })).toBe(false)
  })
  it('a network match has no kill-cam (its clock cannot wait, the field stays live); a Bastion still gets its shot', () => {
    expect(closeUpAllowed({ ...free, remote: true })).toBe(false)
    expect(closeUpAllowed({ ...free, remote: true, kind: 'bastion' })).toBe(true)
  })
  it('a falling Bastion does not wait for the gap or for an aimed card', () => {
    expect(closeUpAllowed({ ...free, kind: 'bastion', sinceLastMs: 0, aiming: true })).toBe(true)
  })
  it('the setting switches every automatic close-up off; it is on by default and an older save reads as on', () => {
    expect(closeUpAllowed({ ...free, enabled: false })).toBe(false)
    expect(closeUpAllowed({ ...free, enabled: false, kind: 'bastion' })).toBe(false)
    expect(defaultSettings().closeUps).toBe(true)
    const old = freshSave() as unknown as { settings: Record<string, unknown> }
    delete old.settings.closeUps
    expect(migrate(old).settings.closeUps).toBe(true)
    old.settings.closeUps = false
    expect(migrate(old).settings.closeUps).toBe(false)
  })
})
