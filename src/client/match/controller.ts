// Runs one match: owns the sim loop timer, feeds the 3D scene, turns player input into engine commands
// (every one checked by the engine first) and keeps the HUD store current. No rules maths here.
import { ENGINE_VERSION, query, tn } from '../../engine'
import type { Command, GameEvent, Lane, Setup, Side, State, Timing } from '../../engine'
import type { BattlefieldHandle } from '../../scene/Battlefield'
import type { CameraPreset, SceneEvent } from '../../scene/types'
import { cue, duck, loop, music, say as sayLine, type Cue } from '../audio'
import { db } from '../data'
import { inboundOf, launchBlock, launchCommand, launchRange } from '../launchApi'
import type { MatchMeta, MatchSnapshot } from '../save'
import { SceneAdapter, sortieId } from '../sceneAdapter'
import { newAudioMemo, soundsFor, type Sound } from './matchAudio'
import { localDriver, resumeLocalDriver, type DriverEnd, type MatchDriver } from '../driver'
import { debug, useApp } from '../store'
import { callout, whyNot } from '../text'
import { setFieldLength } from './field'
import { closeUpAllowed } from './closeups'
import { HINT_RULES, newHintMemory, stepHints, type HintId } from './hints'
import { initialUi, useMatch, type Aim, type FeedItem, type InboundMark } from './store'

/** Timing-ring feel (input skill, not rules): where the ring meets the mark and how wide each band is, as a share of the ring's run. */
export const RING = { sweet: 0.78, perfect: 0.07, good: 0.17, strikeMs: 1300 }
export function judge(p: number): Timing {
  const d = Math.abs(p - RING.sweet)
  return d <= RING.perfect ? 'perfect' : d <= RING.good ? 'good' : 'miss'
}
const MAJOR = new Set<SceneEvent['type']>(['bastionFallen', 'carrierExposed', 'surge', 'end', 'launch', 'downed'])
const COACH_ORDER = ['brace', 'strike', 'ability', 'intercept', 'guard', 'surge', 'supply', 'launch'] as const
type CoachId = (typeof COACH_ORDER)[number]
/** A coach prompt stays on screen at most this long. */
const COACH_MS = 8000
const COACH_INFO: ReadonlySet<string> = new Set(['supply', 'guard', 'surge', 'intercept'])

function playSounds(list: Sound[]): void {
  for (const x of list) {
    if ('cue' in x) cue(x.cue)
    else if ('say' in x) sayLine(x.say)
    else if ('music' in x) music(x.music)
    else if ('loop' in x) loop(x.loop, x.on)
    else duck(x.duck)
  }
}

let current: MatchController | null = null
export const ctl = (): MatchController | null => current

export class MatchController {
  /** whatever runs the match: the local AI match by default, or a driver handed in (network play) */
  readonly driver: MatchDriver
  private audioMemo = newAudioMemo()
  readonly adapter = new SceneAdapter(db)
  handle: BattlefieldHandle | null = null
  private inbound: InboundMark[] = []
  private timer = 0
  private last = 0
  private nextId = 1
  private feed: FeedItem[] = []
  private pausedByUser = false
  /** a kill-cam has the screen; `deathClock` is whether it holds the match clock (local play at the real pace) */
  private deathHold = false
  private deathClock = false
  private aimTimer = 0
  private endTimer = 0
  /** the end sequence's own wait, without a signature's length (a skipped signature shortens the end to this) */
  private endWait = 0
  private finished = false
  private quiet = false
  private heldStart: SceneEvent | null = null
  private coachShown = new Map<string, number>()
  private coachGone = new Set<string>()
  private bastionHit = false
  private remoteEnd: DriverEnd | null = null
  private wantFinish = false
  /** a signature attack is playing: the local clock waits for it (presentation only; the Strike has resolved) */
  private cineHold = false
  private cineTimer = 0
  /** a ring for a Strike that opened while a signature played: it opens when the signature hands back */
  private pendingAim: Aim | null = null
  private hintMem = newHintMemory()
  /** the tips shown this match, in order (debug and tests) */
  readonly hintLog: HintId[] = []
  /** when the last close-up or Strike film gave the camera back (ms, page clock) */
  private closeUpAt = -1e9
  /** automatic close-ups of this match: taken, and turned down by `allowCloseUp` (debug and tests) */
  readonly closeUps = { shown: 0, passed: 0 }
  /** D31, network play: the server is holding the clock for a Strike film until this screen reports it over */
  private filmOpen = false
  /** debug and tests: films the server announced, and how each was reported back */
  filmCount = 0
  filmsDone = 0
  filmsSkipped = 0
  get filmPlaying(): boolean { return this.filmOpen }
  private filmOver(skip = false): void {
    if (!this.filmOpen) return
    this.filmOpen = false
    if (skip) this.filmsSkipped++; else this.filmsDone++
    this.driver.remote?.films?.done(skip)
  }

