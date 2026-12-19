// The one place card pictures come from. Rigs show their chassis concept image when one is bundled, else a
// faction emblem panel; Operators show a neutral silhouette with their callsign; Tactics show an order sheet.
// When real art exists, change this component (or art.ts) and nothing else.
import { chassisArt } from '../art'
import { callsign } from '../text'
import type { AnyCard } from '../data'
import type { OperatorCard, RigCard } from '../../engine'
import { ClassIcon, Clip, DoctrineIcon, FactionIcon } from './Icons'

export const isRig = (c: AnyCard): c is RigCard => 'chassis' in c
export const isOperator = (c: AnyCard): c is OperatorCard => 'character' in c

export function ArtSlot({ card }: { card: AnyCard }) {
  if (isRig(card)) {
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
  return <div className="art art-tac"><Clip size={56} className="art-mark" /><span className="art-chassis">{card.slot} order</span></div>
}
