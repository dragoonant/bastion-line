import { useEffect } from 'react'
import { cue } from './client/audio'
import { InspectLayer } from './client/components/Inspect'
import { ctl } from './client/match/controller'
import { MatchScreen } from './client/match/MatchScreen'
import { useMatch } from './client/match/store'
import { Collection } from './client/screens/Collection'
import { DeckBuilder } from './client/screens/DeckBuilder'
import { Result, RewardScreen } from './client/screens/Result'
import { SettingsScreen } from './client/screens/Settings'
import { Setup } from './client/screens/Setup'
import { Starter } from './client/screens/Starter'
import { Title } from './client/screens/Title'
import { played } from './client/audio'
import { useApp } from './client/store'

declare global { interface Window { __blc?: unknown } }

export function App() {
  const screen = useApp((a) => a.screen)
  const settings = useApp((a) => a.save.settings)
  useEffect(() => {
    // a soft tick when the mouse moves onto a button (rate-limited by the audio manifest)
    const over = (e: PointerEvent): void => {
      if (e.pointerType !== 'mouse') return
      const b = (e.target as Element | null)?.closest?.('button')
      if (b && !(b as HTMLButtonElement).disabled && !b.contains(e.relatedTarget as Node | null)) cue('ui.hover')
    }
    document.addEventListener('pointerover', over)
    return () => document.removeEventListener('pointerover', over)
  }, [])
  useEffect(() => {
    // debug hooks for tests and screenshots
    window.__blc = {
      state: () => ctl()?.driver.state ?? null,
      advance: (sec: number) => ctl()?.advance(sec) ?? 0,
      autopilot: (on: boolean) => { const c = ctl(); if (c) c.driver.autopilot = on },
      speed: (n: number) => { const c = ctl(); if (c) c.driver.speed = n },
      freeze: (on: boolean) => { const c = ctl(); if (c) c.driver.frozen = on },
      screen: () => useApp.getState().screen,
      save: () => useApp.getState().save,
      ui: () => useMatch.getState(),
      ctl: () => ctl(),
      cues: () => played.slice(),
    }
  }, [])
  return (
    <div className={'app' + (settings.reducedMotion ? ' rm' : '') + (settings.colourSafe ? ' cs' : '')} data-screen={screen}>
      {screen === 'title' && <Title />}
      {screen === 'starter' && <Starter />}
      {screen === 'setup' && <Setup />}
      {screen === 'match' && <MatchScreen />}
      {screen === 'result' && <Result />}
      {screen === 'reward' && <RewardScreen />}
      {screen === 'deck' && <DeckBuilder />}
      {screen === 'collection' && <Collection />}
      {screen === 'settings' && <SettingsScreen />}
      <InspectLayer />
    </div>
  )
}