  /** `onFinish` replaces the local result flow (network play: the server decides rewards and rating). */
  constructor(readonly meta: MatchMeta, resume: MatchSnapshot | null, driver?: MatchDriver, private opts: { onFinish?: () => void } = {}) {
    const setup: Setup = { seed: meta.seed, env: meta.env, decks: { A: meta.deckA, B: meta.deckB }, cards: db, ...(meta.handicap ? { handicap: meta.handicap } : {}), ...(Object.keys(debug.tune).length ? { tuning: debug.tune } : {}) }
    this.driver = driver ?? (resume ? resumeLocalDriver(resume, meta.level) : localDriver(setup, meta.level, (meta.seed ^ 0x9e3779b9) >>> 0))
    setFieldLength(tn(this.driver.state, 'field.length'))
    this.driver.speed = debug.speed
    this.driver.autopilot = debug.autoplay && !meta.tutorial
    this.driver.onTick = this.onTick
    useMatch.setState({ ...initialUi(), state: this.driver.state, remote: !!this.driver.remote, opp: this.driver.remote ? { connected: true, until: 0 } : null })
    this.hookRemote()
    current = this
    music('match')
    if (!resume) this.saveSnapshot()
  }

  // ---- network play: the server's timing rings, opponent status and the end of the match ----
  private hookRemote(): void {
    const r = this.driver.remote
    if (!r) return
    r.onPrompt = (p) => {
      window.clearTimeout(this.aimTimer)
      cue(p.kind === 'brace' ? 'brace.prompt' : 'strike.windup')
      // the server names the second Sortie of a Joint Strike on both rings; an older server names only the lead, and
      // then a ring that follows this screen's own Joint Strike request still says so
      const j = this.jointAsked
      const joint = p.partner !== undefined ? { joint: true, partner: p.partner }
        : p.kind === 'strike' && j && j.a === p.slot && performance.now() - j.at < 4000 ? { joint: true, partner: j.b } : {}
      if (p.kind === 'strike') this.jointAsked = null
      useMatch.setState({ aim: { kind: p.kind, slot: p.slot, name: p.name, startedAt: performance.now(), duration: p.durationMs, result: null, ...joint }, targeting: null })
      if (p.kind === 'brace') this.markCoach('brace')
      // a ring nobody pressed: the server calls it a miss; clear it here a moment after its run
      this.aimTimer = window.setTimeout(() => { const a = useMatch.getState().aim; if (a && !a.result) useMatch.setState({ aim: { ...a, result: 'miss' } }); this.clearAimSoon() }, p.durationMs + 400)
    }
    r.onPromptResult = (res) => {
      const a = useMatch.getState().aim
      if (!a || a.kind !== res.kind) return
      window.clearTimeout(this.aimTimer)
      if (res.kind === 'brace') cue(`brace.${res.timing}`)
      useMatch.setState({ aim: { ...a, result: res.timing } })
      this.clearAimSoon()
    }
    r.onReject = (reason) => this.say(whyNot(reason))
    if (r.films) {
      // D31: the server holds the clock from here until both screens are done; a Strike with no film here is done at once
      r.films.onFilm = () => { this.filmOpen = true; this.filmCount++; window.setTimeout(() => { if (!this.cineHold) this.filmOver() }, 250) }
      // the other player skipped, or the cap passed: the clock runs again, so this screen's film ends too
      r.films.onFilmEnd = () => { this.filmOpen = false; if (this.cineHold && !this.handle?.rt.skipSignature()) window.setTimeout(() => { if (this.cineHold) this.handle?.rt.skipSignature() }, 500) }
    }
    r.onOpponent = (connected, graceMs) => useMatch.setState({ opp: { connected, until: performance.now() + graceMs } })
    r.onEnd = (end) => {
      this.remoteEnd = end
      useMatch.setState({ verdict: end.outcome })
      if (this.wantFinish) { this.finish(false); return }
      if (this.finished) return
      // ended without the engine's own end (concede, forfeit, abandoned): show the banner, then the result
      this.finished = true
      loop('move.thruster', false)
      if (!this.driver.state.ended) cue(end.outcome === 'win' ? 'match.win' : end.outcome === 'draw' ? 'match.draw' : 'match.loss')
      useMatch.setState({ over: true, targeting: null, aim: null, paused: false })
      this.endTimer = window.setTimeout(() => this.finish(false), this.driver.state.ended ? 2200 : 1200)
    }
  }
  private clearAimSoon(ms = 900): void { this.aimTimer = window.setTimeout(() => { const a = useMatch.getState().aim; if (a?.result) useMatch.setState({ aim: null }) }, ms) }

