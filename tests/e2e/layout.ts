// Display checks for one screen at one window size. `layoutProblems` returns what is wrong in words, an empty list
// when the screen is sound; tests/e2e/layout.spec.ts runs it over every screen at every supported window.
//
// What it holds a screen to:
//   page-scroll   the page itself never scrolls: only the scroll containers the screen names may
//   outside       no button, field or piece of text reaches outside the window ("cut-top" when it is the top edge)
//   clipped       nothing of that kind is cut by a box that hides its overflow
//   text-cut      no text is wider or taller than its box unless the box ends it with an ellipsis
//   overlap       no two controls that can be pressed lie over one another
//   primary       the screen's main button is whole, inside the window, and is what a press at its centre reaches
//   apart         the panels a screen names (a HUD's callouts, gauges, rails) do not lie over one another
//   small-text    no text under 12 px as drawn (a scaled card face counts at its drawn size)
//   small-target  no control under 40 px in its smaller dimension (the bar for touch)
//
// A new screen is covered by one more entry in the spec's list. A deliberate exception is marked in the markup with
// `data-layout="skip"` (the element and everything in it is left alone) or named in `ignore`.
import type { Page } from '@playwright/test'

export interface LayoutCase {
  /** the main button (a CSS selector); omit for a screen without one */
  primary?: string
  /** CSS selectors of the containers that may scroll on this screen */
  scrolls?: string[]
  /** CSS selectors left out of every check, with the reason in a comment where the case is written */
  ignore?: string[]
  /** CSS selectors of panels that must not lie over one another (HUD panels that take no presses, so `overlap` does not see them) */
  apart?: string[]
  /** rules not applied to this case (each with a reason where the case is written) */
  skipRules?: string[]
}

export const VIEWPORTS: { name: string; width: number; height: number }[] = [
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1366x768', width: 1366, height: 768 },
  { name: '1280x720', width: 1280, height: 720 },
  { name: '1180x820', width: 1180, height: 820 },
  { name: '1024x768', width: 1024, height: 768 },
  { name: '768x1024', width: 768, height: 1024 },
]
/** a tablet held sideways with the browser's own bars taking their share: the owner's playtest device */
export const TOUCH_VIEWPORTS: { name: string; width: number; height: number }[] = [
  { name: 'touch-1000x700', width: 1000, height: 700 },
]

