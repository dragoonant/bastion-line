// Accounts for a local playtest: a Commander name and a passphrase (scrypt, per-account salt), or a guest.
// Session tokens are random, stored only as SHA-256 hashes, and expire. Passphrases and tokens are never logged.
// This is local-playtest grade: it runs over plain HTTP/WS on a home network (see docs/status/M4-server.md).
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { LIMITS } from '../src/net/protocol'
import type { LeaderRow } from '../src/net/protocol'
import type { Config } from './config'
import { freshProfile, type ProfileData } from './profile'
import { rankInfo } from './rating'
import type { JsonStore } from './store'

export interface Account {
  id: string
  name: string
  /** lower-cased name: the unique key */
  key: string
  guest: boolean
  pass: { salt: string; hash: string; n: number } | null
  sessions: { hash: string; exp: number }[]
  createdAt: number
  lastSeen: number
  p: ProfileData
}
interface File { v: 1; accounts: Account[] }
export type AuthResult = { ok: true; account: Account; token: string; expires: number } | { ok: false; code: 'auth' | 'locked' | 'name' | 'pass'; msg: string }

const FILE = 'accounts.json'
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} _.'-]*$/u
const sha = (s: string): string => createHash('sha256').update(s).digest('hex')
const derive = (pass: string, salt: string, n: number): Promise<Buffer> => new Promise((res, rej) => scrypt(pass.normalize('NFKC'), Buffer.from(salt, 'hex'), 64, { N: n, r: 8, p: 1, maxmem: 256 * n * 8 + 1048576 }, (e, k) => (e ? rej(e) : res(k))))

export class Accounts {
  private byId = new Map<string, Account>()
  private byKey = new Map<string, Account>()
  private bySession = new Map<string, Account>()
  private fails = new Map<string, { n: number; until: number }>()
  /** a problem found while loading (an unreadable file), for the operator */
  problem: string | null = null

  constructor(private store: JsonStore, private cfg: Config, private now: () => number = Date.now) {
    const f = store.read<File>(FILE, { v: 1, accounts: [] }, (m) => { this.problem = m })
    for (const a of Array.isArray(f.accounts) ? f.accounts : []) {
      if (!a || typeof a.id !== 'string' || typeof a.key !== 'string' || !a.p) continue
      a.sessions = (a.sessions ?? []).filter((s) => s.exp > now())
      this.byId.set(a.id, a); this.byKey.set(a.key, a)
      for (const s of a.sessions) this.bySession.set(s.hash, a)
    }
  }

  get count(): number { return this.byId.size }
  get(id: string): Account | undefined { return this.byId.get(id) }
  save(): void { this.store.schedule(FILE, () => ({ v: 1, accounts: [...this.byId.values()] }) satisfies File) }

  // ---- throttling ----
  private blocked(key: string, max = this.cfg.loginMaxFails): boolean { const f = this.fails.get(key); return !!f && f.until > this.now() && f.n >= max }
  private fail(key: string): void {
    const f = this.fails.get(key)
    if (!f || f.until <= this.now()) this.fails.set(key, { n: 1, until: this.now() + this.cfg.loginWindowMs })
    else f.n++
    if (this.fails.size > 5000) for (const [k, v] of this.fails) if (v.until <= this.now()) this.fails.delete(k)
  }

  private static cleanName(raw: string): string | null {
    const name = raw.normalize('NFKC').replace(/\s+/g, ' ').trim()
    return name.length >= LIMITS.nameMin && name.length <= LIMITS.nameMax && NAME.test(name) ? name : null
  }
  private issue(a: Account): { token: string; expires: number } {
    const token = randomBytes(32).toString('hex')
    const expires = this.now() + this.cfg.sessionTtlMs
    a.sessions = a.sessions.filter((s) => s.exp > this.now()).slice(-7)
    for (const [h, acc] of this.bySession) if (acc === a && !a.sessions.some((s) => s.hash === h)) this.bySession.delete(h)
    const hash = sha(token)
    a.sessions.push({ hash, exp: expires })
    this.bySession.set(hash, a)
    a.lastSeen = this.now()
    this.save()
    return { token, expires }
  }
  private add(name: string, guest: boolean, pass: Account['pass']): Account {
    const a: Account = { id: randomBytes(9).toString('hex'), name, key: name.toLowerCase(), guest, pass, sessions: [], createdAt: this.now(), lastSeen: this.now(), p: freshProfile(this.cfg) }
    this.byId.set(a.id, a); this.byKey.set(a.key, a)
    return a
  }

  async register(rawName: string, pass: string, ip: string): Promise<AuthResult> {
    if (this.blocked(`reg:${ip}`, this.cfg.signupMax)) return { ok: false, code: 'locked', msg: 'Too many new accounts from this address. Try again later.' }
    const name = Accounts.cleanName(rawName)
    if (!name) return { ok: false, code: 'name', msg: `A Commander name is ${LIMITS.nameMin} to ${LIMITS.nameMax} letters, digits or spaces.` }
    if (pass.length < LIMITS.passMin || pass.length > LIMITS.passMax) return { ok: false, code: 'pass', msg: `A passphrase is ${LIMITS.passMin} to ${LIMITS.passMax} characters.` }
    if (this.byKey.has(name.toLowerCase())) return { ok: false, code: 'name', msg: 'That Commander name is taken.' }
    const salt = randomBytes(16).toString('hex')
    const hash = (await derive(pass, salt, this.cfg.scryptN)).toString('hex')
    if (this.byKey.has(name.toLowerCase())) return { ok: false, code: 'name', msg: 'That Commander name is taken.' }
    this.fail(`reg:${ip}`)
    const a = this.add(name, false, { salt, hash, n: this.cfg.scryptN })
    return { ok: true, account: a, ...this.issue(a) }
  }