  // ---- lifecycle ------------------------------------------------------------------
  attach(h: BattlefieldHandle): void {
    this.handle = h
    h.rt.reset()
    h.rt.setEnv(this.meta.env)
    h.rt.setCamera('commander')
    // signature attacks hold the clock while they play: only a local match can wait for them
    h.rt.signatures = (this.driver.canHold && !this.driver.remote) || !!this.driver.remote?.films // online: the server holds the clock (D31)
    h.rt.sigSkip = true
    h.rt.closeUpGate = (kind) => this.allowCloseUp(kind)
    h.rt.onFollowChange = () => useMatch.setState({ following: null })
    h.rt.pushFrame(this.adapter.frame(this.driver.state))
    useMatch.setState({ ready: true })
    this.last = performance.now()
    window.clearInterval(this.timer)
    this.timer = window.setInterval(this.loop, 25)
    document.addEventListener('visibilitychange', this.onVisibility)
    window.addEventListener('blur', this.onBlur)
  }
  dispose(): void {
    if (this.handle) this.handle.rt.onFollowChange = null
    window.clearInterval(this.timer); window.clearTimeout(this.aimTimer); window.clearTimeout(this.endTimer); window.clearTimeout(this.cineTimer)
    document.removeEventListener('visibilitychange', this.onVisibility)
    window.removeEventListener('blur', this.onBlur)
    this.driver.dispose()
    loop('move.thruster', false); duck(false)
    if (current === this) current = null
    this.handle = null
  }
  private onVisibility = (): void => { this.last = performance.now(); if (document.hidden && !this.driver.ended && !this.finished) this.saveSnapshot() }
  private onBlur = (): void => { if (useMatch.getState().targeting?.kind === 'launch') { /* keep the armed card */ } }
  private loop = (): void => {
    const now = performance.now()
    const dt = (now - this.last) / 1000
    this.last = now
    if (document.hidden) return // the match waits while the tab is hidden
    // the player always gets the whole ring: if the engine has run ahead of it (a stalled frame), the hold's last
    // tick waits until the ring has finished closing on screen
    const aim = useMatch.getState().aim, hold = this.driver.state.hold
    if (aim && !aim.result && !this.driver.remote && hold && hold.ticksLeft <= 1 && this.ringP(aim) < 1) return
    this.driver.run(dt)
  }
  /** the local clock stops for the pause menu and for a signature attack */
  private syncFrozen(): void { if (this.driver.canHold) this.driver.frozen = this.pausedByUser || this.cineHold || this.debugFrozen || this.deathClock }
  private debugFrozen = false
  /** debug and tests: stop the local clock until released (a signature's own hold does not release it) */
  debugFreeze(on: boolean): void { this.debugFrozen = on; this.syncFrozen() }
  /** the scene began (true) or finished (false) a signature attack */
  /** a signature attack's own sound beat (its hit sounds are the Strike's, timed to its hit) */
  onSigSound(name: string): void { if (!this.quiet && this.cineHold) cue(name as Cue) }
  /** a signature film, Strike cut-in or kill-cam has the screen: a tap there skips or does nothing, it never picks a machine */
  get cinematic(): boolean { return this.cineHold || !!this.handle?.rt.cinematic }
  onSignature(on: boolean): void {
    if (on) {
      // The scene plays a Strike when its own clock reaches it, which can be a frame or more after the tick that
      // carried the event. The tick only catches a film that began at once, so the hold is taken here as well.
      const sig = !this.cineHold && !this.quiet && !this.fast() ? this.handle?.rt.sigInfo() : null
      if (sig) this.holdForFilm(sig.duration - sig.t)
      return
    }
    window.clearTimeout(this.cineTimer)
    if (!this.cineHold) return
    this.cineHold = false
    this.closeUpAt = performance.now()
    this.last = performance.now()
    this.syncFrozen()
    this.filmOver()
    const p = this.pendingAim; this.pendingAim = null
    if (p && this.driver.state.hold) {
      useMatch.setState({ aim: { ...p, startedAt: performance.now() } })
      if (p.kind === 'brace') cue('brace.prompt')
    }
  }
  /** a signature film has the screen: the local clock waits for it (never stuck if the scene stops drawing) */
  private holdForFilm(seconds: number): void {
    this.cineHold = true; this.syncFrozen()
    this.armCineTimer(seconds + 2, -1)
  }
  /** The safety release. A slow renderer plays the film in more than its own seconds, so a film whose time still
   *  moves gets what is left of it again; only a scene that has stopped drawing gives the clock back early. */
  private armCineTimer(wait: number, lastT: number): void {
    window.clearTimeout(this.cineTimer)
    this.cineTimer = window.setTimeout(() => {
      const sig = this.handle?.rt.sigInfo()
      if (sig && sig.t > lastT + 0.05 && sig.t < sig.duration) { this.armCineTimer(Math.max(1, sig.duration - sig.t) + 2, sig.t); return }
      this.onSignature(false)
    }, wait * 1000)
  }
  private fast(): boolean { return this.driver.speed > 3 || this.quiet }

