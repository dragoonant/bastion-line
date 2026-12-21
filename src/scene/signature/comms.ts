// The pilot's comms lines in a signature, played as a queue: a line is never replaced while it is still on screen.
// Pure timing (no three.js), so the schedule can be checked in tests for every signature and outcome.

/** one pilot line as the sequence asks for it: `at` is the earliest it may start */
export interface CommCue {
  at: number
  text: string
  side?: 'l' | 'r'
  pos?: 'top' | 'bottom'
  /** a shouted line lands whole and is an anchor: it starts exactly at `at`, and earlier lines are planned to end first */
  shout?: boolean
}

/** a line as it will play */
export interface CommSlot extends Required<Omit<CommCue, 'at'>> {
  /** the box slides in */
  start: number
  /** the last letter is typed (a shout: the moment it lands) */
  shown: number
  /** the fade-out begins */
  out: number
  /** the box is gone */
  end: number
  /** the line had to leave early for a shout (the schedule test fails on this) */
  cut: boolean
}

/** pacing (seconds, letters a second) */
export const COMM = {
  /** typing speed */
  cps: 30,
  /** typing starts this long after the box starts sliding in */
  lead: 0.08,
  /** the shortest time a line stays fully shown; longer lines get `len / readCps` */
  read: 1.0,
  readCps: 22,
  fade: 0.2,
  /** a line cut short by a shout slides out this fast */
  rush: 0.12,
  /** empty screen between one box leaving and the next arriving */
  gap: 0.15,
  /** box entrance */
  enter: 0.2,
  shoutEnter: 0.12,
}

export const readTime = (text: string): number => Math.max(COMM.read, text.length / COMM.readCps)

/** when each line plays: in order, each waiting for the one before to leave; shouts hold their time */
export function planComms(cues: readonly CommCue[]): CommSlot[] {
  const out: CommSlot[] = []
  let free = -Infinity
  cues.forEach((q, i) => {
    const shout = !!q.shout
    const start = shout ? q.at : Math.max(q.at, free)
    const shown = shout ? start : start + COMM.lead + q.text.length / COMM.cps
    let o = shown + readTime(q.text), end = o + COMM.fade, cut = false
    // the next shout is fixed: a line that would still be up then leaves early
    const anchor = cues.slice(i + 1).find(n => n.shout)
    if (anchor && end + COMM.gap > anchor.at + 1e-9) {
      cut = true
      end = Math.max(start + COMM.rush, anchor.at - COMM.gap)
      o = end - COMM.rush
    }
    out.push({ text: q.text, side: q.side ?? 'l', pos: q.pos ?? 'bottom', shout, start, shown, out: o, end, cut })
    free = end + COMM.gap
  })
  return out
}
