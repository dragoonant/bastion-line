// ARCH-7: sfc32 RNG whose 4x32-bit state lives in state.rng (and in the AI's own state).
function splitmix(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x9e3779b9) >>> 0
    let t = a ^ (a >>> 16)
    t = Math.imul(t, 0x21f0aaad)
    t ^= t >>> 15
    t = Math.imul(t, 0x735a2d97)
    t ^= t >>> 15
    return t >>> 0
  }
}

export function seedRng(seed: number): number[] {
  const sm = splitmix(Math.floor(seed))
  const st = [sm(), sm(), sm(), sm()]
  for (let i = 0; i < 15; i++) sfc32Next(st)
  return st
}

/** Advances `st` in place and returns a float in [0, 1). */
export function sfc32Next(st: number[]): number {
  let a = st[0]! | 0, b = st[1]! | 0, c = st[2]! | 0, d = st[3]! | 0
  const t = (((a + b) | 0) + d) | 0
  d = (d + 1) | 0
  a = b ^ (b >>> 9)
  b = (c + (c << 3)) | 0
  c = (c << 21) | (c >>> 11)
  c = (c + t) | 0
  st[0] = a >>> 0; st[1] = b >>> 0; st[2] = c >>> 0; st[3] = d >>> 0
  return (t >>> 0) / 4294967296
}

/** Pure helper for the AI: returns [value, nextState]. */
export function rngPure(st: number[]): [number, number[]] {
  const n = st.slice()
  return [sfc32Next(n), n]
}
