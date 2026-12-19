// Structural JSON deltas for match views. `diff(a, b)` returns a patch that `patch(a, p)` turns into a value
// deep-equal to `b`, or NONE when nothing changed. Unchanged subtrees are shared by reference on both ends, and the
// diff short-cuts on reference equality, so the engine's static parts (tuning, card text, baked Sortie data) cost nothing.
//
// Patch grammar (all plain JSON):
//   { r: value }                      replace with value
//   { o: { key: patch }, x?: [keys] } object: patch these keys, delete those
//   { a: { index: patch }, n: len }   array of new length `n`: patch these indices (indices >= old length carry { r })

export type Patch = { r: unknown } | { o: Record<string, Patch>; x?: string[] } | { a: Record<string, Patch>; n: number }
export const NONE = null

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export function diff(a: unknown, b: unknown): Patch | null {
  if (a === b) return NONE
  if (Array.isArray(a) && Array.isArray(b)) {
    const out: Record<string, Patch> = {}
    let any = a.length !== b.length
    for (let i = 0; i < b.length; i++) {
      if (i >= a.length) { out[i] = { r: b[i] }; continue }
      const d = diff(a[i], b[i])
      if (d) { out[i] = d; any = true }
    }
    return any ? { a: out, n: b.length } : NONE
  }
  if (isObj(a) && isObj(b)) {
    const out: Record<string, Patch> = {}
    const gone: string[] = []
    let any = false
    for (const k of Object.keys(b)) {
      if (!(k in a)) { out[k] = { r: b[k] }; any = true; continue }
      const d = diff(a[k], b[k])
      if (d) { out[k] = d; any = true }
    }
    for (const k of Object.keys(a)) if (!(k in b)) { gone.push(k); any = true }
    return any ? (gone.length ? { o: out, x: gone } : { o: out }) : NONE
  }
  return { r: b }
}

/** Applies a patch without mutating `a`. A null patch returns `a` itself. Throws on a patch that does not fit. */
export function patch(a: unknown, p: Patch | null): unknown {
  if (p === null || p === undefined) return a
  if ('r' in p) return p.r
  if ('a' in p) {
    if (!Array.isArray(a)) throw new Error('delta: array patch on a non-array')
    const out = a.slice(0, p.n) as unknown[]
    for (const k of Object.keys(p.a)) { const i = Number(k); out[i] = patch(i < a.length ? a[i] : undefined, p.a[k]!) }
    if (out.length !== p.n) throw new Error('delta: array patch left a hole')
    return out
  }
  if (!isObj(a)) throw new Error('delta: object patch on a non-object')
  const out: Record<string, unknown> = { ...a }
  for (const k of Object.keys(p.o)) out[k] = patch(a[k], p.o[k]!)
  if (p.x) for (const k of p.x) delete out[k]
  return out
}