  // ---- one engine tick ------------------------------------------------------------
  private onTick = (state: State, events: GameEvent[], prev: State): void => {
    const h = this.handle
    const sceneEv = this.adapter.events(state, events)
    const fast = this.fast()
    // a Strike that opens during a debug fast-forward still gets its cut-in once the forward ends
    const opened = sceneEv.find((e) => e.type === 'strikeStart')
    this.heldStart = state.hold ? (opened && this.quiet ? opened : this.heldStart) : null
    if (!this.quiet && opened) this.heldStart = null
    if (h && !this.quiet) { h.rt.pushFrame(this.adapter.frame(state)); h.rt.play(fast ? sceneEv.filter((e) => MAJOR.has(e.type)) : sceneEv) }
    let aim = useMatch.getState().aim
    let toast = useMatch.getState().toast
    let flash = useMatch.getState().flash
    let inbound = this.inbound.filter((m) => m.landsAtTick > state.tick)
    // sound comes from the engine's events and state only (matchAudio.ts); nothing is cued from animations
    // a signature attack began this tick: the clock waits for it, and this tick's sounds land with its hit
    const sig = h && !this.quiet && !fast ? h.rt.sigInfo() : null
    const sigBegan = !!sig && sig.t === 0 && events.some((e) => e.type === 'strike')
    if (sigBegan && sig) {
      this.holdForFilm(sig.duration)
    }
    if (!this.fast()) {
      const list = soundsFor(prev, state, events, this.audioMemo)
      if (sigBegan && sig) {
        const now = list.filter((x) => 'duck' in x || 'music' in x), later = list.filter((x) => !('duck' in x || 'music' in x))
        playSounds(now)
        window.setTimeout(() => { if (current === this) playSounds(later) }, sig.hitAt * 1000)
      } else playSounds(list)
    } else soundsFor(prev, state, events, this.audioMemo)
    for (const e of events) {
      const ib = inboundOf(state, e)
      if (ib) inbound = [...inbound, { id: this.nextId++, ...ib }]
      const c = callout(state, e)
      if (c) { this.feed.push({ id: this.nextId++, ...c }); if (this.feed.length > 6) this.feed.shift() }
      const mine = e.side === 'A'
      switch (e.type) {
        case 'launch': if (mine) this.markCoach('launch'); break
        case 'structureHit': if ((e.target as { side?: unknown } | undefined)?.side === 'A') this.bastionHit = true; break
        case 'ability': if (mine) this.markCoach('ability'); break
        case 'rejected': if (mine && typeof e.reason === 'string') { toast = { id: this.nextId++, text: whyNot(e.reason) }; cue('ui.deny') } break
        case 'hold': {
          if (!this.driver.remote) {
            // both rings run for the engine's window (less one tick, so a press on the mark always arrives in time)
            const ticks = typeof e.window === 'number' ? e.window : typeof e.ticks === 'number' ? e.ticks : tn(state, 'strike.windup')
            const ring: Aim = { kind: mine ? 'strike' : 'brace', slot: typeof e.slot === 'number' ? e.slot : 0, name: String(e.name ?? 'Strike'), startedAt: performance.now(), duration: (Math.max(2, ticks - 1) / this.driver.hz) * 1000 / this.driver.speed, result: null, ...(e.joint === true ? { joint: true, ...(typeof e.partner === 'number' ? { partner: e.partner } : {}) } : {}) }
            // a Strike queued behind one that plays a signature: its ring waits for the signature (the clock is held too)
            if (this.cineHold) this.pendingAim = ring
            else { aim = ring; if (!mine) cue('brace.prompt') }
          }
          if (mine) this.markCoach('strike')
          break
        }
        case 'brace':
          if (mine) {
            this.markCoach('brace')
            // a brace that did not come from the ring (the debug autopilot): show what was sent
            if (aim?.kind === 'brace' && !aim.result) aim = { ...aim, result: e.timing === 'perfect' || e.timing === 'good' ? e.timing : 'miss' }
          }
          break
        case 'strike': {
          const t = e.timing === 'perfect' || e.timing === 'good' ? e.timing : 'miss'
          const amount = typeof e.amount === 'number' ? e.amount : 0
          const b = e.brace === 'perfect' || e.brace === 'good' ? ` · braced ${e.brace}` : ''
          flash = { id: this.nextId++, text: mine ? `${t === 'miss' ? 'Strike' : t === 'perfect' ? 'Perfect Strike' : 'Good Strike'}: ${amount}${b}` : `Enemy Strike: ${amount}${b}`, tone: mine ? 'good' : b ? 'warn' : 'bad' }
          if (this.driver.remote || !aim) aim = null
          else {
            // leave the ring's verdict up for a moment (a ring nobody pressed reads as a miss)
            if (!aim.result) { const v = aim.kind === 'strike' ? e.timing : e.brace; aim = { ...aim, result: v === 'perfect' || v === 'good' ? v : 'miss' } }
            window.clearTimeout(this.aimTimer); this.clearAimSoon(sigBegan ? 550 : 900)
          }
          break
        }
        case 'strikeTiming':
          // a timing that did not come from the ring (the debug autopilot): show what was sent
          if (mine && aim?.kind === 'strike' && !aim.result) aim = { ...aim, result: e.timing === 'perfect' || e.timing === 'good' ? e.timing : 'miss' }
          break
        case 'end': this.onEnd(state); break
      }
    }
    const fs = useMatch.getState().following
    if (fs !== null && state.sides[useMatch.getState().followSide].sorties[fs]?.status !== 'field') this.unfollow(true) // downed, recalled or sent to repair
    this.inbound = inbound
    this.stepCoachHints(state, events, aim !== null)
    // fast-forward: the store is refreshed every few ticks, but never at the cost of a ring opening or closing
    if (fast && state.tick % 5 !== 0 && !state.ended && aim === useMatch.getState().aim) return
    useMatch.setState({ state, inbound, feed: this.feed.slice(), held: state.hold !== null, aim, toast, flash, coach: this.pickCoach(state) })
    if (!fast && state.tick % 30 === 0 && !state.ended) this.saveSnapshot()
  }

