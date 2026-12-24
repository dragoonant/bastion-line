// JSON files under the data directory, written atomically (temp file, then rename) so a crash never leaves half a file.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'

export class JsonStore {
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private pending = new Map<string, () => unknown>()
  private n = 0
  constructor(readonly dir: string) { mkdirSync(dir, { recursive: true }) }

  path(name: string): string { return join(this.dir, name) }
  exists(name: string): boolean { return existsSync(this.path(name)) }
  remove(name: string): void { try { rmSync(this.path(name), { force: true }) } catch { /* already gone */ } }
  list(sub: string): string[] { const d = this.path(sub); return existsSync(d) ? readdirSync(d) : [] }

  /** Reads a JSON file. A missing file gives the fallback; an unreadable one is set aside as `<name>.corrupt` and reported. */
  read<T>(name: string, fallback: T, onProblem?: (msg: string) => void): T {
    const p = this.path(name)
    if (!existsSync(p)) return fallback
    try { return JSON.parse(readFileSync(p, 'utf8')) as T } catch (e) {
      try { renameSync(p, `${p}.corrupt`) } catch { /* keep going on the fallback */ }
      onProblem?.(`${name} could not be read (${e instanceof Error ? e.message : 'unreadable'}); it was set aside as ${name}.corrupt`)
      return fallback
    }
  }

  write(name: string, value: unknown): void {
    const p = this.path(name)
    mkdirSync(dirname(p), { recursive: true })
    const tmp = `${p}.${process.pid}.${this.n++}.tmp`
    writeFileSync(tmp, JSON.stringify(value))
    for (let i = 0; ; i++) {
      try { renameSync(tmp, p); return } catch (e) {
        // Windows can refuse a rename for a moment while another program reads the target
        if (i >= 5) { try { unlinkSync(tmp) } catch { /* nothing more to do */ } throw e }
      }
    }
  }

  /** Writes soon (coalescing bursts); `flush` writes whatever is waiting at once. */
  schedule(name: string, get: () => unknown, ms = 150): void {
    this.pending.set(name, get)
    if (this.timers.has(name)) return
    const t = setTimeout(() => { this.timers.delete(name); const g = this.pending.get(name); this.pending.delete(name); if (g) this.write(name, g()) }, ms)
    t.unref?.()
    this.timers.set(name, t)
  }
  flush(): void {
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
    for (const [name, g] of this.pending) this.write(name, g())
    this.pending.clear()
  }
}
