// Online play: the account, the first deck of a new online Commander, and the lobby (queues, private room, deck,
// rank, leaderboard). Everything shown here is the server's profile; a banner says so on every view.
import { cleanMissions, unclaimed } from '../missions'
import { useEffect, useRef, useState } from 'react'
import { cue, music } from '../audio'
import { CardFace } from '../components/CardFace'
import { FactionIcon } from '../components/Icons'
import { bind, inspectHandlers } from '../components/Inspect'
import { allCardIds, deckFaction, FACTION_NAME, nameOf, starterIds, starters } from '../data'
import { deckProblem, guestRankedClosed, useOnline, usableDecks, type Waiting } from '../online/store'
import { deckFromDraft } from '../save'
import { useApp } from '../store'
import { LIMITS, type Profile } from '../../net/protocol'
import { OnlineRewardPick } from './OnlineResult'

function Face({ id, scale }: { id: string; scale: number }) {
  const h = useRef(inspectHandlers(() => ({ kind: 'card', id }))).current
  return <CardFace id={id} scale={scale} {...bind(h)} />
}
const rankText = (p: Profile): string => (p.ranked.placed ? `${p.ranked.tier} ${p.ranked.step} · ${p.ranked.rating}` : 'Unplaced')
const owned = (p: Profile): number => Object.values(p.collection).filter((n) => n > 0).length

/** A guest keeps everything and becomes a Commander with a passphrase, which opens Ranked. The passphrase lives in this
 *  form only until it is sent. */
function GuestUpgrade() {
  const { upgrade, busy, error, clearError } = useOnline()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [pass, setPass] = useState('')
  const nameOk = name.trim().length >= LIMITS.nameMin && name.trim().length <= LIMITS.nameMax
  const passOk = pass.length >= LIMITS.passMin && pass.length <= LIMITS.passMax
  if (!open) return (
    <button className="btn small" data-testid="guest-upgrade-open" onClick={() => { cue('ui.click'); clearError(); setOpen(true) }}>Become a Commander to fly Ranked</button>
  )
  return (
    <form className="on-upgrade" data-testid="guest-upgrade" autoComplete="off" onSubmit={(e) => { e.preventDefault(); cue('ui.confirm'); const p = pass; setPass(''); void upgrade(name.trim(), p) }}>
      <p className="small">Take a Commander name and a passphrase. Your cards, decks, Parts and missions stay; your rank starts unplaced.</p>
      <label className="on-field"><span>Commander name</span>
        <input value={name} maxLength={LIMITS.nameMax} data-testid="upg-name" onChange={(e) => { clearError(); setName(e.target.value) }} placeholder="3 to 24 letters, digits or spaces" />
      </label>
      <label className="on-field"><span>Passphrase</span>
        <input type="password" value={pass} maxLength={LIMITS.passMax} autoComplete="new-password" data-testid="upg-pass" onChange={(e) => { clearError(); setPass(e.target.value) }} placeholder={`${LIMITS.passMin} characters or more`} />
      </label>
      <p className="muted small">Use a passphrase you use nowhere else. It is sent to the server and never saved on this device.</p>
      {error && <p className="problems" data-testid="upg-error">{error}</p>}
      <div className="bar">
        <button className="btn stamp" type="submit" disabled={busy || !nameOk || !passOk} data-testid="upg-go">Enlist{nameOk ? ` ${name.trim()}` : ''}</button>
        <button className="btn small" type="button" data-testid="upg-cancel" onClick={() => { cue('ui.back'); setPass(''); setOpen(false) }}>Not now</button>
      </div>
    </form>
  )
}