  private onEnd(state: State): void {
    if (this.finished || !state.ended) return
    this.finished = true
    useMatch.setState({ over: true, targeting: null, aim: null })
    const rm = useApp.getState().save.settings.reducedMotion
    const wait = this.fast() ? 400 : state.ended.reason === 'carrier' && !rm ? 6500 : 2200
    // a match won by a signature attack shows the whole attack before the end sequence
    const sig = this.cineHold ? this.handle?.rt.sigInfo() : null
    this.endWait = wait
    this.endTimer = window.setTimeout(() => this.finish(false), wait + (sig ? sig.duration * 1000 : 0))
  }
  private finish(conceded: boolean): void {
    if (this.opts.onFinish) {
      // network play: wait for the server's verdict (it carries the reward and the rating)
      if (this.driver.remote && !this.remoteEnd) { this.wantFinish = true; return }
      this.opts.onFinish()
      return
    }
    const s = this.driver.state
    const ended = s.ended ?? { winner: 'B' as const, reason: 'gauge' as const, gauges: { A: query.gauge(s, 'A'), B: query.gauge(s, 'B') } }
    useApp.getState().finishMatch({ ended, meta: this.meta, stats: this.driver.stats, seconds: Math.round(s.clock / this.driver.hz), conceded, hz: this.driver.hz })
  }
  /** Tap-to-skip: once a signature's hit has been seen, a tap jumps to the hand-back (the clock starts again at once). */
  skipSignature(): boolean {
    const h = this.handle
    if (!h || !this.cineHold || !h.rt.skipSignature()) return false
    this.filmOver(true)
    // a match won by the signature: the end sequence starts now instead of after the whole film
    if (this.finished) { window.clearTimeout(this.endTimer); this.endTimer = window.setTimeout(() => this.finish(false), this.endWait) }
    return true
  }
  /** Skip the end sequence (click on the end banner). */
  skipEnd(): void { if (this.finished) { window.clearTimeout(this.endTimer); this.finish(false) } }
  concede(): void {
    if (this.driver.remote) { this.driver.remote.concede(); useMatch.setState({ paused: false }); return }
    this.finished = true; window.clearTimeout(this.endTimer); this.driver.frozen = true; loop('move.thruster', false); cue('match.loss'); this.finish(true) }

  saveSnapshot(): void {
    if (this.driver.ended || this.finished || this.meta.tutorial) return // the guided match is never resumed
    const snap = this.driver.snapshot()
    if (snap) useApp.getState().snapshot({ engine: ENGINE_VERSION, meta: this.meta, ...snap, savedAt: Date.now() })
  }

  // ---- coach ------------------------------------------------------------------------
  private markCoach(id: CoachId): void { if (!useApp.getState().save.coachSeen.includes(id)) useApp.getState().coachSeen(id) }
  private pickCoach(s: State): string | null {
    const app = useApp.getState()
    if (app.save.coachOff || debug.nocoach || this.driver.autopilot || s.ended || this.meta.tutorial) return null
    const seen = app.save.coachSeen
    const a = s.sides.A
    const fielded = a.sorties.filter((u) => u.status === 'field' && u.transit === 0)
    const cond: Record<CoachId, boolean> = {
      brace: !!s.hold && s.hold.side === 'B',
      strike: !s.hold && fielded.some((u) => query.strikePreview(s, 'A', u.slot, 'good').legal),
      ability: !s.hold && fielded.some((u) => u.def.ability?.mode === 'manual' && this.driver.check(u.def.ability.targeting === 'self' || u.def.ability.targeting === 'lock' ? { type: 'ability', slot: u.slot } : { type: 'ability', slot: u.slot, point: u.x, lane: u.lane }) === null),
      intercept: a.launched && this.inbound.some((m) => m.side === 'B') && a.sorties.some((u) => u.status === 'ready'),
      guard: this.bastionHit || a.sorties.some((u) => u.status === 'field' && u.def.doctrine === 'warden'),
      surge: s.surge,
      supply: a.launched,
      launch: !a.launched,
    }
    const now = performance.now()
    for (const id of COACH_ORDER) {
      if (seen.includes(id) || !cond[id]) continue
      const t0 = this.coachShown.get(id) ?? now
      this.coachShown.set(id, t0)
      // one prompt at a time; it leaves when the player does the thing (marked where the action happens),
      // presses "Got it", or after COACH_MS. A timed-out action prompt is only retired for this match.
      if (this.coachGone.has(id)) continue
      if (now - t0 > COACH_MS) { this.coachGone.add(id); if (COACH_INFO.has(id)) this.markCoach(id); continue }
      return id
    }
    return null
  }
  /** Live coach tips (hints.ts): matches against the AI only, with the setting on. A tip leaves after `HINT_RULES.show`
   *  seconds of match time or when it is dismissed. `?coach=0` silences them too, unless `?hints=1` asks for them. */
  get hintsOn(): boolean { return !this.driver.remote && !this.meta.tutorial && useApp.getState().save.settings.coachHints && (!debug.nocoach || debug.hints) }
  private stepCoachHints(state: State, events: GameEvent[], ringOpen: boolean): void {
    if (!this.hintsOn || state.ended) { if (useMatch.getState().hint) useMatch.setState({ hint: null }); return }
    const up = useMatch.getState().hint
    const next = stepHints(this.hintMem, state, events, !ringOpen && !this.cineHold && !this.deathHold)
    if (next) { this.hintLog.push(next.id); useMatch.setState({ hint: next }); return }
    if (up && state.tick / this.driver.hz - up.at >= HINT_RULES.show) useMatch.setState({ hint: null })
  }
  dismissHint(): void { useMatch.setState({ hint: null }) }
  dismissCoach(id: string): void { useApp.getState().coachSeen(id); useMatch.setState({ coach: this.pickCoach(this.driver.state) }) }

