import type { Faction } from './types'

/** What an Operator says on the retreat card when their machine is downed. All lines are original. */
const COMMON = [
  'Dammit... retreating!',
  'Gotta reload... just you wait.',
  "Frame's gone! Pulling out!",
  "Ejecting! This isn't over!",
  'You got lucky. Next time.',
  'Systems critical... falling back!',
  "Not like this... not yet!",
  "I'll be back on the rail before you know it.",
  "Reactor's red! I'm out!",
  "I'll remember that machine of yours.",
]
const BY_FACTION: Record<Faction, string[]> = {
  concord: ['Frame lost... requesting recovery.', "Sorry, Captain. I'm pulling out.", 'Deck crew, I\'m coming in hot!'],
  dominion: ['The line holds without me. Falling back.', 'Withdrawing. Mark that pilot.', 'Hull breached. Returning to the carrier.'],
  league: ["That's coming out of your pay!", "Contract's void! I'm gone!", "Whoever fixes this, I'm not paying for it."],
}

let last = ''
export function retreatLine(faction: Faction, roll: number): string {
  const pool = [...BY_FACTION[faction], ...COMMON].filter((l) => l !== last)
  last = pool[Math.floor(roll * pool.length) % pool.length]!
  return last
}
