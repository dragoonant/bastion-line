// The card frame (original to this game): a riveted plate with one clipped corner, a faction colour bar, the cost
// stamped in a fuel-drop, role and class glyphs, and the rarity shown by the plate metal.
import type { CSSProperties, ReactNode } from 'react'
import { db, type AnyCard } from '../data'
import { cap } from '../text'
import { ArtSlot, isOperator, isRig } from './ArtSlot'
import { Bolt, ClassIcon, DoctrineIcon, Drop, FactionIcon, ShapeIcon, StatIcon } from './Icons'

export const CARD_W = 240, CARD_H = 336
export const linkName = (id: string): string => db.links.tags[id]?.name ?? db.links.counts.find((c) => c.id === id)?.name ?? id

function Stat({ s, v, plus }: { s: 'hp' | 'melee' | 'ranged' | 'speed'; v: number; plus?: boolean }) {
  return <span className="st"><StatIcon s={s} size={15} /><b>{plus && v > 0 ? '+' : ''}{v}</b></span>
}

export function CardBody({ card }: { card: AnyCard }) {
  const rig = isRig(card), op = isOperator(card)
  const faction = rig || op ? card.faction : null
  return (
    <div className={`card r-${card.rarity} ${faction ? `f-${faction}` : 'f-none'} k-${rig ? 'rig' : op ? 'op' : 'tac'}`} data-card={card.id}>
      <div className="card-fbar">{faction && <FactionIcon f={faction} size={18} />}</div>
      <ArtSlot card={card} />
      {(rig || op) && <div className="card-cost"><Drop size={38} /><b>{card.cost}</b></div>}
      <div className="card-role">
        {rig && <ClassIcon c={card.class} size={22} />}
        {op && <DoctrineIcon d={card.doctrine} size={22} />}
        {!rig && !op && <span className="card-slot">{card.slot}</span>}
      </div>
      <div className="card-name">{card.name}</div>
      <div className="card-sub">
        {rig && <>{cap(card.class)} Rig</>}
        {op && <>{cap(card.doctrine)} Operator</>}
        {!rig && !op && <>{cap(card.slot)} Tactic{card.target !== 'none' ? `, aimed at a ${card.target}` : ''}</>}
        <i>{cap(card.rarity)}</i>
      </div>
      {(rig || op) && (
        <div className="card-stats">
          <Stat s="hp" v={card.hp} plus={op} /><Stat s="melee" v={card.melee} plus={op} /><Stat s="ranged" v={card.ranged} plus={op} /><Stat s="speed" v={card.speed} plus={op} />
        </div>
      )}
      <div className="card-lines">
        {rig && <div className="ln"><Drop size={14} /><span>{card.ability ? card.ability.name : 'No ability'}</span>{card.ability && card.ability.mode === 'manual' && <b>{card.ability.cost}</b>}{card.ability?.mode === 'onLaunch' && <b>auto</b>}</div>}
        {rig && <div className="ln strike"><Bolt size={14} /><span>{card.strike.name}</span><i className="ln-shape"><ShapeIcon shape={card.strike.shape} size={14} />{card.strike.power}</i><b>{card.strike.cost}</b></div>}
        {op && <div className="ln"><span>{card.skill.name}</span></div>}
        {!rig && !op && <div className="ln text">{card.text}</div>}
      </div>
      {(rig || op) && <div className="card-links">{card.links.map((l) => <span key={l}>{linkName(l)}</span>)}</div>}
      {!rig && !op && card.requiresLink && <div className="card-links"><span>Needs {linkName(card.requiresLink)}</span></div>}
      <i className="rv a" /><i className="rv b" /><i className="rv c" />
    </div>
  )
}

/** A card at any size: the face is drawn at its natural size and scaled as a whole. */
export function CardFace({ id, scale = 1, className, children, style, ...rest }: { id: string; scale?: number; className?: string; children?: ReactNode; style?: CSSProperties } & React.HTMLAttributes<HTMLDivElement>) {
  const card = db.rigs[id] ?? db.operators[id] ?? db.tactics[id]
  if (!card) return <div className={'cardbox missing ' + (className ?? '')} style={{ width: CARD_W * scale, height: CARD_H * scale, ...style }} {...rest}>Unknown card {id}</div>
  return (
    <div className={'cardbox ' + (scale < 0.62 ? 'compact ' : '') + (className ?? '')} data-card={id} style={{ width: CARD_W * scale, height: CARD_H * scale, ...style }} {...rest}>
      <div className="cardscale" style={{ transform: `scale(${scale})` }}><CardBody card={card} /></div>
      {children}
    </div>
  )
}