  // ---- player input -----------------------------------------------------------------
  private say(text: string): void { useMatch.setState({ toast: { id: this.nextId++, text } }); cue('ui.deny') }
  /** Sends a command if the engine accepts it now; otherwise shows the engine's reason in words. */
  command(c: Command): boolean {
    const why = this.driver.submit(c)
    if (why !== null) { this.say(whyNot(why)); return false }
    return true
  }
  cancel(): void { useMatch.setState({ targeting: null }) }
  // ---- camera follow (tap a deployed card) ----------------------------------------------------
  /** Follow this machine: a smooth move to centre it, then tracking. The same slot again returns to the previous view; another slot switches. */
  follow(slot: number, side: Side = 'A'): boolean {
    const u = this.driver.state.sides[side].sorties[slot]
    const h = this.handle
    if (!u || !h || u.status !== 'field') return false
    const ui = useMatch.getState()
    if (ui.following === slot && ui.followSide === side) { this.unfollow(true); return true }
    h.rt.followUnit(sortieId(side, slot))
    if (h.rt.following !== sortieId(side, slot)) return false
    // following one of your own also selects it, as its card does; an enemy leaves your selection alone
    useMatch.setState(side === 'A' ? { following: slot, followSide: side, selected: slot, targeting: null } : { following: slot, followSide: side, targeting: null })
    cue('ui.arm')
    return true
  }
  /** A View button: a fixed shot, or 'commander' for the player's own camera as they left it. */
  camera(p: CameraPreset): void { this.handle?.rt.setCamera(p) }
  /** Leave follow mode; `restore` returns to exactly the view the player had before. */
  unfollow(restore = true): boolean {
    if (useMatch.getState().following === null) return false
    this.handle?.rt.followUnit(null, restore)
    useMatch.setState({ following: null })
    return true
  }
  /** Number key or card click: arm a ready card for launch, or select a fielded unit. */
  arm(slot: number): void {
    const u = this.driver.state.sides.A.sorties[slot]
    if (!u || this.driver.ended) return
    const ui = useMatch.getState()
    if (u.status === 'ready') {
      if (ui.targeting?.kind === 'launch' && ui.targeting.slot === slot) { useMatch.setState({ targeting: null }); return }
      const why = this.launchBlock(slot)
      if (why) { this.say(whyNot(why)); return }
      this.unfollow(true)
      cue('ui.arm')
      const cur = ui.cursor
      const lane: Lane = launchRange(this.driver.state, 'A', cur.lane) ? cur.lane : cur.lane === 0 ? 1 : 0
      const r = launchRange(this.driver.state, 'A', lane)
      useMatch.setState({ targeting: { kind: 'launch', slot }, selected: null, cursor: { lane, x: r ? (r.lo + r.hi) / 2 : cur.x, lat: 0, live: false } })
    } else if (u.status === 'field') {
      useMatch.setState({ selected: ui.selected === slot ? null : slot, targeting: null })
    } else this.say(`${u.def.rigName} is under repair.`)
  }
  /** Why no launch of this slot is possible anywhere right now (null when at least one point is legal). */
  launchBlock(slot: number): string | null { return launchBlock(this.driver.state, 'A', slot, (c) => this.driver.check(c)) }
  /** Launch a slot at a point (field x) of a lane; a point outside the legal stretch lands on its nearest end. `lat` is -1..1 across the lane (picture only). */
  launch(slot: number, lane: Lane, x: number, lat = 0): boolean {
    const c = launchCommand(this.driver.state, 'A', slot, lane, x, lat)
    if (!c) { this.say(whyNot('no launch point')); return false }
    const ok = this.command(c)
    if (ok) { cue('ui.confirm'); useMatch.setState({ targeting: null }) }
    return ok
  }
  ability(slot: number): void {
    const u = this.driver.state.sides.A.sorties[slot]
    const ab = u?.def.ability
    if (!u || !ab) { this.say(whyNot('no ability')); return }
    if (ab.mode === 'manual' && (ab.targeting === 'point' || ab.targeting === 'anywhere')) {
      const probe = this.driver.check({ type: 'ability', slot, point: u.x, lane: u.lane })
      if (probe !== null && probe !== 'point out of range') { this.say(whyNot(probe)); return }
      useMatch.setState({ targeting: { kind: 'ability', slot, mode: ab.targeting }, cursor: { lane: u.lane, x: Math.round(u.x), lat: 0, live: false } })
      return
    }
    this.command({ type: 'ability', slot })
  }
  tactic(slot: 'main' | 'sub'): void {
    const t = this.driver.state.sides.A.tactics.find((x) => x.slot === slot)
    if (!t) return
    if (t.used) { this.say(whyNot('tactic used')); return }
    if (this.driver.state.hold) { this.say(whyNot('match held')); return }
    if (t.target === 'none') { if (this.command({ type: 'tactic', slot })) cue('ui.confirm'); return }
    useMatch.setState({ targeting: { kind: 'tactic', slot, mode: t.target }, selected: null })
  }
  relocate(slot: number): void { this.command({ type: 'relocate', slot }) }
  /** A click, tap or drop on the field while something is being aimed. */
  pick(lane: Lane, x: number, lat = 0): void {
    const t = useMatch.getState().targeting
    if (!t) return
    const point = Math.max(0, Math.min(tn(this.driver.state, 'field.length'), Math.round(x)))
    if (t.kind === 'launch') { this.launch(t.slot, lane, x, lat); return }
    const c: Command = t.kind === 'ability'
      ? (t.mode === 'point' ? { type: 'ability', slot: t.slot, point } : { type: 'ability', slot: t.slot, point, lane })
      : (t.mode === 'lane' ? { type: 'tactic', slot: t.slot, lane } : { type: 'tactic', slot: t.slot, lane, point })
    if (this.command(c)) { cue('ui.confirm'); useMatch.setState({ targeting: null }) }
  }
  // ---- Strike and brace timing --------------------------------------------------------
  /** Strike button: the client holds the field for the wind-up ring; the press sets the timing the engine receives. */
  beginStrike(slot: number): void {
    const open = useMatch.getState().aim
    if ((open && !open.result) || this.driver.ended) return // (a ring that only shows its verdict is no bar)
    if (this.driver.remote) {
      // the server opens the ring and judges the press
      const no = this.driver.remote.strike(slot)
      if (no !== null) this.say(whyNot(no)); else this.markCoach('strike')
      return
    }
    // STRIKE-10, two-phase: declare now; the ring opens on the engine's `hold` event and the press sends the timing
    const why = this.driver.check({ type: 'strike', slot })
    if (why !== null) { this.say(whyNot(why)); return }
    if (this.command({ type: 'strike', slot })) cue('strike.windup')
  }
  /** network play: the pair asked for, so the server's ring (which names only the lead) reads as a Joint Strike */
  private jointAsked: { a: number; b: number; at: number } | null = null
  /** JOINT-1: two linked machines Strike as one. `a` leads (its shape and lock); one ring, as for a Strike. */
  beginJoint(a: number, b: number): void {
    const open = useMatch.getState().aim
    if ((open && !open.result) || this.driver.ended) return
    if (this.driver.remote) {
      const no = this.driver.remote.strike(a, b)
      if (no !== null) this.say(whyNot(no)); else { this.jointAsked = { a, b, at: performance.now() }; this.markCoach('strike') }
      return
    }
    const why = this.driver.check({ type: 'jointStrike', a, b })
    if (why !== null) { this.say(whyNot(why)); return }
    if (this.command({ type: 'jointStrike', a, b })) cue('strike.windup')
  }
  /** J key: the ring if one is open, else the first Joint Strike the engine lists. */
  jointKey(): void {
    if (this.press()) return
    const s = this.driver.state
    const p = query.jointStrikes(s, 'A')[0]
    if (!p) { this.say('No Joint Strike ready: two linked machines must stand close in one lane, with the segments to pay.'); return }
    this.beginJoint(p.a, p.b)
  }
  /** OVERDRIVE-1: the once-a-match team rush. */
  overdrive(): void {
    if (this.driver.ended) return
    const why = this.driver.check({ type: 'overdrive' })
    if (why !== null) { this.say(whyNot(why)); return }
    this.command({ type: 'overdrive' })
  }
  // ---- the ring's own clock ------------------------------------------------------------------
  private ringKey = -1; private ringAcc = 0; private ringLast = 0
  /** How far the open ring has closed (0 = just opened, RING.sweet = on the mark). It runs on the wall clock but
   *  stands still while the match is held (pause, a hidden tab, a stalled frame), so it never runs out unseen. */
  ringP(aim: Aim): number {
    const now = performance.now()
    if (this.driver.remote) return Math.min(1.15, (now - aim.startedAt) / aim.duration) // the server keeps this ring's time
    if (this.ringKey !== aim.startedAt) { this.ringKey = aim.startedAt; this.ringAcc = Math.min(100, Math.max(0, now - aim.startedAt)); this.ringLast = now }
    else {
      const held = !this.driver.remote && (this.driver.frozen || this.pausedByUser)
      if (!aim.result && !held) this.ringAcc += Math.min(100, now - this.ringLast)
      this.ringLast = now
    }
    return Math.min(1.15, this.ringAcc / aim.duration)
  }

