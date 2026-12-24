// Original stencil glyphs. Plain SVG, no <title> children (no native tooltips); labels are given in text beside them.
import type { ReactNode } from 'react'
import type { Class, Doctrine, Faction } from '../../engine'

function G({ children, size = 20, className }: { children: ReactNode; size?: number; className?: string }) {
  return <svg className={'ico' + (className ? ' ' + className : '')} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true">{children}</svg>
}
type P = { size?: number; className?: string }

export const DoctrineIcon = ({ d, ...p }: P & { d: Doctrine }) => (
  <G {...p}>
    {d === 'hunter' && <><path d="M4 5l8 7-8 7" /><path d="M12 5l8 7-8 7" /></>}
    {d === 'breacher' && <><path d="M3 6l10 6-10 6z" fill="currentColor" /><path d="M17 3v18" /><path d="M21 7v10" /></>}
    {d === 'warden' && <><path d="M3 17a9 9 0 0118 0" /><path d="M3 21h18" /><path d="M12 8v5" /></>}
  </G>
)
export const ClassIcon = ({ c, ...p }: P & { c: Class }) => (
  <G {...p}>
    {c === 'brawler' && <><path d="M5 9h11l3 3v7H5z" /><path d="M9 9v10M13 9v10" /></>}
    {c === 'marksman' && <><path d="M2 12h12" /><circle cx="18" cy="12" r="4" /><path d="M18 5v3M18 16v3" /></>}
    {c === 'raider' && <><path d="M3 19L21 5l-5 14-4-5z" /></>}
  </G>
)
export const FactionIcon = ({ f, ...p }: P & { f: Faction }) => (
  <G {...p}>
    {f === 'concord' && <><path d="M19.5 8A8.5 8.5 0 1020.5 13" /><circle cx="12" cy="12" r="2.6" fill="currentColor" /></>}
    {f === 'dominion' && <><path d="M3 21V9h4v4h3V9h4v4h3V9h4v12z" /><path d="M3 5h18" /></>}
    {f === 'league' && <><path d="M12 2l8.5 5v10L12 22l-8.5-5V7z" /><path d="M8 16l8-8" /></>}
  </G>
)
export const StatIcon = ({ s, ...p }: P & { s: 'hp' | 'melee' | 'ranged' | 'speed' }) => (
  <G {...p}>
    {s === 'hp' && <path d="M7 3h10l4 9-4 9H7l-4-9z" />}
    {s === 'melee' && <><path d="M4 20L18 6l2-2" /><path d="M6 14l4 4" /></>}
    {s === 'ranged' && <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="1.8" fill="currentColor" /></>}
    {s === 'speed' && <><path d="M3 6l6 6-6 6" /><path d="M10 6l6 6-6 6" /><path d="M17 6l5 6-5 6" /></>}
  </G>
)
export const Drop = (p: P) => <G {...p}><path d="M12 2c4 6 7 9 7 13a7 7 0 01-14 0c0-4 3-7 7-13z" fill="currentColor" stroke="none" /></G>
export const Bolt = (p: P) => <G {...p}><path d="M14 2L5 14h6l-1 8 9-12h-6z" fill="currentColor" stroke="none" /></G>
export const Lens = (p: P) => <G {...p}><circle cx="10" cy="10" r="6" /><path d="M15 15l6 6" /></G>
export const Shield = (p: P) => <G {...p}><path d="M12 2l8 3v7c0 5-3.5 8-8 10-4.5-2-8-5-8-10V5z" /></G>
export const Pause = (p: P) => <G {...p}><path d="M8 5v14M16 5v14" /></G>
export const Cross = (p: P) => <G {...p}><path d="M5 5l14 14M19 5L5 19" /></G>
export const Check = (p: P) => <G {...p}><path d="M4 13l5 5L20 6" /></G>
export const Wrench = (p: P) => <G {...p}><path d="M14 6a4 4 0 015-3l-3 3 2 2 3-3a4 4 0 01-5 5L7 19l-2-2z" /></G>
export const Swap = (p: P) => <G {...p}><path d="M4 8h14l-4-4M20 16H6l4 4" /></G>
export const Clip = (p: P) => <G {...p}><path d="M6 5h12v16H6z" /><path d="M9 3h6v4H9z" fill="currentColor" /><path d="M9 12h6M9 16h4" /></G>
/** The footprint of a Strike: one target, a line, a cone, a blast at the target, or a blast around the machine. */
export const ShapeIcon = ({ shape, ...p }: P & { shape: string }) => (
  <G {...p}>
    {shape === 'single' && <><circle cx="12" cy="12" r="3" fill="currentColor" /><path d="M12 2v5M12 17v5M2 12h5M17 12h5" /></>}
    {shape === 'line' && <><path d="M2 9h20v6H2z" fill="currentColor" stroke="none" /></>}
    {shape === 'cone' && <><path d="M3 12L21 4v16z" fill="currentColor" stroke="none" /></>}
    {shape === 'areaTarget' && <><path d="M2 12h6" /><circle cx="15" cy="12" r="6" /><circle cx="15" cy="12" r="1.6" fill="currentColor" /></>}
    {shape === 'areaSelf' && <><circle cx="12" cy="12" r="9" /><path d="M8 16l4-9 4 9z" fill="currentColor" stroke="none" /></>}
    {!['single', 'line', 'cone', 'areaTarget', 'areaSelf'].includes(shape) && <circle cx="12" cy="12" r="6" />}
  </G>
)
