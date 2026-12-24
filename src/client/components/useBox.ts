// The size of an element, kept current: screens that size card faces to the room they have measure it with this
// instead of guessing from the window (tests/e2e/layout.spec.ts holds every screen to fitting its window).
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

export interface Box { w: number; h: number }

export function useBox<T extends HTMLElement>(): [RefObject<T | null>, Box] {
  const ref = useRef<T | null>(null)
  const [box, setBox] = useState<Box>({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = (): void => setBox((b) => (b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }))
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, box]
}

/** natural size of a card face (src/client/components/CardFace.tsx draws at this size and scales the whole face) */
const CARD_W = 240, CARD_H = 336

/**
 * The scale at which `blocks` blocks of `per` cards side by side fit a `w` x `h` area, and how many blocks go in a
 * row (`perRow` fixes that number). Each block has `pad` px of its own around the cards; blocks are `gap` px apart.
 */
export function fitBlocks(w: number, h: number, blocks: number, per: number, o: { min?: number; max?: number; gap?: number; pad?: number; maxPerRow?: number; perRow?: number } = {}): { scale: number; perRow: number; rowWidth: number } {
  const gap = o.gap ?? 8, pad = o.pad ?? 8, lo = o.min ?? 0.18, hi = o.max ?? 0.5
  let best = { scale: lo, perRow: 1, rowWidth: 0 }
  for (let n = o.perRow ?? 1; n <= (o.perRow ?? Math.min(blocks, o.maxPerRow ?? blocks)); n++) {
    const rows = Math.ceil(blocks / n)
    const s = Math.min((w - 3 - n * pad - (n - 1) * gap) / (n * per * CARD_W), (h - rows * pad - (rows - 1) * gap) / (rows * CARD_H), hi)
    if (s > best.scale || n === (o.perRow ?? 1)) best = { scale: Math.max(lo, s), perRow: n, rowWidth: 0 }
  }
  best.rowWidth = Math.ceil(best.perRow * (per * CARD_W * best.scale + pad) + (best.perRow - 1) * gap) + 1
  return best
}

/** the window's size, kept current */
export function useWindowSize(): Box {
  // (rendered to a string in tests, there is no window: a desktop size stands in)
  const [box, setBox] = useState<Box>(() => (typeof window === 'undefined' ? { w: 1600, h: 900 } : { w: window.innerWidth, h: window.innerHeight }))
  useLayoutEffect(() => {
    const f = (): void => setBox({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, [])
  return box
}
