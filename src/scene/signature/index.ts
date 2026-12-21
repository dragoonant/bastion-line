// The signature attack of each chassis. A chassis without one keeps the standard impact cut.
// Every file in this folder that exports a SignatureDef is picked up: one file per chassis, named after it.
import type { SignatureDef } from './types'

const mods = import.meta.glob<Record<string, unknown>>('./*.ts', { eager: true })
const all: Record<string, SignatureDef> = {}
for (const m of Object.values(mods))
  for (const v of Object.values(m)) {
    const d = v as Partial<SignatureDef> | null
    if (d && typeof d === 'object' && typeof d.chassis === 'string' && typeof d.update === 'function' && typeof d.lines === 'function') all[d.chassis] = d as SignatureDef
  }

export const SIGNATURES: Readonly<Record<string, SignatureDef>> = all
export type { SigCtx, SignatureDef } from './types'
