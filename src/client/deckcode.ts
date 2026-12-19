// Deck import codes (D10): BL<version>-<base64url payload>-<checksum>. Versioned, checksummed, and
// unknown card ids are refused with a message that names them.
import type { CardDb, Deck } from '../engine'

export const CODE_VERSION = 1
const PREFIX = 'BL'

function b64uEncode(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function b64uDecode(s: string): string | null {
  try {
    const pad = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)
    const bin = atob(pad)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch { return null }
}
/** FNV-1a, 32 bit, as 6 base-36 characters. */
export function checksum(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  return (h >>> 0).toString(36).padStart(7, '0').slice(-6)
}

const clean = (name: string): string => name.replace(/[\n\r|]/g, ' ').trim().slice(0, 32)

export function exportDeck(deck: Deck, name = ''): string {
  const body = [
    clean(name),
    deck.sorties.map((s) => `${s.rig}/${s.operator}`).join(','),
    deck.tactics.main ?? '',
    deck.tactics.sub ?? '',
  ].join('|')
  const payload = b64uEncode(body)
  return `${PREFIX}${CODE_VERSION}-${payload}-${checksum(`${CODE_VERSION}:${payload}`)}`
}

export interface ImportResult { deck: Deck | null; name: string; problem: string | null }

export function importDeck(db: CardDb, raw: string): ImportResult {
  const fail = (problem: string): ImportResult => ({ deck: null, name: '', problem })
  const code = raw.replace(/\s+/g, '')
  if (!code) return fail('Paste a deck code first.')
  const m = /^BL(\d+)-([A-Za-z0-9_-]+)-([a-z0-9]{6})$/.exec(code)
  if (!m) return fail('That is not a Bastion Line deck code. A code starts with "BL1-" and ends with six check characters.')
  const version = Number(m[1])
  if (version > CODE_VERSION) return fail(`This code was made by a newer build (code version ${version}). Update the game to import it.`)
  if (version < 1) return fail('Unknown deck code version.')
  if (checksum(`${version}:${m[2]}`) !== m[3]) return fail('The code is damaged: the check characters do not match. Copy the whole code again.')
  const body = b64uDecode(m[2]!)
  if (body === null) return fail('The code is damaged and cannot be read.')
  const parts = body.split('|')
  if (parts.length !== 4) return fail('The code is damaged: it does not describe a deck.')
  const [name, sortieText, main, sub] = parts as [string, string, string, string]
  const sorties: Deck['sorties'] = []
  const unknown: string[] = []
  for (const pair of sortieText ? sortieText.split(',') : []) {
    const [rig, operator] = pair.split('/')
    if (!rig || !operator) return fail('The code is damaged: a Sortie is missing its Rig or its Operator.')
    if (!db.rigs[rig]) unknown.push(rig)
    if (!db.operators[operator]) unknown.push(operator)
    sorties.push({ rig, operator })
  }
  for (const t of [main, sub]) if (t && !db.tactics[t]) unknown.push(t)
  if (unknown.length) return fail(`This code uses cards this build does not know: ${[...new Set(unknown)].join(', ')}.`)
  const deck: Deck = { sorties, tactics: { ...(main ? { main } : {}), ...(sub ? { sub } : {}) } }
  return { deck, name: clean(name), problem: null }
}