/** The strip that says whose profile this is: the server's, never the local save. */
export function ProfileStrip() {
  const { profile, latency, server, status, logout, leave, busy } = useOnline()
  return (
    <header className="bar on-strip" data-testid="online-strip">
      <span className="on-badge" data-testid="profile-kind">Online profile</span>
      {profile ? (
        <>
          <b className="on-name" data-testid="online-name">{profile.name}{profile.guest ? ' (guest)' : ''}</b>
          <span>Level {profile.level} {profile.title}</span>
          <span data-testid="online-cards">{owned(profile)} of {allCardIds().length} cards</span>
          <span data-testid="online-parts">{profile.parts} Parts</span>
          <span data-testid="online-rank">{rankText(profile)}</span>
        </>
      ) : <span className="muted">Not signed in. Your local Commander and save are untouched.</span>}
      <span className="on-gap" />
      <span className={'on-net ' + (status === 'online' ? (latency < 120 ? 'good' : latency < 250 ? 'fair' : 'poor') : 'down')} data-testid="latency">
        <i /><i /><i />{status === 'online' ? `${latency} ms` : status === 'connecting' ? 'Connecting' : 'No connection'}
      </span>
      <span className="muted small" data-testid="server-addr">{server?.replace(/^https?:\/\//, '')}</span>
      {profile && <button className="btn small" disabled={busy} data-testid="sign-out" onClick={() => { cue('ui.click'); void logout() }}>Sign out</button>}
      <button className="btn small" data-testid="online-back" onClick={() => { cue('ui.back'); leave() }}>Title</button>
    </header>
  )
}

function Account() {
  const { register, login, guest, busy, error, closedWhy } = useOnline()
  const local = useApp((a) => a.save.commander)
  const [mode, setMode] = useState<'in' | 'new' | 'guest'>('in')
  const [name, setName] = useState(local)
  // the passphrase lives only in this field while it is typed: it is passed to the net client and cleared
  const [pass, setPass] = useState('')
  const nameOk = name.trim().length >= LIMITS.nameMin && name.trim().length <= LIMITS.nameMax
  const passOk = pass.length >= LIMITS.passMin && pass.length <= LIMITS.passMax
  const submit = (e: React.FormEvent): void => {
    e.preventDefault()
    cue('ui.confirm')
    const p = pass
    setPass('')
    if (mode === 'guest') void guest(name.trim() || undefined)
    else if (mode === 'new') void register(name.trim(), p)
    else void login(name.trim(), p)
  }
  return (
    <div className="on-center">
      <form className="clipboard wide" data-testid="account" onSubmit={submit} autoComplete="off">
        <span className="clip" />
        <h2>Report to the flight line</h2>
        <div className="seg" role="tablist">
          <button type="button" className={mode === 'in' ? 'on' : ''} data-testid="acct-in" onClick={() => setMode('in')}>Sign in</button>
          <button type="button" className={mode === 'new' ? 'on' : ''} data-testid="acct-new" onClick={() => setMode('new')}>New Commander</button>
          <button type="button" className={mode === 'guest' ? 'on' : ''} data-testid="acct-guest" onClick={() => setMode('guest')}>Guest</button>
        </div>
        <label className="on-field"><span>Commander name{mode === 'guest' ? ' (optional)' : ''}</span>
          <input value={name} maxLength={LIMITS.nameMax} data-testid="acct-name" onChange={(e) => setName(e.target.value)} placeholder="3 to 24 letters, digits or spaces" />
        </label>
        {mode !== 'guest' && (
          <label className="on-field"><span>Passphrase</span>
            <input type="password" value={pass} maxLength={LIMITS.passMax} autoComplete={mode === 'new' ? 'new-password' : 'current-password'} data-testid="acct-pass" onChange={(e) => setPass(e.target.value)} placeholder={`${LIMITS.passMin} characters or more`} />
          </label>
        )}
        <p className="muted small">
          {mode === 'guest' ? 'A guest lasts as long as this browser keeps its session. Its collection and rank are real but cannot be signed into from another device.'
            : 'This server is for your home network and speaks a plain connection: use a passphrase you use nowhere else. It is sent to the server and never saved on this device.'}
        </p>
        {closedWhy && <p className="problems" data-testid="closed-why">{closedWhy}</p>}
        {error && <p className="problems" data-testid="online-error">{error}</p>}
        <button className="btn stamp" type="submit" disabled={busy || (mode !== 'guest' && (!nameOk || !passOk)) || (mode === 'guest' && name.trim().length > 0 && !nameOk)} data-testid="acct-go">
          {mode === 'guest' ? 'Enter as a guest' : mode === 'new' ? `Enlist${nameOk ? ` ${name.trim()}` : ''}` : `Sign in${nameOk ? ` as ${name.trim()}` : ''}`}
        </button>
      </form>
    </div>
  )
}

function FirstDeck() {
  const { chooseStarter, importLocal, busy, error } = useOnline()
  const save = useApp((a) => a.save)
  const [sel, setSel] = useState<string | null>(null)
  const selF = sel ? deckFaction(starters[sel]!) : null
  const canImport = !!save.starter
  return (
    <div className="on-first" data-testid="online-starter">
      <div className="on-firsthead"><h2>Your first online deck</h2><p className="muted">A new online Commander starts with one starter deck: its cards are your whole online collection. Right-click or hold a card to read it.</p></div>
      <div className="on-firstbody">
      <div className="on-starters">
        {starterIds.map((k) => {
          const d = starters[k]!
          const f = deckFaction(d)
          return (
            <button key={k} className={`starterdeck${sel === k ? ' on' : ''} ${f ? `f-${f}` : ''}`} data-testid={`ostarter-${k}`} onClick={() => { cue('ui.arm'); setSel(k) }}>
              <h3>{f && <FactionIcon f={f} size={24} />} {f ? FACTION_NAME[f] : k}</h3>
              <div className="on-faces">{d.sorties.flatMap((s) => [s.rig, s.operator]).map((id) => <Face key={id} id={id} scale={0.4} />)}{[d.tactics.main, d.tactics.sub].filter((x): x is string => !!x).map((t) => <Face key={t} id={t} scale={0.4} />)}</div>
            </button>
          )
        })}
      </div>
      <div className="on-import plate" data-testid="import-offer">
        <h3>Or bring this device's Commander</h3>
        <p className="muted small">
          The server takes your local save as a claim, once, and grants: the cards of your starter deck; up to 10 other cards you own, one copy each, Line or Veteran only; up to 200 Parts; experience up to Commander level 5; and your saved decks that are legal with those cards. Pending rewards and ladder progress stay on this device. Your local save is not changed.
        </p>
        <button className="btn" disabled={busy || !canImport} data-testid="import-go" onClick={() => { cue('ui.confirm'); void importLocal(save) }}>{canImport ? `Import ${save.commander || 'this Commander'}` : 'No local Commander to import yet'}</button>
      </div>
      {error && <p className="problems" data-testid="online-error">{error}</p>}
      </div>
      <footer className="bar foot">
        <span />
        <button className="btn stamp" disabled={!sel || busy} data-testid="ostarter-confirm" onClick={() => { if (sel) { cue('ui.confirm'); void chooseStarter(sel) } }}>{sel && selF ? `Take the ${FACTION_NAME[selF]} deck online` : 'Pick a deck above'}</button>
      </footer>
    </div>
  )
}

const WAIT_TITLE: Record<Waiting['kind'], string> = { casual: 'Casual queue', ranked: 'Ranked queue', room: 'Private room' }
/** Seconds waited before the fill-in AI is offered. */
const OFFER_AFTER_S = 8
function WaitPanel({ w }: { w: Waiting }) {
  const { cancel, queue, info, busy } = useOnline()
  const [, tick] = useState(0)
  useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 500); return () => window.clearInterval(t) }, [])
  const sec = Math.max(0, Math.floor((Date.now() - w.since) / 1000))
  const mm = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
  const fillS = Math.round((info?.aiFillMs ?? 20000) / 1000)
  return (
    <div className="on-wait plate" data-testid="waiting" data-kind={w.kind}>
      <h3>{WAIT_TITLE[w.kind]}</h3>
      {w.kind === 'room' ? (
        <>
          <p className="muted">Give this code to the other Commander. The match starts when they join.</p>
          <div className="on-code" data-testid="room-code">{w.code}</div>
        </>
      ) : <p className="muted">{w.fillAi ? `Looking for a Commander. If nobody answers, a fill-in AI takes the seat within ${fillS} s (no rating change).` : 'Looking for a Commander on this server.'}</p>}
      <div className="on-timer" data-testid="wait-timer">{mm}</div>
      {w.kind !== 'room' && !w.fillAi && sec >= OFFER_AFTER_S && (
        <div className="on-offer" data-testid="ai-offer">
          <p>Nobody yet. Fly against a fill-in AI instead? It pays the usual card and never changes your rating.</p>
          <button className="btn" disabled={busy} data-testid="ai-accept" onClick={() => { cue('ui.confirm'); void queue(w.kind === 'ranked' ? 'ranked' : 'casual', true) }}>Yes, fill the seat with the AI</button>
        </div>
      )}
      <button className="btn danger" data-testid="wait-cancel" onClick={() => { cue('ui.back'); cancel() }}>{w.kind === 'room' ? 'Close the room' : 'Leave the queue'}</button>
    </div>
  )
}

