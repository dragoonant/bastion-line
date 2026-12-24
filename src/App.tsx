import { HowToScreen } from './client/screens/HowTo'
import { useEffect } from 'react'
import { cue } from './client/audio'
import { InspectLayer } from './client/components/Inspect'
import { ctl } from './client/match/controller'
import { jointRows } from './client/match/Orders'
import { query } from './engine'
import { MatchScreen } from './client/match/MatchScreen'
import { useMatch } from './client/match/store'
import { Collection } from './client/screens/Collection'
import { DeckBuilder } from './client/screens/DeckBuilder'
import { Result, RewardScreen } from './client/screens/Result'
import { AfterAction } from './client/screens/AfterAction'
import { Missions } from './client/screens/Missions'
import { Bridge, bridgeDebug, useBridge } from './client/components/Bridge'
import { SettingsScreen } from './client/screens/Settings'
import { Setup } from './client/screens/Setup'
import { Starter } from './client/screens/Starter'
import { Title } from './client/screens/Title'
import { played } from './client/audio'
import { useApp } from './client/store'
import { onlineDriver, setOnlineHost, useOnline } from './client/online/store'
import { Online } from './client/screens/Online'
import { OnlineResult } from './client/screens/OnlineResult'
import { OnlineDeck } from './client/screens/OnlineDeck'
import { OnlineMissions } from './client/screens/OnlineMissions'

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
    // online play: where the store looks for a server and how it changes screens; offline play never waits on it
    setOnlineHost({
      saveDelayMs: 500,
      enterMatch: (meta) => useApp.getState().enterOnlineMatch(meta),
      show: (s) => useApp.getState().go(s),
      location: () => window.location,
      fetch: (url, init) => fetch(url, init),
      storage: (() => { try { return window.localStorage } catch { return null } })(),
    })
    void useOnline.getState().probe()
  }, [])
  useEffect(() => {
    // debug hooks for tests and screenshots
    window.__blc = {
      state: () => ctl()?.driver.state ?? null,
      advance: (sec: number) => ctl()?.advance(sec) ?? 0,
      autopilot: (on: boolean) => { const c = ctl(); if (c) c.driver.autopilot = on },
      speed: (n: number) => { const c = ctl(); if (c) c.driver.speed = n },
      freeze: (on: boolean) => { ctl()?.debugFreeze(on) },
      screen: () => useApp.getState().screen,
      go: (s: Parameters<ReturnType<typeof useApp.getState>['go']>[0]) => useApp.getState().go(s),
      save: () => useApp.getState().save,
      ui: () => useMatch.getState(),
      ctl: () => ctl(),
      cues: () => played.slice(),
      online: () => useOnline.getState(),
      seat: () => onlineDriver()?.seat ?? null,
      /** D31: Strike films of this network match: announced by the server, reported over, skipped, and whether one has the screen now */
      /** automatic close-ups of this match: taken, and turned down by the ration (see `allowCloseUp`) */
      closeUps: () => ctl()?.closeUps ?? null,
      /** live coach tips shown this match, in order, and the one on screen */
      hints: () => ({ log: ctl()?.hintLog.slice() ?? [], up: useMatch.getState().hint?.id ?? null }),
      /** the guided first match: its step, whether the clock waits, and what it points at */
      tutorial: () => { const t = useMatch.getState().tutor; return t ? { phase: t.phase, waiting: t.waiting, target: t.target, bastionDown: t.bastionDown } : null },
      films: () => { const c = ctl(); return c ? { count: c.filmCount, done: c.filmsDone, skipped: c.filmsSkipped, playing: c.filmPlaying } : null },
      bridge: () => useBridge.getState().log.slice(),
      bridgeSticky: (on: boolean) => { bridgeDebug.sticky = on; if (!on) useBridge.setState({ line: null }) },
      result: () => useApp.getState().result,
      /** JOINT-1 / OVERDRIVE-1: what the Joint Strike panel and the Overdrive plate are showing */
      orders: () => { const s = ctl()?.driver.state; return s ? { joint: jointRows(s), overdrive: query.overdrive(s, 'A') } : null },
    }
  }, [])
  return (
    <div className={'app' + (settings.reducedMotion ? ' rm' : '') + (settings.colourSafe ? ' cs' : '')} data-screen={screen}>
      {screen === 'title' && <Title />}
      {screen === 'starter' && <Starter />}
      {screen === 'setup' && <Setup />}
      {screen === 'match' && <MatchScreen />}
      {screen === 'afterAction' && <AfterAction />}
      {screen === 'missions' && <Missions />}
      {screen === 'match' && <Bridge />}
      {screen === 'result' && <Result />}
      {screen === 'reward' && <RewardScreen />}
      {screen === 'deck' && <DeckBuilder />}
      {screen === 'collection' && <Collection />}
      {screen === 'settings' && <SettingsScreen />}
      {screen === 'howto' && <HowToScreen />}
      {screen === 'online' && <Online />}
      {screen === 'onlineResult' && <OnlineResult />}
      {screen === 'onlineDeck' && <OnlineDeck />}
      {screen === 'onlineMissions' && <OnlineMissions />}
      <InspectLayer />
    </div>
  )
}
