// Collection (placeholder until rewards and crafting arrive): every card, owned ones lit.
import { useState } from 'react'
import { allCardIds, kindOf, type CardKind } from '../data'
import { useApp } from '../store'
import { Mini } from './Starter'

export function Collection() {
  const { owned, go } = useApp()
  const [tab, setTab] = useState<CardKind>('rig')
  const ids = allCardIds().filter((id) => kindOf(id) === tab)
  return (
    <div className="screen plain builder" data-testid="collection">
      <header className="bar"><h2>Collection</h2>
        <div className="seg">{(['rig', 'operator', 'tactic'] as CardKind[]).map((k) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{k === 'rig' ? 'Rigs' : k === 'operator' ? 'Operators' : 'Tactics'}</button>)}</div>
        <span className="muted">{owned.size} owned of {allCardIds().length}. New cards will be earned after every match; crafting comes later.</span>
        <button className="btn" data-testid="back" onClick={() => go('title')}>Back</button>
      </header>
      <div className="grid wide">{ids.map((id) => <div key={id} className={'gc ' + (owned.has(id) ? 'free' : 'locked')}><Mini id={id} scale={0.72} />{!owned.has(id) && <span className="gc-tag lock">Not owned</span>}</div>)}</div>
    </div>
  )
}
