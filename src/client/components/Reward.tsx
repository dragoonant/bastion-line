// The card reward (PLAN D6): a win lays out card faces and the Commander keeps one with a named button; any other
// result hands over one card. The reveal has more weight the rarer the card is; reduced motion shows it at once.
import { useEffect, useRef, useState } from 'react'
import { cue, type Cue } from '../audio'
import type { Rarity } from '../../engine'
import { cardOf, nameOf } from '../data'
import { REWARDS, rarityOf } from '../progress'
import { useApp } from '../store'
import { cap } from '../text'
import { CardFace } from './CardFace'
import { bind, inspectHandlers } from './Inspect'

function Face({ id, scale }: { id: string; scale: number }) {
  const h = useRef(inspectHandlers(() => ({ kind: 'card', id }))).current
  return <CardFace id={id} scale={scale} {...bind(h)} />
}

/** The faces a win put on offer. Nothing is kept until the named button is pressed. */
/** The reveal sound grows with the card's rarity. */
export const REVEAL_CUE: Record<Rarity, Cue> = { line: 'reward.line', veteran: 'reward.veteran', elite: 'reward.elite', ace: 'reward.ace', legend: 'reward.legend' }

export function RewardPick({ scale = 0.6 }: { scale?: number }) {
  const pending = useApp((a) => a.save.pendingReward)
  const collection = useApp((a) => a.save.collection)
  const claim = useApp((a) => a.claimReward)
  const [sel, setSel] = useState<string | null>(null)
  if (!pending) return null
  return (
    <div className="reward" data-testid="reward-pick">
      <h3>Spoils of the sortie</h3>
      <p className="muted">You won: keep one of these cards. Hold or right-click a card to read it.</p>
      <div className="reward-row">
        {pending.options.map((id, i) => {
          const have = collection[id] ?? 0
          const dup = have >= REWARDS.copyCap
          const r = rarityOf(id)
          return (
            <div key={id} role="button" tabIndex={0} className={`rw r-${r ?? 'line'}` + (sel === id ? ' on' : '')} data-testid={`reward-${i}`} data-card={id}
              onClick={() => { cue('ui.arm'); setSel(id) }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel(id) } }}>
              <Face id={id} scale={scale} />
              <span className={'rw-tag' + (dup || have > 0 ? ' dup' : '')}>{dup ? `Owned: +${r ? REWARDS.partsForDuplicate[r] : 0} Parts` : have > 0 ? `Spare copy (own ${have})` : 'New card'}</span>
            </div>
          )
        })}
      </div>
      <button className="btn stamp" disabled={!sel} data-testid="reward-confirm" onClick={() => { if (sel) { cue('ui.confirm'); claim(sel) } }}>{sel ? `Keep ${nameOf(sel)}` : 'Choose a card to keep'}</button>
    </div>
  )
}

/** The card just received, uncrated. Rarer plates take longer to open and shine more. */
export function Reveal({ scale = 0.66, title }: { scale?: number; title?: string }) {
  const granted = useApp((a) => a.granted)
  const count = useApp((a) => (a.granted ? a.save.collection[a.granted.id] ?? 0 : 0))
  const rm = useApp((a) => a.save.settings.reducedMotion)
  const [open, setOpen] = useState(false)
  const id = granted?.id ?? null
  useEffect(() => {
    setOpen(false)
    if (!id) return
    const sound = (): void => { cue(REVEAL_CUE[rarityOf(id) ?? 'line']); if (granted && granted.converted > 0) cue('progress.parts') }
    if (rm) { setOpen(true); sound(); return }
    const t = window.setTimeout(() => { setOpen(true); sound() }, 60)
    return () => window.clearTimeout(t)
  }, [id, rm])
  if (!granted || !cardOf(granted.id)) return null
  const r = rarityOf(granted.id) ?? 'line'
  return (
    <div className={`reveal r-${r}` + (open ? ' open' : '')} data-testid="reward-reveal" data-card={granted.id}>
      <h3>{title ?? 'Card received'}</h3>
      <div className="crate">
        <Face id={granted.id} scale={scale} />
        <div className="crate-lid"><span>{cap(r)}</span></div>
        <i className="crate-shine" />
      </div>
      <p className="reveal-note" data-testid="reward-note">
        <b>{nameOf(granted.id)}</b> · {cap(r)}<br />
        {granted.converted > 0 ? `You already hold the most copies: broken down for ${granted.converted} Parts.` : count > 1 ? `A spare copy: you now own ${count}. Break it down in the workshop if you want the Parts.` : 'Added to your collection.'}
      </p>
    </div>
  )
}
