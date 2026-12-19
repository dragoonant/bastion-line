import type { QualityTier } from './types'

/** All quality-dependent numbers live here. One module owns the tiers. */
export interface QualitySettings {
  tier: QualityTier
  maxDpr: number
  bloom: boolean
  bloomScale: number // fraction of full resolution
  bloomStrength: number
  chromatic: boolean
  particleScale: number // multiplies emit counts
  envDetail: number // multiplies instanced env counts
  smoke: boolean
}

export const QUALITY: Record<QualityTier, QualitySettings> = {
  high: { tier: 'high', maxDpr: 2, bloom: true, bloomScale: 0.75, bloomStrength: 0.38, chromatic: true, particleScale: 1, envDetail: 1, smoke: true },
  medium: { tier: 'medium', maxDpr: 1.25, bloom: true, bloomScale: 0.5, bloomStrength: 0.34, chromatic: true, particleScale: 0.6, envDetail: 0.6, smoke: true },
  low: { tier: 'low', maxDpr: 1, bloom: false, bloomScale: 0.35, bloomStrength: 0, chromatic: false, particleScale: 0.3, envDetail: 0.3, smoke: false },
}
