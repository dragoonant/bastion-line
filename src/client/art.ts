// Card art lookup: the one place picture files are named. Chassis concept images are copied to
// public/art/chassis/ as 512 px WebP by `python src/client/tools/build_chassis_art.py`; Operator portraits are in
// public/art/operators/. Both folders carry a manifest, read here, so a missing file falls back to a drawn panel.
import chassisManifest from '../../public/art/chassis/manifest.json'
import operatorManifest from '../../public/art/operators/manifest.json'
import { RARITIES } from '../engine'
import type { OperatorCard } from '../engine'
import operatorsJson from '../data/cards/operators.json'

const base = `${import.meta.env?.BASE_URL ?? '/'}art/`
const CHASSIS = chassisManifest as Record<string, string>
const OPERATORS = operatorManifest as Record<string, string>
export const chassisArt = (chassis: string): string | undefined => (CHASSIS[chassis] ? `${base}chassis/${CHASSIS[chassis]}` : undefined)
export const chassisWithArt = (): string[] => Object.keys(CHASSIS)

// the highest-rarity printing of a character uses that character's alternate portrait when one exists
const TOP = new Map<string, string>()
for (const o of operatorsJson as unknown as OperatorCard[]) {
  const cur = TOP.get(o.character)
  const curCard = cur ? (operatorsJson as unknown as OperatorCard[]).find((x) => x.id === cur) : undefined
  if (!curCard || RARITIES.indexOf(o.rarity) > RARITIES.indexOf(curCard.rarity)) TOP.set(o.character, o.id)
}
export function operatorArt(card: Pick<OperatorCard, 'id' | 'character'>): string | undefined {
  const alt = OPERATORS[`${card.character}-alt`]
  const file = alt && TOP.get(card.character) === card.id ? alt : OPERATORS[card.character]
  return file ? `${base}operators/${file}` : undefined
}
export const operatorsWithArt = (): string[] => Object.keys(OPERATORS)