function Lobby({ p }: { p: Profile }) {
  const { deckId, pickDeck, queue, createRoom, joinRoom, waiting, busy, error, leaders, loadLeaders, sendDeck, clearError, openDecks, openMissions, canMissions, info, profile: prof } = useOnline()
  const ready = canMissions && prof ? unclaimed(cleanMissions((prof as { missions?: unknown }).missions), Date.now()) : 0
  const localDecks = useApp((a) => a.save.decks)
  const [code, setCode] = useState('')
  useEffect(() => { void loadLeaders() }, [loadLeaders])
  const ok = usableDecks(p)
  const deck = p.decks.find((d) => d.id === deckId)
  const blocked = !!p.pendingReward
  const can = !!deck && !waiting && !busy && !blocked
  const sendable = localDecks.map((d) => ({ d, deck: deckFromDraft(d.draft) })).filter((x) => deckProblem(x.deck, p.collection) === null && !p.decks.some((s) => s.name === x.d.name)).slice(0, 3)
  const r = p.ranked
  const noRank = guestRankedClosed(p, info)
  return (
    <div className="on-lobby" data-testid="lobby">
      <section className="plate on-col">
        <h3>Deck</h3>
        <p className="muted small">Only decks that are legal with your online collection are listed.</p>
        <div className="on-decks" data-testid="online-decks">
          {p.decks.map((d) => {
            const why = deckProblem(d.deck, p.collection)
            return (
              <button key={d.id} className={'on-deck' + (d.id === deckId ? ' on' : '')} disabled={why !== null} data-testid={`odeck-${d.id}`} onClick={() => { cue('ui.arm'); pickDeck(d.id) }}>
                <b>{d.name}</b><small>{why ?? d.deck.sorties.map((s) => nameOf(s.rig)).join(' · ')}</small>
              </button>
            )
          })}
          {ok.length === 0 && <p className="problems">No legal deck in your online profile.</p>}
        </div>
        {deck && <div className="on-faces" data-testid="online-deck-faces">{deck.deck.sorties.flatMap((s) => [s.rig, s.operator]).map((id) => <Face key={id} id={id} scale={0.44} />)}{[deck.deck.tactics.main, deck.deck.tactics.sub].filter((x): x is string => !!x).map((t) => <Face key={t} id={t} scale={0.44} />)}</div>}
        <div className="bar"><button className="btn small" disabled={busy} data-testid="online-edit-decks" onClick={() => { cue('ui.click'); openDecks() }}>Edit online decks</button>
          {canMissions && <button className="btn small" disabled={busy} data-testid="online-missions" onClick={() => { cue('ui.click'); openMissions() }}>Missions{ready > 0 ? ` (${ready} to collect)` : ''}</button>}</div>
        {sendable.length > 0 && p.decks.length < LIMITS.decksMax && (
          <div className="on-send">
            <p className="muted small">Local decks you could also fly online (every card is in your online collection):</p>
            {sendable.map((x) => <button key={x.d.id} className="btn small" disabled={busy} data-testid={`send-${x.d.id}`} onClick={() => { cue('ui.save'); void sendDeck(x.d.name, x.deck) }}>Copy "{x.d.name}" to the online profile</button>)}
          </div>
        )}
      </section>

      <section className="plate on-col">
        {blocked ? <OnlineRewardPick /> : waiting ? <WaitPanel w={waiting} /> : (
          <>
            <h3>Find a match</h3>
            <button className="on-play" disabled={!can || noRank} data-testid="queue-ranked" onClick={() => { cue('ui.confirm'); void queue('ranked') }}>
              <b>Ranked</b><small data-testid="ranked-note">{noRank ? 'Closed to guests: a guest could start over whenever a rating went badly.' : r.placed ? `${r.tier} ${r.step} · rating ${r.rating} · ${r.wins} W ${r.losses} L` : `Unplaced: your first ranked match sets your rank${r.games > 0 ? '' : ' (start 1000)'}`}</small>
            </button>
            {noRank && <GuestUpgrade />}
            <button className="on-play" disabled={!can} data-testid="queue-casual" onClick={() => { cue('ui.confirm'); void queue('casual') }}>
              <b>Casual</b><small>First come, first paired. No rating.</small>
            </button>
            <div className="on-room">
              <button className="on-play" disabled={!can} data-testid="room-create" onClick={() => { cue('ui.confirm'); void createRoom() }}>
                <b>Private room</b><small>Make a code for a friend. Unrated.</small>
              </button>
              <form className="on-join" onSubmit={(e) => { e.preventDefault(); cue('ui.confirm'); void joinRoom(code) }}>
                <input value={code} maxLength={LIMITS.roomCodeLength} placeholder="Room code" data-testid="room-code-input" onChange={(e) => { clearError(); setCode(e.target.value.toUpperCase()) }} />
                <button className="btn" type="submit" disabled={!can || code.trim().length !== LIMITS.roomCodeLength} data-testid="room-join">Join{code.trim().length === LIMITS.roomCodeLength ? ` room ${code.trim()}` : ' by code'}</button>
              </form>
            </div>
          </>
        )}
        {error && <p className="problems" data-testid="online-error">{error}</p>}
      </section>

      <section className="plate on-col">
        <h3>Rank</h3>
        <div className="on-rank" data-testid="rank-panel">
          <b>{r.placed ? `${r.tier} ${r.step}` : 'Unplaced'}</b>
          <span>{r.placed ? `Rating ${r.rating}` : 'Fly a ranked match to be placed'}</span>
          <span>{r.games} ranked · {r.wins} won · {r.losses} lost{r.streak > 1 ? ` · ${r.streak} in a row` : ''}</span>
        </div>
        <h3>Leaderboard</h3>
        <div className="on-board" data-testid="leaderboard">
          {leaders === null ? <p className="muted small">Loading.</p> : leaders.length === 0 ? <p className="muted small">Nobody has flown a ranked match on this server yet.</p>
            : leaders.slice(0, 10).map((l) => <div key={l.rank} className={'on-lrow' + (l.name === p.name ? ' me' : '')}><i>{l.rank}</i><b>{l.name}</b><span>{l.tier} {l.step}</span><em>{l.rating}</em></div>)}
        </div>
        <h3>Recent matches</h3>
        <div className="on-board" data-testid="online-history">
          {p.history.length === 0 ? <p className="muted small">None yet.</p>
            : p.history.slice(-5).reverse().map((h) => <div key={h.matchId} className={`on-lrow h-${h.result}`}><i>{h.result === 'win' ? 'W' : h.result === 'loss' ? 'L' : 'D'}</i><b>{h.enemy}</b><span>{h.mode}</span><em>{h.ratingDelta ? `${h.ratingDelta > 0 ? '+' : ''}${h.ratingDelta}` : ''}</em></div>)}
        </div>
      </section>
    </div>
  )
}

export function Online() {
  const { view, profile, status, busy, error, server } = useOnline()
  music('deck')
  return (
    <div className="screen plain online" data-testid="online" data-view={view}>
      <ProfileStrip />
      {status !== 'online' ? (
        <div className="on-center"><div className="clipboard" data-testid="online-connecting"><span className="clip" /><h2>{status === 'connecting' || busy ? 'Raising the flight line' : 'No answer'}</h2>
          <p>{status === 'connecting' || busy ? `Connecting to ${server ?? 'the server'}.` : error ?? 'The match server is not answering. It is retried by itself; your local game is not affected.'}</p></div></div>
      ) : view === 'account' || !profile ? <Account /> : view === 'starter' ? <FirstDeck /> : <Lobby p={profile} />}
    </div>
  )
}
