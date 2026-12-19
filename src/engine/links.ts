// LINK-3..8: link tags, count links and signature pairs, evaluated from a deck. Pure; used by createMatch and query.links.
import type { CardDb } from './cards'
import type { Class, Deck, Doctrine, Stat, Tier } from './vocab'

export interface LinkFx { stat: Stat | 'strikePower'; tier: Tier; tag: string }
export interface LinkReport {
  /** Per tag named by any card in the deck: how many cards carry it and whether it is active. */
  tags: { id: string; name: string; count: number; threshold: number; active: boolean }[]
  counts: { id: string; name: string; have: number; min: number; active: boolean }[]
  /** Active tag and count-link ids. */
  activeIds: Set<string>
  /** Per Sortie index: the stat effects it gets, the tags that give them, and whether the signature pair is formed. */
  sorties: { effects: LinkFx[]; tags: string[]; signature: boolean }[]
  /** Side-wide effects from count links. */
  gunTiers: Tier[]
  repairBonus: number
}

export function evaluateLinks(db: CardDb, deck: Deck): LinkReport {
  const n: Record<string, number> = {}
  const cards = deck.sorties.map((so) => ({ rig: db.rigs[so.rig]!, op: db.operators[so.operator]! }))
  for (const c of cards) for (const card of [c.rig, c.op]) for (const t of new Set(card.links)) n[t] = (n[t] ?? 0) + 1
  const tags = Object.keys(n).sort().map((id) => {
    const def = db.links.tags[id]
    return { id, name: def?.name ?? id, count: n[id]!, threshold: def?.threshold ?? 99, active: !!def && n[id]! >= def.threshold }
  })
  const activeIds = new Set(tags.filter((t) => t.active).map((t) => t.id))
  const counts = db.links.counts.map((c) => {
    let have = 0
    for (const s of cards) {
      if (c.when.doctrine && s.op.doctrine === (c.when.doctrine as Doctrine)) have++
      else if (c.when.class && s.rig.class === (c.when.class as Class)) have++
    }
    return { id: c.id, name: c.name, have, min: c.when.min, active: have >= c.when.min }
  })
  for (const c of counts) if (c.active) activeIds.add(c.id)
  const gunTiers: Tier[] = []
  let repairBonus = 0
  const sorties = cards.map((s) => {
    const effects: LinkFx[] = [], tg: string[] = []
    for (const card of [s.rig, s.op]) {
      for (const id of card.links) {
        if (!activeIds.has(id)) continue
        tg.push(id)
        for (const e of db.links.tags[id]!.effects) effects.push({ stat: e.stat, tier: e.tier, tag: id })
      }
    }
    db.links.counts.forEach((c, i) => {
      if (!counts[i]!.active || c.apply.to !== 'sorties' || !c.apply.stat || !c.apply.tier) return
      const f = c.apply.filter
      if ((f?.class && s.rig.class !== f.class) || (f?.doctrine && s.op.doctrine !== f.doctrine)) return
      effects.push({ stat: c.apply.stat, tier: c.apply.tier, tag: c.id }); tg.push(c.id)
    })
    const signature = s.rig.signature === s.op.character || s.op.signature === s.rig.chassis
    return { effects, tags: tg, signature }
  })
  db.links.counts.forEach((c, i) => {
    if (!counts[i]!.active) return
    if (c.apply.to === 'bastionGuns' && c.apply.tier) gunTiers.push(c.apply.tier)
    if (c.apply.to === 'repair') repairBonus += c.apply.amount ?? 0
  })
  return { tags, counts, activeIds, sorties, gunTiers, repairBonus }
}