  /** Space, S again, or a click on the ring. */
  press(): boolean {
    const aim = useMatch.getState().aim
    if (!aim || aim.result) return false
    if (this.driver.remote) {
      if (!aim.pressed && this.driver.remote.press(aim.kind)) useMatch.setState({ aim: { ...aim, pressed: true } })
      return true
    }
    const timing = judge(this.ringP(aim))
    const ok = this.driver.submit(aim.kind === 'strike' ? { type: 'strikeTiming', timing } : { type: 'brace', timing }) === null
    if (ok) { if (aim.kind === 'brace') cue(`brace.${timing}`); useMatch.setState({ aim: { ...aim, result: timing } }) }
    return true
  }
  /** A declared Strike cannot be taken back (STRIKE-10): kept for callers, does nothing. */
  cancelAim(): void {}
  /** S key: Strike with the selected unit, else the first unit whose Strike is legal. */
  strikeKey(): void {
    if (this.press()) return
    const s = this.driver.state
    const sel = useMatch.getState().selected
    const order = [...(sel !== null ? [sel] : []), ...s.sides.A.sorties.map((u) => u.slot)]
    const slot = order.find((i) => this.driver.check({ type: 'strike', slot: i }) === null)
    if (slot === undefined) { this.say(whyNot(this.driver.check({ type: 'strike', slot: sel ?? 0 }) ?? 'no target')); return }
    this.beginStrike(slot)
  }

