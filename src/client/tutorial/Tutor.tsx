// The guided first match on screen: the lesson plate (what this step is, what to do now) and the marks on the
// field (where to land). The hand marks its own cards and Strike buttons from the same view (Hand.tsx).
import { useEffect, useReducer } from 'react'
import type { BattlefieldHandle } from '../../scene/Battlefield'
import { cue } from '../audio'
import { bandPolygon, fieldToScreen } from '../match/field'
import { useMatch } from '../match/store'
import { useApp } from '../store'

export function TutorPanel() {
  const t = useMatch((m) => m.tutor)
  const over = useMatch((m) => m.over)
  if (!t || over) return null
  const done = t.phase === 'done'
  return (
    <div className={'tutor' + (t.waiting ? ' waiting' : '') + (done ? ' done' : '')} data-testid="tutor" data-phase={t.phase} data-waiting={t.waiting ? '1' : '0'}>
      <div className="tutor-top"><span>Guided first match<b data-testid="tutor-step">Step {t.n} of {t.of}</b></span>
        {!done && <button className="btn small ghostbtn" data-testid="tutor-leave" onClick={() => { cue('ui.back'); useApp.getState().finishTutorial(false) }}>Leave</button>}
      </div>
      <div className="tutor-pips">{Array.from({ length: t.of }, (_, i) => <i key={i} className={i + 1 < t.n || done ? 'past' : i + 1 === t.n ? 'now' : ''} />)}</div>
      <h4>{t.title}</h4>
      <p>{t.body}</p>
      {!done && <p className="tutor-ask" data-testid="tutor-ask"><b>{t.waiting ? 'Your move' : 'Now'}</b>{t.ask}</p>}
      {!done && t.waiting && <span className="tutor-clock">The clock waits for you.</span>}
      {done && <button className="btn stamp" data-testid="tutor-finish" onClick={() => { cue('ui.confirm'); useApp.getState().finishTutorial(true) }}>Lesson complete: back to the title</button>}
    </div>
  )
}

/** Where to land: a ring on a spot, or a lit stretch of the lane, drawn over the 3D field. */
export function TutorMarks({ handle }: { handle: BattlefieldHandle | null }) {
  const t = useMatch((m) => m.tutor)
  const busy = useMatch((m) => m.aim !== null || m.held || m.over || m.killCam || m.paused)
  const [, bump] = useReducer((n: number) => n + 1, 0)
  const pointAt = t ? [...(t.waiting ? t.target.cards.map((i) => `hand-${i}`) : []), ...(t.target.strike !== undefined ? [`hand-${t.target.strike}`] : [])] : []
  const field = !!t && t.waiting && !!(t.target.spot || t.target.strip)
  const on = field || pointAt.length > 0
  useEffect(() => {
    if (!on) return
    const id = window.setInterval(bump, 40) // the camera moves: keep the marks on the lane
    return () => window.clearInterval(id)
  }, [on])
  if (!handle || !t || !on || busy) return null
  const { spot, strip } = t.target
  const at = !field ? null : spot ? fieldToScreen(handle, spot.lane, spot.pos) : strip ? fieldToScreen(handle, strip.lane, (strip.from + strip.to) / 2) : null
  // an arrow over each marked card and over the Strike to press (their places are read from the page itself)
  const arrows = pointAt.map((id) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect()).filter((r): r is DOMRect => !!r && r.width > 0)
  return (
    <>
      {at && (
        <div className="tutor-marks" data-testid="tutor-mark" data-x={Math.round(at.x)} data-y={Math.round(at.y)}>
          {strip && <svg className="tutor-band"><polygon points={bandPolygon(handle, strip.lane, strip.from, strip.to)} /></svg>}
          {spot && <i className="tutor-ring" style={{ left: at.x, top: at.y }} />}
          <span className="tutor-here" style={{ left: at.x, top: at.y }}>Land here</span>
        </div>
      )}
      <div className="tutor-arrows">{arrows.map((r, i) => <i key={i} className="tutor-arrow" data-testid="tutor-arrow" style={{ left: r.left + r.width / 2, top: r.top }} />)}</div>
    </>
  )
}
