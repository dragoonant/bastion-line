// A component that must redraw on a timer (marks that follow the moving camera, a countdown).
//
// Why not a plain `setInterval(() => setState(...))`: a state update made from a timer is a deferred update, drawn
// in a later task. The match store updates many times a second, and each of those is drawn at once. React counts
// every at-once draw that ends with a deferred one still waiting, and at fifty in a row it throws "Maximum update
// depth exceeded" (error 185). On a slow or busy machine the deferred draw can be kept waiting that long (it is
// started over each time the store changes), and the match screen crashed mid-match. Committing the timer's
// update at once (`flushSync`) leaves nothing waiting.
import { useEffect, useReducer } from 'react'
import { flushSync } from 'react-dom'

export function useTicker(on: boolean, ms: number, alsoOnResize = false): void {
  const [, bump] = useReducer((n: number) => (n + 1) % 1_000_000, 0)
  useEffect(() => {
    if (!on) return
    const now = (): void => flushSync(bump)
    const id = window.setInterval(now, ms)
    if (alsoOnResize) window.addEventListener('resize', now)
    return () => { window.clearInterval(id); if (alsoOnResize) window.removeEventListener('resize', now) }
  }, [on, ms, alsoOnResize])
}
