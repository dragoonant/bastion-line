// The one place card pictures come from. Rigs show their chassis concept image, Operators their portrait, and
// Tactics a drawn order emblem for what the order does. A Rig or Operator without a picture file falls back to
// a faction emblem or a silhouette. To change art, change this component (or art.ts) and nothing else.
import { chassisArt, operatorArt, operatorIllustration, rigIllustration } from '../art'
import { callsign } from '../text'
import type { AnyCard } from '../data'
import type { OperatorCard, RigCard, TacticCard } from '../../engine'
import { ClassIcon, DoctrineIcon, FactionIcon } from './Icons'

export const isRig = (c: AnyCard): c is RigCard => 'chassis' in c
export const isOperator = (c: AnyCard): c is OperatorCard => 'character' in c

/** What a Tactic does, for its emblem: read from its first effect (unknown kinds get the plain order mark). */
type Emblem = 'repair' | 'heal' | 'supply' | 'rally' | 'barrage' | 'smoke' | 'cleanse' | 'strip' | 'shield' | 'order'
const EMBLEM_OF: Record<string, Emblem> = {
  repairTime: 'repair', heal: 'heal', supply: 'supply', buff: 'rally', barrage: 'barrage', slowField: 'smoke', cleanse: 'cleanse', strip: 'strip',
  structureShield: 'shield', barrier: 'shield', discount: 'supply', strikeGauge: 'rally',
}
const EMBLEM_WORD: Record<Emblem, string> = { repair: 'Refit', heal: 'Triage', supply: 'Supply', rally: 'Rally', barrage: 'Fire mission', smoke: 'Screen', cleanse: 'Clear', strip: 'Strip', shield: 'Shield', order: 'Order' }
export const tacticEmblem = (t: TacticCard): Emblem => EMBLEM_OF[t.effects[0]?.type ?? ''] ?? 'order'

function TacticGlyph({ kind }: { kind: Emblem }) {
  return (
    <svg className="tac-glyph" viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true">
      {kind === 'repair' && <><path d="M14 50l22-22" /><path d="M36 28a10 10 0 0112-13l-7 7 5 5 7-7a10 10 0 01-13 12" /><path d="M10 46l8 8" /></>}
      {kind === 'heal' && <><path d="M26 12h12v14h14v12H38v14H26V38H12V26h14z" fill="currentColor" stroke="none" /></>}
      {kind === 'supply' && <><path d="M12 26h40v26H12z" /><path d="M12 26l8-12h24l8 12" /><path d="M32 14v38" /><path d="M24 38h16" /></>}
      {kind === 'rally' && <><path d="M14 34l18-16 18 16" /><path d="M14 48l18-16 18 16" /><path d="M32 6v8" /></>}
      {kind === 'barrage' && <><circle cx="32" cy="32" r="18" /><path d="M32 6v16M32 42v16M6 32h16M42 32h16" /><circle cx="32" cy="32" r="3" fill="currentColor" stroke="none" /></>}
      {kind === 'smoke' && <><path d="M10 46h44" /><path d="M14 36h36" /><path d="M20 26h30" /><path d="M26 16h18" /><path d="M10 54h44" strokeDasharray="6 6" /></>}
      {kind === 'cleanse' && <><path d="M32 8l5 15 15 1-12 9 4 15-12-9-12 9 4-15-12-9 15-1z" /></>}
      {kind === 'strip' && <><path d="M32 12a20 20 0 0117 10" /><path d="M52 34a20 20 0 01-10 15" /><path d="M30 52a20 20 0 01-16-12" /><path d="M12 28a20 20 0 018-12" /><path d="M20 44l24-24" /></>}
      {kind === 'shield' && <><path d="M10 46a22 22 0 0144 0" /><path d="M6 46h52" /><path d="M32 24v22M20 30l4 16M44 30l-4 16" /></>}
      {kind === 'order' && <><path d="M16 10h32v44H16z" /><path d="M24 22h16M24 32h16M24 42h10" /></>}
    </svg>
  )
}

export function ArtSlot({ card }: { card: AnyCard }) {
  if (isRig(card)) {
    const illus = rigIllustration(card.chassis)
    if (illus) return <div className="art art-photo art-illus"><img src={illus} alt="" draggable={false} loading="lazy" /></div>
    const url = chassisArt(card.chassis)
    if (url) return <div className="art art-photo"><img src={url} alt="" draggable={false} loading="lazy" /></div>
    return (
      <div className={`art art-emblem f-${card.faction}`}>
        <FactionIcon f={card.faction} size={64} className="art-mark" />
        <span className="art-chassis">{card.chassis.replace(/-/g, ' ')}</span>
        <ClassIcon c={card.class} size={22} className="art-class" />
      </div>
    )
  }
  if (isOperator(card)) {
    const illus = operatorIllustration(card)
    if (illus) return <div className={`art art-photo art-illus art-portrait f-${card.faction}`}><img src={illus} alt="" draggable={false} loading="lazy" /><span className="art-call">{callsign(card.name)}</span></div>
    const url = operatorArt(card)
    if (url) return <div className={`art art-photo art-portrait f-${card.faction}`}><img src={url} alt="" draggable={false} loading="lazy" /><span className="art-call">{callsign(card.name)}</span></div>
    return (
      <div className={`art art-op f-${card.faction}`}>
        <svg viewBox="0 0 100 70" className="art-sil" aria-hidden="true" preserveAspectRatio="xMidYMax meet">
          <path d="M50 8c11 0 18 8 18 19 0 6-2 11-5 14l3 4c12 3 20 9 22 25H12c2-16 10-22 22-25l3-4c-3-3-5-8-5-14 0-11 7-19 18-19z" fill="currentColor" />
          <path d="M36 27h28v7H36z" className="art-visor" />
        </svg>
        <span className="art-call">{callsign(card.name)}</span>
        <DoctrineIcon d={card.doctrine} size={22} className="art-class" />
      </div>
    )
  }
  const kind = tacticEmblem(card)
  return (
    <div className={`art art-tac tac-${card.slot} tac-k-${kind}`}>
      <span className="tac-strip" />
      <span className="tac-ring"><TacticGlyph kind={kind} /></span>
      <span className="art-chassis">{EMBLEM_WORD[kind]}</span>
      <span className="tac-slot">{card.slot}</span>
    </div>
  )
}