export async function layoutProblems(page: Page, c: LayoutCase = {}): Promise<string[]> {
  return page.evaluate((c) => {
    const T = 1.5
    const vw = window.innerWidth, vh = window.innerHeight
    const out = new Map<string, string>()
    const skipRules = new Set(c.skipRules ?? [])
    const say = (rule: string, el: Element | null, more = ''): void => {
      if (skipRules.has(rule)) return
      const key = rule + '|' + (el ? name(el) : '') + '|' + more.replace(/-?\d+(\.\d+)?/g, '#')
      if (!out.has(key)) out.set(key, `${rule}: ${el ? name(el) : 'page'}${more ? ' ' + more : ''}`)
    }
    const name = (el: Element): string => {
      const id = el.closest('[data-testid]')?.getAttribute('data-testid')
      const own = el.getAttribute('data-testid')
      const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''
      const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 28)
      return `${own ? `[${own}]` : `${id ? `[${id}] ` : ''}${el.tagName.toLowerCase()}${cls}`}${text ? ` "${text}"` : ''}`
    }
    const ignore = ['[data-layout="skip"]', ...(c.ignore ?? [])].join(', ')
    const skipped = (el: Element): boolean => { const svg = el.closest('svg'); return !!el.closest(ignore) || (!!svg && svg !== el) }
    const shown = (el: Element): boolean => {
      if (!(el as HTMLElement).checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true })) return false
      const r = el.getBoundingClientRect()
      return r.width > 0.5 && r.height > 0.5
    }
    const scrollable = (el: Element): boolean => {
      const cs = getComputedStyle(el)
      const y = /auto|scroll/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1
      const x = /auto|scroll/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1
      return x || y
    }
    const allowed = (c.scrolls ?? []).join(', ')

    // ---- the page and the scroll containers
    const doc = document.scrollingElement ?? document.documentElement
    if (doc.scrollWidth > vw + 1 || doc.scrollHeight > vh + 1) say('page-scroll', null, `the page is ${doc.scrollWidth}x${doc.scrollHeight} in a ${vw}x${vh} window`)
    const all = [...document.body.querySelectorAll('*')].filter((el) => !skipped(el) && shown(el))
    for (const el of all) {
      if (el === doc || !scrollable(el)) continue
      if (!allowed || !el.matches(allowed)) say('page-scroll', el, `scrolls (${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight}) and is not one of this screen's scroll containers`)
      const r = el.getBoundingClientRect()
      if (r.left < -T || r.top < -T || r.right > vw + T || r.bottom > vh + T) say('outside', el, 'a scroll container reaches outside the window')
    }

    // ---- content: controls and text
    const CONTROL = 'button, a[href], input, select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])'
    const hasText = (el: Element): boolean => [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0)
    const controls = all.filter((el) => el.matches(CONTROL))
    const texts = all.filter((el) => hasText(el))
    const content = new Set<Element>([...controls, ...texts])
    for (const el of content) {
      const r = el.getBoundingClientRect()
      let scroller: Element | null = null
      let fixed = getComputedStyle(el).position === 'fixed'
      for (let a = el.parentElement; a && a !== document.documentElement && !fixed; a = a.parentElement) {
        const cs = getComputedStyle(a)
        if (cs.position === 'fixed') fixed = true
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
        if (scrollable(a)) { scroller = a; break }
        if (cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none') break // an ended line: the text-cut rule owns it
        const ar = a.getBoundingClientRect()
        const cutX = cs.overflowX !== 'visible' && (r.left < ar.left - T || r.right > ar.right + T)
        const cutY = cs.overflowY !== 'visible' && (r.top < ar.top - T || r.bottom > ar.bottom + T)
        if (cutX || cutY) { say('clipped', el, `is cut by ${name(a).slice(0, 60)}`); break }
      }
      if (scroller) {
        const sr = scroller.getBoundingClientRect()
        if (scroller.scrollTop === 0 && r.top < sr.top - T) say('cut-top', el, 'starts above the top of its scroll container')
        if (scroller.scrollWidth <= scroller.clientWidth + 1 && (r.left < sr.left - T || r.right > sr.right + T)) say('clipped', el, 'is cut by the side of its scroll container')
      } else {
        if (r.top < -T) say('cut-top', el, `starts ${Math.round(-r.top)} px above the window`)
        else if (r.left < -T || r.right > vw + T || r.bottom > vh + T) say('outside', el, `reaches outside the window (${Math.round(r.left)},${Math.round(r.top)} to ${Math.round(r.right)},${Math.round(r.bottom)})`)
      }
    }

    // ---- panels that must stay clear of one another
    const panels = (c.apart ?? []).flatMap((sel) => [...document.querySelectorAll(sel)]).filter((el) => shown(el))
    for (let i = 0; i < panels.length; i++) for (let j = i + 1; j < panels.length; j++) {
      const a = panels[i]!, b = panels[j]!
      if (a.contains(b) || b.contains(a)) continue
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect()
      const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top)
      if (w > 2 && h > 2) say('apart', a, `lies over ${name(b)} by ${Math.round(w)}x${Math.round(h)} px`)
    }

    // an inline element has no box of its own to compare: its scale is that of the nearest ancestor that has one
    const zoomOf = (el: Element): number => { for (let a = el.parentElement; a; a = a.parentElement) if (a.offsetWidth > 0) return Math.min(1, a.getBoundingClientRect().width / a.offsetWidth); return 1 }

    // ---- text and its box
    for (const el of texts) {
      const cs = getComputedStyle(el)
      const he = el as HTMLElement
      const drawn = parseFloat(cs.fontSize) * (he.offsetWidth > 0 ? Math.min(1, el.getBoundingClientRect().width / he.offsetWidth) : zoomOf(el))
      if (drawn < 11.5) say('small-text', el, `is drawn at ${Math.round(drawn * 10) / 10} px`)
      if (cs.display === 'inline' || el.matches('input, textarea, select')) continue
      const ended = cs.textOverflow === 'ellipsis' && cs.overflowX !== 'visible'
      if (el.scrollWidth > el.clientWidth + 1 && !ended && !scrollable(el)) say('text-cut', el, `is ${el.scrollWidth} px wide in a ${el.clientWidth} px box`)
      const clamp = cs.webkitLineClamp !== 'none'
      if (el.scrollHeight > el.clientHeight + 2 && /hidden|clip/.test(cs.overflowY) && !clamp && !ended) say('text-cut', el, `is ${el.scrollHeight} px tall in a ${el.clientHeight} px box`)
    }

    // ---- controls: what a press reaches, their size, and whether two share a spot
    const reach = (el: Element): boolean => {
      const r = el.getBoundingClientRect()
      const x = r.left + r.width / 2, y = r.top + r.height / 2
      if (x < 0 || y < 0 || x > vw || y > vh) return false
      const top = document.elementFromPoint(x, y)
      return !!top && (el.contains(top) || top.contains(el))
    }
    const live = controls.filter((el) => !(el as HTMLButtonElement).disabled && reach(el))
    for (const el of live) {
      const r = el.getBoundingClientRect()
      if (Math.min(r.width, r.height) < 39.5 && !el.matches('input[type="range"]')) say('small-target', el, `is ${Math.round(r.width)}x${Math.round(r.height)} px`)
    }
    // the part of a control that is drawn: its box cut by every ancestor that hides or scrolls its overflow
    const drawnBox = (el: Element): { left: number; top: number; right: number; bottom: number } => {
      const r = el.getBoundingClientRect()
      const box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
      for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        const cs = getComputedStyle(a)
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
        const ar = a.getBoundingClientRect()
        box.left = Math.max(box.left, ar.left); box.top = Math.max(box.top, ar.top); box.right = Math.min(box.right, ar.right); box.bottom = Math.min(box.bottom, ar.bottom)
      }
      return box
    }
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const a = live[i]!, b = live[j]!
      if (a.contains(b) || b.contains(a)) continue
      const ra = drawnBox(a), rb = drawnBox(b)
      const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top)
      if (w > 2 && h > 2) say('overlap', a, `and ${name(b)} share ${Math.round(w)}x${Math.round(h)} px`)
    }

    // ---- the main button
    if (c.primary) {
      const el = document.querySelector(c.primary)
      if (!el || !shown(el)) say('primary', null, `${c.primary} is not on the screen`)
      else {
        const r = el.getBoundingClientRect()
        if (r.left < -T || r.top < -T || r.right > vw + T || r.bottom > vh + T) say('primary', el, `is not whole inside the window (${Math.round(r.left)},${Math.round(r.top)} to ${Math.round(r.right)},${Math.round(r.bottom)})`)
        else if (!reach(el)) say('primary', el, `is covered by ${name(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) ?? document.body)}`)
      }
    }
    return [...out.values()]
  }, c)
}
