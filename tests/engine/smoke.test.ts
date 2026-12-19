import { describe, expect, it } from 'vitest'
import { ENGINE_VERSION } from '../../src/engine'

describe('smoke', () => {
  it('exports the engine version', () => {
    expect(ENGINE_VERSION).toBe('0.0.0')
  })
})
