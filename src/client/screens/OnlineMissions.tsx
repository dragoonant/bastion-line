// The online profile's mission board: the same board, with progress counted and rewards paid by the match server.
import { cleanMissions } from '../missions'
import { useOnline } from '../online/store'
import { Missions, type MissionBook } from './Missions'

export function OnlineMissions() {
  const { profile, missionPaid, claimMission, error, toLobby } = useOnline()
  if (!profile) return null
  const book: MissionBook = {
    online: true, state: cleanMissions((profile as { missions?: unknown }).missions), parts: profile.parts, paid: missionPaid,
    claim: (id) => { void claimMission(id) }, back: toLobby, backLabel: 'To the lobby', note: error, onTitle: null,
  }
  return <Missions book={book} />
}
