// Network play only: the opponent-disconnected banner with its countdown, and the overlay shown while the local
// player's own connection is being restored.
import { useEffect, useState } from 'react'
import { useOnline } from '../online/store'
import { useMatch } from './store'

export function NetBanners() {
  const opp = useMatch((m) => m.opp)
  const over = useMatch((m) => m.over)
  const remote = useMatch((m) => m.remote)
  const status = useOnline((o) => o.status)
  const info = useOnline((o) => o.info)
  const [, tick] = useState(0)
  const away = !!opp && !opp.connected
  const down = remote && status !== 'online'
  const [downAt, setDownAt] = useState(0)
  useEffect(() => { if (down) setDownAt(performance.now()) }, [down])
  useEffect(() => {
    if (!away && !down) return
    const t = window.setInterval(() => tick((n) => n + 1), 250)
    return () => window.clearInterval(t)
  }, [away, down])
  if (!remote || over) return null
  const left = opp ? Math.max(0, Math.ceil((opp.until - performance.now()) / 1000)) : 0
  const mine = Math.max(0, Math.ceil(((info?.reconnectMs ?? 60000) - (performance.now() - downAt)) / 1000))
  return (
    <>
      {away && !down && <div className="netbanner" data-testid="opp-away"><b>Opponent disconnected</b><span>The match goes on. They forfeit in {left} s unless they return.</span></div>}
      {down && (
        <div className="veil net" data-testid="reconnecting"><div className="clipboard"><span className="clip" /><h2>Reconnecting</h2>
          <p>The link to the match server dropped. The match is still running there and your units fight on. Trying again: you forfeit in about {mine} s.</p></div></div>
      )}
    </>
  )
}
