// Title: the Carrier's bow at dawn, the name stencilled on the deck, menu items as launch-board switches.
import { useState } from 'react'
import { DEFAULT_PORT, useOnline } from '../online/store'
import { cue, music } from '../audio'
import { allCardIds } from '../data'
import { levelInfo, RUNGS } from '../progress'
import { useApp } from '../store'
import { board } from '../missions'
import { clock } from '../text'
import { query } from '../../engine'
import { TitleFilm } from '../components/TitleFilm'

export function Title() {
  const { save, hasSave, owned, go, newGame, resumeMatch, setCommander, notice, dismissNotice, startTutorial, skipTutorial } = useApp()
  // a first visit is pointed at the guided match (it can be turned down, and stays on the menu)
  const suggest = save.tutorial === null && save.history.length === 0
  const lv = levelInfo(save.xp)
  const [name, setName] = useState('')
  const [confirmNew, setConfirmNew] = useState(false)
  const online = useOnline()
  const [addr, setAddr] = useState(false)
  const [addrText, setAddrText] = useState('')
  music('title')
  const needName = !save.commander
  const m = save.match
  const deck = save.decks.find((d) => d.id === save.selectedDeck)
  const contLabel = m ? `Match in progress: ${m.meta.deckName} against ${m.meta.enemyName}, ${clock(query.timeLeft(m.state))} left` : save.pendingReward ? `A card from your last win is waiting to be picked` : `Commander ${save.commander}, level ${lv.level} ${lv.title}${deck ? ` · deck ${deck.name}` : ''} · ladder ${save.ladder.cleared} of ${RUNGS.length}`
  const Item = (p: { id: string; label: string; note?: string; onClick: () => void; primary?: boolean }) => (
    <button className={'lswitch' + (p.primary ? ' primary' : '')} data-testid={p.id} onClick={() => { cue('ui.click'); p.onClick() }}><i /><span><b>{p.label}</b>{p.note && <small>{p.note}</small>}</span></button>
  )
  return (
    <div className="screen title" data-testid="title">
      <div className="dawn" /><div className="sun" /><div className="sea" /><div className="bow"><i /><i /><i /></div>
      <TitleFilm still={save.settings.reducedMotion} />
      <h1 className="logo">BASTION LINE</h1>
      <p className="tag">Hold the line. Break theirs.</p>
      <nav className="menu">
        {hasSave && <Item id="continue" primary label="Continue" note={contLabel} onClick={() => (save.pendingReward ? go('reward') : m ? resumeMatch() : go('setup'))} />}
        <div className={'tutor-row' + (suggest ? ' suggest' : '')}>
          <Item id="tutorial-entry" primary={suggest} label="Guided first match" note={suggest ? 'New on deck? Take one Bastion step by step, in about three minutes' : save.tutorial === 'done' ? 'Flown. Fly the lesson again: take one Bastion step by step' : 'Take one Bastion step by step, in about three minutes'} onClick={() => { const why = startTutorial(); if (why) useApp.setState({ notice: why }) }} />
          {suggest && <button className="btn small" data-testid="tutorial-skip" onClick={() => { cue('ui.back'); skipTutorial() }}>Not now</button>}
        </div>
        <Item id="new-game" primary={!hasSave && !suggest} label="New game" note={hasSave ? 'Start over with a new starter deck' : 'Choose a starter deck and fly your first match'} onClick={() => (hasSave ? setConfirmNew(true) : newGame())} />
        <Item id="deck" label="Deck" note="Build, save and share decks" onClick={() => go('deck')} />
        <Item id="collection" label="Collection" note={`${owned.size} of ${allCardIds().length} cards · ${save.parts} Parts · build what you are missing`} onClick={() => go('collection')} />
        <Item id="missions-entry" label="Missions" note={(() => { const rows = board(save.missions, Date.now()); const ready = rows.filter((r) => r.done && !r.claimed).length; return ready ? `${ready} reward${ready === 1 ? '' : 's'} ready to collect` : `${rows.filter((r) => r.done).length} of ${rows.length} done · flight school and this week's orders` })()} onClick={() => go('missions')} />
        <div className="online-row">
          <button className="lswitch" data-testid="online-entry" data-reach={online.reach} disabled={online.reach !== 'yes'} onClick={() => { cue('ui.click'); void online.open() }}><i /><span><b>Online</b>
            <small data-testid="online-note">{online.reach === 'yes' ? `Match server found at ${online.server?.replace(/^https?:\/\//, '')}: queue, ranked play and private rooms` : online.reach === 'no' && online.secure ? 'This page is served over https, and a browser will not let it reach a match server on plain http. Open the game from the server\'s own address instead (for example http://<server>:' + DEFAULT_PORT + '): the server serves the game too.' : online.reach === 'no' ? `No match server found. Start one on this network with "npm run server" (port ${DEFAULT_PORT}), or set its address.` : 'Looking for a match server.'}</small></span></button>
          <button className="btn small" data-testid="online-addr" onClick={() => { cue('ui.click'); setAddrText(online.manual); setAddr(true) }}>Server address</button>
        </div>
        <Item id="howto-entry" label="How to play" note="The three jobs, how to take a Bastion, Strikes and Surge" onClick={() => go('howto')} />
        <Item id="settings" label="Settings" onClick={() => go('settings')} />
      </nav>
      <p className="credit">An original game by evilgouki</p>
      {notice && <div className="veil"><div className="clipboard"><span className="clip" /><h2>Notice</h2><p data-testid="notice">{notice}</p><button className="btn" data-testid="notice-ok" onClick={dismissNotice}>Understood</button></div></div>}
      {!notice && needName && (
        <div className="veil"><form className="clipboard" onSubmit={(e) => { e.preventDefault(); cue('ui.confirm'); setCommander(name) }}>
          <span className="clip" /><h2>Commander on deck</h2>
          <p>What name goes on the launch orders? It is kept on this device only.</p>
          <input autoFocus maxLength={24} value={name} placeholder="Commander" data-testid="name-input" onChange={(e) => setName(e.target.value)} />
          <button className="btn stamp" type="submit" data-testid="name-ok">Sign the orders{name.trim() ? ` as ${name.trim()}` : ''}</button>
        </form></div>
      )}
      {addr && (
        <div className="veil"><form className="clipboard" data-testid="addr-form" onSubmit={(e) => { e.preventDefault(); cue('ui.confirm'); void online.setManual(addrText).then(() => { if (!useOnline.getState().error) setAddr(false) }) }}>
          <span className="clip" /><h2>Match server</h2>
          <p>The game looks for a match server where this page came from and on this machine (port {DEFAULT_PORT}). To use another one on your network, give its address. Leave it empty to look in the usual places.</p>
          <input autoFocus value={addrText} placeholder={`192.168.1.20:${DEFAULT_PORT}`} data-testid="addr-input" onChange={(e) => setAddrText(e.target.value)} />
          {online.error && <p className="problems" data-testid="addr-error">{online.error}</p>}
          <div className="col"><button className="btn stamp" type="submit" data-testid="addr-ok">{addrText.trim() ? 'Look for a server there' : 'Look in the usual places'}</button><button className="btn" type="button" onClick={() => { online.clearError(); setAddr(false) }}>Close</button></div>
        </form></div>
      )}
      {confirmNew && (
        <div className="veil"><div className="clipboard"><span className="clip" /><h2>Start over?</h2>
          <p>A new game clears your decks, your collection, Parts, level, ladder progress, match history and any match in progress. Settings are kept.</p>
          <div className="col"><button className="btn danger" data-testid="new-confirm" onClick={() => { setConfirmNew(false); newGame() }}>Clear and start a new game</button><button className="btn" onClick={() => setConfirmNew(false)}>Keep my game</button></div>
        </div></div>
      )}
    </div>
  )
}
