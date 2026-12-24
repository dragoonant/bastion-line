import { CLOSEUP_GAP_MS } from '../match/closeups'
import type { Quality } from '../save'
import { useApp } from '../store'
import { cue } from '../audio'

export function SettingsPanel() {
  const st = useApp((a) => a.save.settings)
  const update = useApp((a) => a.updateSettings)
  const vol = (key: 'master' | 'music' | 'effects', label: string) => (
    <label className="row"><span>{label}</span>
      <input type="range" min={0} max={100} step={5} value={Math.round(st[key] * 100)} data-testid={`vol-${key}`} onChange={(e) => update({ [key]: Number(e.target.value) / 100 })} onPointerUp={() => cue('ui.confirm')} onKeyUp={() => cue('ui.click')} />
      <b>{Math.round(st[key] * 100)}</b>
    </label>
  )
  const toggle = (key: 'reducedMotion' | 'colourSafe' | 'closeUps' | 'coachHints', label: string, note: string) => (
    <button className={'switch' + (st[key] ? ' on' : '')} data-testid={`set-${key}`} onClick={() => { cue('ui.click'); update({ [key]: !st[key] }) }}>
      <i /><span><b>{label}</b><small>{note}</small></span>
    </button>
  )
  return (
    <div className="settings" data-testid="settings">
      <h2>Settings</h2>
      <div className="row"><span>Picture quality</span>
        <div className="seg">{(['high', 'medium', 'low'] as Quality[]).map((q) => <button key={q} className={st.quality === q ? 'on' : ''} data-testid={`q-${q}`} onClick={() => { cue('ui.click'); update({ quality: q }) }}>{q}</button>)}</div>
      </div>
      {vol('master', 'Master volume')}{vol('music', 'Music')}{vol('effects', 'Effects')}
      <p className="muted" data-testid="sound-note">The sliders change the sound as you move them; let go to hear a test tone. Launch-officer and Operator lines follow the Effects level. Sound starts after your first click or key press.</p>
      {toggle('reducedMotion', 'Reduced motion', 'Calmer interface: no slides, pulses or shaking panels, shorter end sequence.')}
      {toggle('closeUps', 'Automatic close-ups', `The camera goes to a Bastion as it falls and, against the AI, to a machine as it is destroyed: at most once every ${CLOSEUP_GAP_MS / 1000} s, never while you aim or a ring is open. Off: your view is never taken for these.`)}
      {toggle('coachHints', 'Coach hints', 'Short tips during matches against the AI when something is going wrong: one at a time, never more than one in 20 seconds. Never shown online.')}
      {toggle('colourSafe', 'Colour-safe markers', 'Adds shapes and hatching to faction and side colours.')}
    </div>
  )
}

export function SettingsScreen() {
  const go = useApp((a) => a.go)
  return (
    <div className="screen plain"><div className="clipboard wide"><span className="clip" /><SettingsPanel /><button className="btn" data-testid="back" onClick={() => { cue('ui.back'); go('title') }}>Back to the title</button></div></div>
  )
}
