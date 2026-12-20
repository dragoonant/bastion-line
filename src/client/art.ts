// Card art lookup: the one place picture files are named. Chassis concept images are copied to
// public/art/chassis/ as 512 px WebP by `python src/client/tools/build_chassis_art.py`; Operator portraits are in
// public/art/operators/. Both folders carry a manifest, read here, so a missing file falls back to a drawn panel.
import chassisManifest from '../../public/art/chassis/manifest.json'
import operatorManifest from '../../public/art/operators/manifest.json'
import cardRigManifest from '../../public/art/cards/rigs/manifest.json'
import cardOperatorManifest from '../../public/art/cards/operators/manifest.json'
import { RARITIES } from '../engine'
import type { OperatorCard } from '../engine'
import operatorsJson from '../data/cards/operators.json'

const base = `${import.meta.env?.BASE_URL ?? '/'}art/`
const CHASSIS = chassisManifest as Record<string, string>
const OPERATORS = operatorManifest as Record<string, string>
export const chassisArt = (chassis: string): string | undefined => (CHASSIS[chassis] ? `${base}chassis/${CHASSIS[chassis]}` : undefined)
// Card-face illustrations (action Rigs, story Operators), 203:196 crops in public/art/cards/. A card without one falls back
// to the concept image / portrait above; the Strike cut-in portraits keep using operatorArt.
const CARD_RIGS = cardRigManifest as Record<string, string>
const CARD_OPS = cardOperatorManifest as Record<string, string>
export const rigIllustration = (chassis: string): string | undefined => (CARD_RIGS[chassis] ? `${base}cards/rigs/${CARD_RIGS[chassis]}` : undefined)
export function operatorIllustration(card: Pick<OperatorCard, 'id' | 'character'>): string | undefined {
  const alt = CARD_OPS[`${card.character}-alt`]
  const file = alt && TOP.get(card.character) === card.id ? alt : CARD_OPS[card.character]
  return file ? `${base}cards/operators/${file}` : undefined
}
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