  // ---- pause and debug ------------------------------------------------------------------
  setPaused(on: boolean): void {
    if (this.finished) return
    // a network match has no pause: this only opens the menu
    if (!this.driver.canHold) { useMatch.setState({ paused: on, targeting: null }); return }
    // a timing ring runs on the wall clock: no pause while one is open
    if (on && useMatch.getState().aim && !useMatch.getState().aim?.result) return
    this.pausedByUser = on
    this.syncFrozen()
    this.handle?.setPaused(on)
    this.last = performance.now()
    useMatch.setState({ paused: on, targeting: null })
    if (on) this.saveSnapshot()
  }
  /** a Strike cut-in gave the camera back: the next automatic close-up waits its gap from here */
  shotOver(): void { this.closeUpAt = performance.now() }
  /** The scene asks before each automatic close-up (a kill-cam, a Bastion's fall): see `closeUpAllowed` for the rule. */
  allowCloseUp(kind: 'kill' | 'bastion'): boolean {
    const ui = useMatch.getState()
    const ok = closeUpAllowed({
      kind, enabled: useApp.getState().save.settings.closeUps, remote: !!this.driver.remote, finished: this.finished,
      busy: !!ui.aim || !!ui.anchors || !!this.pendingAim || !!this.driver.state.hold || this.cineHold || this.filmOpen || this.deathHold,
      aiming: !!ui.targeting, sinceLastMs: performance.now() - this.closeUpAt,
    })
    if (ok) { this.closeUps.shown++; this.closeUpAt = performance.now() } else this.closeUps.passed++
    return ok
  }
  /** The scene's kill-cam holds the field: the match clock stops until the dying machine is gone. A network
   *  match cannot stop the server's clock, so there the scene only hides the field. */
  setDeathHold(on: boolean): void {
    if (on === this.deathHold) return
    this.deathHold = on
    if (!on) this.closeUpAt = performance.now()
    useMatch.setState({ killCam: on })
    if (this.finished) return
    // a debug fast-forward (?speed above 1) runs through kills: the hold is for play at the real pace
    this.deathClock = on && this.driver.speed <= 1
    this.last = performance.now()
    this.syncFrozen()
  }
  /** Debug: run match time at once without playing the scene effects, then show the result. */
  advance(seconds: number): number {
    this.quiet = true
    const n = this.driver.advanceSeconds(seconds)
    this.quiet = false
    const s = this.driver.state
    this.handle?.rt.pushFrame(this.adapter.frame(s))
    useMatch.setState({ state: s, feed: this.feed.slice(), held: s.hold !== null, coach: this.pickCoach(s) })
    if (s.hold && this.heldStart) { this.handle?.rt.play([this.heldStart]); this.heldStart = null }
    return n
  }
}
