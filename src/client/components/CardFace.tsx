// The card frame (original to this game): a riveted plate with one clipped corner, a faction colour bar, the cost
// stamped in a fuel-drop, role and class glyphs, and the rarity shown by the plate metal.
import { useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { frameFailed, frameOf, framesVersion, onFrames } from '../art'
import { db, type AnyCard } from '../data'
import { cap } from '../text'
import { ArtSlot, isOperator, isRig } from './ArtSlot'
import { Bolt, ClassIcon, DoctrineIcon, Drop, FactionIcon, ShapeIcon, StatIcon } from './Icons'

export const CARD_W = 240, CARD_H = 336
/** a name longer than this may take two lines in the painted frame's text window: the class line gives way to it */
const NAME_ONE_LINE = 15
/** below this scale the small print (14 px on the full face) would fall under 12 px as drawn: the card shows art, cost, glyph and name only (the inspector has the rest) */
const COMPACT_BELOW = 0.86
/** below this scale even the short lines of a compact card would fall under 12 px: a thumbnail keeps the art, cost, glyph and the name, each drawn at a fixed size (tests/e2e/layout.ts holds drawn text to 12 px) */
const THUMB_BELOW = 0.56
export const linkName = (id: string): string => db.links.tags[id]?.name ?? db.links.counts.find((c) => c.id === id)?.name ?? id

function Stat({ s, v, plus }: { s: 'hp' | 'melee' | 'ranged' | 'speed'; v: number; plus?: boolean }) {
  return <span className="st"><StatIcon s={s} size={15} /><b>{plus && v > 0 ? '+' : ''}{v}</b></span>
}

export function CardBody({ card }: { card: AnyCard }) {
  const rig = isRig(card), op = isOperator(card)
  const faction = rig || op ? card.faction : null
  // the painted frame of this rarity; when its image is missing the code-drawn plate below is the frame
  useSyncExternalStore(onFrames, framesVersion, framesVersion)
  const fr = frameOf(card.rarity)
  const px = (n: number): string => `${n}px`
  const vars = fr ? ({ '--ax': px(fr.art[0]), '--ay': px(fr.art[1]), '--aw': px(fr.art[2]), '--ah': px(fr.art[3]), '--dx': px(fr.data[0]), '--dy': px(fr.data[1]), '--dw': px(fr.data[2]), '--dh': px(fr.data[3]), '--bx': px(fr.bar[0]), '--by': px(fr.bar[1]), '--bw': px(fr.bar[2]), '--bh': px(fr.bar[3]) } as CSSProperties) : undefined
  return (
    <div className={`card r-${card.rarity} ${faction ? `f-${faction}` : 'f-none'} k-${rig ? 'rig' : op ? 'op' : 'tac'}${fr ? ' framed' : ''}`} data-card={card.id} data-frame={fr ? card.rarity : 'drawn'} style={vars}>
      {fr && <img className="card-frame" src={fr.url} alt="" draggable={false} onError={() => frameFailed(card.rarity)} />}
      <div className="card-fbar">{faction && <FactionIcon f={faction} size={18} />}</div>
      <ArtSlot card={card} />
      {(rig || op) && <div className="card-cost"><Drop size={38} /><b>{card.cost}</b></div>}
      <div className="card-role">
        {rig && <ClassIcon c={card.class} size={22} />}
        {op && <DoctrineIcon d={card.doctrine} size={22} />}
        {!rig && !op && <span className="card-slot">{card.slot}</span>}
      </div>
      <div className={'card-data' + (card.name.length > NAME_ONE_LINE ? ' long' : '')}>
      <div className="card-name">{card.name}</div>
      <div className="card-sub">
        {rig && <>{cap(card.class)} Rig</>}
        {op && <>{cap(card.doctrine)} Operator</>}
        {!rig && !op && <>{cap(card.slot)} Tactic{card.target !== 'none' ? `, aimed at a ${card.target}` : ''}</>}
        <i>{cap(card.rarity)}</i>
      </div>
      {/* small cards: the essentials at a size that stays readable (the full lines below are hidden there) */}
      {(rig || op) && <div className="card-mini"><span className="st"><StatIcon s="hp" size={24} /><b>{op && card.hp > 0 ? '+' : ''}{card.hp}</b></span><i>{cap(rig ? card.class : card.doctrine)}</i></div>}
      <div className={'card-mini-ln' + (rig ? ' strike' : '')}>{rig ? <><Bolt size={22} />{card.strike.name}</> : op ? card.skill.name : card.text}</div>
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
      </div>
      <i className="rv a" /><i className="rv b" /><i className="rv c" />
    </div>
  )
}

/** A card at any size: the face is drawn at its natural size and scaled as a whole. */
export function CardFace({ id, scale = 1, className, children, style, ...rest }: { id: string; scale?: number; className?: string; children?: ReactNode; style?: CSSProperties } & React.HTMLAttributes<HTMLDivElement>) {
  const card = db.rigs[id] ?? db.operators[id] ?? db.tactics[id]
  if (!card) return <div className={'cardbox missing ' + (className ?? '')} style={{ width: CARD_W * scale, height: CARD_H * scale, ...style }} {...rest}>Unknown card {id}</div>
  return (
    <div className={'cardbox ' + (scale < COMPACT_BELOW ? 'compact ' : '') + (scale < THUMB_BELOW ? 'thumb ' : '') + (className ?? '')} data-card={id} style={{ width: CARD_W * scale, height: CARD_H * scale, '--k': String(1 / scale), ...style } as CSSProperties} {...rest}>
      <div className="cardscale" style={{ transform: `scale(${scale})` }}><CardBody card={card} /></div>
      {children}
    </div>
  )
}
