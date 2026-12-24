// The bridge channel during a match: listens to the match's events, lets the announcer choose a line, speaks it
// through the voice seam and shows it as a caption (the caption is all there is until the audio clips exist).
import { useEffect } from 'react'
import { create } from 'zustand'
import { Announcer, type BridgeLine } from '../announcer'
import { say } from '../audio'
import { deckFaction } from '../data'
import { eventTap } from '../eventTap'
import { debug, useApp } from '../store'

interface BridgeState { line: BridgeLine | null; n: number; log: string[] }
export const useBridge = create<BridgeState>(() => ({ line: null, n: 0, log: [] }))
/** debug: keep a caption up until the next one (for screenshots) */
export const bridgeDebug = { sticky: false }

export function Bridge() {
  const meta = useApp((a) => a.meta)
  const matchKey = useApp((a) => a.matchKey)
  const line = useBridge((b) => b.line)
  const n = useBridge((b) => b.n)
  useEffect(() => {
    if (!meta) return
    const ann = new Announcer(deckFaction(meta.deckA) ?? 'concord')
    let timer = 0
    useBridge.setState({ line: null, log: [] })
    eventTap.fn = (state, events) => {
      const l = ann.feed(state, events)
      if (!l) return
      const b = useBridge.getState()
      useBridge.setState({ line: l, n: b.n + 1, log: [...b.log.slice(-63), l.id] })
      if (debug.speed === 1) say(l.id) // a fast-forwarded match keeps the captions and stays quiet
      window.clearTimeout(timer)
      timer = window.setTimeout(() => { if (!bridgeDebug.sticky) useBridge.setState({ line: null }) }, (l.seconds + 1.2) * 1000)
    }
    return () => { eventTap.fn = null; window.clearTimeout(timer); useBridge.setState({ line: null }) }
  }, [meta, matchKey])
  if (!line) return null
  return (
    <div key={n} className={`bridge w-${line.who} v-${line.voice}`} data-testid="bridge-line" data-line={line.id}>
      <span className="bridge-who">{line.who === 'intercept' ? 'Intercept' : 'Bridge'} · {line.speaker}</span>
      <p>{line.text}</p>
    </div>
  )
}
