// The guided first match's driver: a local match (MatchSim) whose opponent is the lesson's script, whose clock
// waits while the script waits for the Commander, and which turns down commands the current step does not ask for.
import { createMatch, seedRng } from '../../engine'
import type { Command, GameEvent } from '../../engine'
import { MatchSim } from '../sim'
import { TutorialScript, tutorialSetup, type TutorView } from './script'

export class TutorialSim extends MatchSim {
  readonly script: TutorialScript
  /** called whenever the lesson's view may have changed (a tick, or an accepted command) */
  onLesson: ((v: TutorView) => void) | null = null

  constructor() {
    const setup = tutorialSetup()
    if (!setup) throw new Error('no starter decks fit the guided match')
    super(createMatch(setup), 'easy', seedRng(setup.seed))
    this.script = new TutorialScript(this.state)
    this.opponent = (prev) => this.script.opponent(prev)
    this.gate = () => this.script.waiting
  }
  get lesson(): TutorView { return this.script.view(this.state) }

  override check(c: Command): string | null { return this.script.allow(this.state, c) ?? super.check(c) }
  override submit(c: Command): string | null {
    const no = this.script.allow(this.state, c)
    if (no !== null) return no
    const why = super.submit(c)
    if (why === null) { this.script.accepted(this.state, c); this.onLesson?.(this.lesson) }
    return why
  }
  override tick(): GameEvent[] {
    const ev = super.tick()
    this.script.tick(this.state, ev)
    this.onLesson?.(this.lesson)
    return ev
  }
}