  /** A guest takes a Commander name and a passphrase and keeps everything it has (cards, decks, history). Its ranked
   * record starts fresh: a guest's was never rated. */
  async upgrade(a: Account, rawName: string, pass: string): Promise<{ ok: true } | { ok: false; code: 'name' | 'pass' | 'auth'; msg: string }> {
    if (!a.guest) return { ok: false, code: 'auth', msg: 'This Commander already has a passphrase.' }
    const name = Accounts.cleanName(rawName)
    if (!name) return { ok: false, code: 'name', msg: `A Commander name is ${LIMITS.nameMin} to ${LIMITS.nameMax} letters, digits or spaces.` }
    if (pass.length < LIMITS.passMin || pass.length > LIMITS.passMax) return { ok: false, code: 'pass', msg: `A passphrase is ${LIMITS.passMin} to ${LIMITS.passMax} characters.` }
    const key = name.toLowerCase()
    const taken = (): boolean => { const o = this.byKey.get(key); return !!o && o !== a }
    if (taken()) return { ok: false, code: 'name', msg: 'That Commander name is taken.' }
    const salt = randomBytes(16).toString('hex')
    const hash = (await derive(pass, salt, this.cfg.scryptN)).toString('hex')
    if (taken() || !a.guest) return { ok: false, code: 'name', msg: 'That Commander name is taken.' }
    this.byKey.delete(a.key)
    a.name = name; a.key = key; a.guest = false; a.pass = { salt, hash, n: this.cfg.scryptN }
    this.byKey.set(key, a)
    this.save()
    return { ok: true }
  }

  async login(rawName: string, pass: string, ip: string): Promise<AuthResult> {
    const key = rawName.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 64)
    if (this.blocked(`ip:${ip}`) || this.blocked(`name:${key}`)) return { ok: false, code: 'locked', msg: 'Too many failed sign-ins. Wait a few minutes and try again.' }
    const a = this.byKey.get(key)
    // the same work whether or not the name exists, so timing does not reveal it
    const ref = a?.pass ?? { salt: '00'.repeat(16), hash: '00'.repeat(64), n: this.cfg.scryptN }
    const got = await derive(pass.slice(0, LIMITS.passMax), ref.salt, ref.n)
    const ok = !!a?.pass && timingSafeEqual(got, Buffer.from(ref.hash, 'hex'))
    if (!ok || !a) { this.fail(`ip:${ip}`); this.fail(`name:${key}`); return { ok: false, code: 'auth', msg: 'Wrong Commander name or passphrase.' } }
    this.fails.delete(`name:${key}`)
    return { ok: true, account: a, ...this.issue(a) }
  }

  guest(rawName: string | undefined, ip: string): AuthResult {
    if (this.blocked(`guest:${ip}`, this.cfg.signupMax)) return { ok: false, code: 'locked', msg: 'Too many guests from this address. Try again later.' }
    const base = (rawName !== undefined ? Accounts.cleanName(rawName) : null)?.slice(0, LIMITS.nameMax - 5) ?? 'Guest'
    let name = ''
    for (let i = 0; i < 20 && (!name || this.byKey.has(name.toLowerCase())); i++) name = `${base}-${randomBytes(2).toString('hex').toUpperCase()}`
    if (this.byKey.has(name.toLowerCase())) return { ok: false, code: 'name', msg: 'Could not make a guest name. Try again.' }
    this.fail(`guest:${ip}`)
    const a = this.add(name, true, null)
    return { ok: true, account: a, ...this.issue(a) }
  }

  /** The account a session token belongs to, when it has not expired. */
  resume(token: string): Account | null {
    const h = sha(token)
    const a = this.bySession.get(h)
    if (!a) return null
    const s = a.sessions.find((x) => x.hash === h)
    if (!s || s.exp <= this.now()) { this.bySession.delete(h); return null }
    a.lastSeen = this.now()
    return a
  }
  /** Ends every session of the account (sign out everywhere). */
  logout(a: Account): void {
    for (const s of a.sessions) this.bySession.delete(s.hash)
    a.sessions = []
    this.save()
  }

  leaderboard(limit = 50): LeaderRow[] {
    return [...this.byId.values()].filter((a) => a.p.ranked.games > 0)
      .sort((x, y) => y.p.ranked.rating - x.p.ranked.rating || y.p.ranked.wins - x.p.ranked.wins || x.createdAt - y.createdAt)
      .slice(0, limit)
      .map((a, i) => { const r = rankInfo(this.cfg, a.p.ranked); return { rank: i + 1, name: a.name, rating: r.rating, tier: r.tier, step: r.step, games: r.games, wins: r.wins } })
  }
}
