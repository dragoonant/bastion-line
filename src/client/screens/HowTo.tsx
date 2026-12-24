// How to Play: the short field manual. Reached from the title screen and from the match menu. Every number on it
// comes from `howToFacts` (the engine's own queries and tuning); the drawings are plain SVG in the launch-deck palette.
import type { ReactNode } from 'react'
import type { Doctrine } from '../../engine'
import { cue } from '../audio'
import { DoctrineIcon } from '../components/Icons'
import { howToFacts, times } from '../howto'
import { useMatch } from '../match/store'
import { useApp } from '../store'

const INK = '#141a22', SIGNAL = '#f2b81c', GO = '#3ecf7a', ABORT = '#e5483b', HAZE = '#7f8ea3', DECK = '#2b3644'
const ROLE: Record<Doctrine, { name: string; col: string }> = { hunter: { name: 'Hunter', col: '#e0703a' }, warden: { name: 'Warden', col: '#3f8fd8' }, breacher: { name: 'Breacher', col: '#c9a227' } }

/** A role badge inside a drawing: a disc with the role's glyph. */
function Badge({ d, x, y, r = 20, dim = false }: { d: Doctrine; x: number; y: number; r?: number; dim?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`} opacity={dim ? 0.35 : 1}>
      <circle r={r} fill={INK} stroke={ROLE[d].col} strokeWidth={3} />
      <g transform={`translate(${-r * 0.6} ${-r * 0.6})`} color={ROLE[d].col}><DoctrineIcon d={d} size={r * 1.2} /></g>
    </g>
  )
}
const Arrow = ({ x1, y1, x2, y2, col = SIGNAL, dash = false, id }: { x1: number; y1: number; x2: number; y2: number; col?: string; dash?: boolean; id: string }) => (
  <>
    <defs><marker id={id} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill={col} /></marker></defs>
    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={col} strokeWidth={dash ? 2.5 : 4} strokeDasharray={dash ? '6 6' : undefined} markerEnd={`url(#${id})`} />
  </>
)
const Tag = ({ x, y, children, col = SIGNAL, anchor = 'middle', size = 15 }: { x: number; y: number; children: ReactNode; col?: string; anchor?: 'start' | 'middle' | 'end'; size?: number }) => (
  <text x={x} y={y} textAnchor={anchor} fill={col} fontSize={size} fontWeight={700} style={{ paintOrder: 'stroke', stroke: INK, strokeWidth: 5 }}>{children}</text>
)
/** A Bastion in a lane drawing: a hazard-edged block. */
const Bastion = ({ x, y, col = ABORT, broken = false }: { x: number; y: number; col?: string; broken?: boolean }) => (
  <g transform={`translate(${x} ${y})`} opacity={broken ? 0.55 : 1}>
    <path d={broken ? 'M-20 18h40v-14l-9-6-7 8-8-12-9 9-7-4z' : 'M-20 18h40v-30h-9v-8h-22v8h-9z'} fill={DECK} stroke={col} strokeWidth={3} />
    {!broken && <path d="M-7 18v-12h14v12" fill="none" stroke={col} strokeWidth={2.5} />}
  </g>
)
const Lane = ({ w = 380, h = 110, children }: { w?: number; h?: number; children: ReactNode }) => (
  <svg viewBox={`0 0 ${w} ${h}`} className="how-fig" aria-hidden="true">
    <rect x={2} y={14} width={w - 4} height={h - 28} fill="#101720" stroke="#35506a" strokeWidth={2} />
    <line x1={10} y1={h / 2} x2={w - 10} y2={h / 2} stroke="#35506a" strokeWidth={1.5} strokeDasharray="10 10" />
    {children}
  </svg>
)

function Section({ n, title, fig, children, wide = false, id }: { n: number; title: string; fig: ReactNode; children: ReactNode; wide?: boolean; id: string }) {
  return (
    <section className={'how-sec' + (wide ? ' wide' : '')} data-testid={`how-${id}`}>
      <h3><span className="how-n">{n}</span>{title}</h3>
      <div className="how-body"><div className="how-figs">{fig}</div><div className="how-text">{children}</div></div>
    </section>
  )
}

export function HowToPanel() {
  // inside a match the page reads that match's numbers; elsewhere the standing ones
  const live = useMatch((m) => m.state)
  const f = howToFacts(live ?? undefined)
  const e = f.edge
  return (
    <div className="howto" data-testid="howto">
      <header className="how-head"><h2>How to play</h2><p>Break a Bastion, reach the Carrier behind it, sink the Carrier. If the clock runs out first, the side with more hull left wins.</p></header>
      <div className="how-grid">
        <Section n={1} id="roles" title="Three jobs" fig={
          <svg viewBox="0 0 400 250" className="how-fig" aria-hidden="true">
            <Arrow id="a1" x1={128} y1={62} x2={270} y2={62} />
            <Arrow id="a2" x1={300} y1={90} x2={222} y2={176} />
            <Arrow id="a3" x1={212} y1={206} x2={322} y2={206} />
            <Arrow id="a4" x1={112} y1={90} x2={178} y2={176} col={HAZE} dash />
            <Badge d="hunter" x={100} y={62} r={26} /><Badge d="warden" x={300} y={62} r={26} /><Badge d="breacher" x={196} y={200} r={26} />
            <Bastion x={350} y={200} />
            <Tag size={20} x={100} y={24} col={ROLE.hunter.col}>HUNTER</Tag><Tag size={20} x={300} y={24} col={ROLE.warden.col}>WARDEN</Tag><Tag size={20} x={196} y={246} col={ROLE.breacher.col}>BREACHER</Tag>
            <Tag size={20} x={198} y={52}>{times(e.hunterVsWarden)}</Tag><Tag size={20} x={292} y={140}>{times(e.wardenVsBreacher)}</Tag><Tag size={20} x={268} y={194}>{times(e.breacherVsStructure)}</Tag><Tag size={20} x={108} y={146} col={HAZE}>{times(e.hunterVsBreacher)}</Tag>
          </svg>
        }>
          <p><b style={{ color: ROLE.hunter.col }}>Hunters</b> lock the nearest enemy machine in their lane and kill it. Against a Warden they hit for <b data-testid="how-hvw">{times(e.hunterVsWarden)}</b>.</p>
          <p><b style={{ color: ROLE.warden.col }}>Wardens</b> stand at a post by your Bastion. They hit Breachers for <b>{times(e.wardenVsBreacher)}</b>, and the Bastion they guard takes far less damage.</p>
          <p><b style={{ color: ROLE.breacher.col }}>Breachers</b> ignore machines and go for the structure in front: <b data-testid="how-bvs">{times(e.breacherVsStructure)}</b> against Bastions and the Carrier.</p>
          <p className="how-note">The weak sides: a Hunter only scratches a Breacher ({times(e.hunterVsBreacher)}) and a structure ({times(e.hunterVsStructure)}); a Breacher hits a Warden for {times(e.breacherVsWarden)}; a Warden hits a Hunter for {times(e.wardenVsHunter)}. To stop Breachers you need a Warden, not a Hunter.</p>
        </Section>

        <Section n={2} id="guard" title="One Warden per lane is enough" fig={
          <Lane>
            <Bastion x={48} y={50} col={GO} />
            <circle cx={112} cy={55} r={34} fill="rgba(63,143,216,.14)" stroke={ROLE.warden.col} strokeWidth={2} strokeDasharray="5 5" />
            <Badge d="warden" x={112} y={55} r={17} /><Badge d="warden" x={196} y={55} r={17} dim />
            <path d="M22 16a52 52 0 0 1 56 0" fill="none" stroke={GO} strokeWidth={4} />
            <Tag x={48} y={104} col={GO}>{times(f.guard)} damage</Tag><Tag x={250} y={104} col={HAZE}>adds nothing</Tag>
          </Lane>
        }>
          <p>While a Warden stands <b>at its post</b>, the Bastion behind it takes <b data-testid="how-guard-mult">{times(f.guard)}</b> damage from everything, Strikes included.</p>
          <p><b>A second Warden adds nothing to the guard.</b> One per lane, then spend the rest on Hunters and Breachers. A Warden can change lane for {f.relocateCost} Supply.</p>
          <p className="how-note">The guard stops the instant the Warden is downed, stunned or walks out to fight. That is the opening you are looking for on the enemy side.</p>
        </Section>

        <Section n={3} id="bastion" title="How to take a Bastion" wide fig={
          <div className="how-steps">
            <div><Lane w={300} h={96}><Badge d="hunter" x={70} y={48} r={16} /><Arrow id="b1" x1={92} y1={48} x2={186} y2={48} col={ROLE.hunter.col} /><Badge d="warden" x={212} y={48} r={16} /><Bastion x={268} y={44} /></Lane><span><b>1</b> Hunter first: kill their Warden, or pull it off its post.</span></div>
            <div><Lane w={300} h={96}><path d="M196 16a52 52 0 0 0 0 64" fill="none" stroke={ABORT} strokeWidth={2} strokeDasharray="5 5" /><Badge d="breacher" x={150} y={34} r={15} /><Badge d="breacher" x={150} y={66} r={15} /><Arrow id="b2" x1={170} y1={48} x2={232} y2={48} col={ROLE.breacher.col} /><Bastion x={268} y={44} /></Lane><span><b>2</b> Two Breachers together, landed just outside the Bastion's guns.</span></div>
            <div><Lane w={300} h={96}><Badge d="breacher" x={170} y={48} r={16} /><path d="M268 10l7 22 22-7-14 18 18 14-23 2 2 23-16-17-16 17 2-23-23-2 18-14-14-18 22 7z" fill="rgba(242,184,28,.25)" stroke={SIGNAL} strokeWidth={2.5} /><Bastion x={268} y={48} broken /></Lane><span><b>3</b> Finish with a Breacher's Strike on the unguarded Bastion.</span></div>
          </div>
        }>
          <p>A lone Breacher sent at a guarded Bastion dies to the Warden and the Bastion's guns before it does anything. Open the lane first.</p>
          <p>The Bastion's guns fire at one machine at a time, so the second Breacher works untouched. A machine can Strike a structure only while that structure is its lock: your Breachers are the ones that Strike Bastions.</p>
          <p className="how-note">For the first {f.bastionShieldSeconds} s every Bastion is shielded ({times(f.bastionShieldMult)} damage): use the opening to set your Warden and win the middle. Behind a fallen Bastion the Carrier can be reached; sink it and the match is over.</p>
        </Section>

        <Section n={4} id="supply" title="Supply and timing" fig={
          <svg viewBox="0 0 380 110" className="how-fig" aria-hidden="true">
            <rect x={20} y={38} width={340} height={30} fill="#101720" stroke={HAZE} strokeWidth={2} />
            <rect x={23} y={41} width={204} height={24} fill={SIGNAL} />
            {[1, 2, 3, 4].map((i) => <line key={i} x1={20 + i * 68} y1={34} x2={20 + i * 68} y2={72} stroke={INK} strokeWidth={2} />)}
            <Tag x={20} y={24} anchor="start" col={HAZE}>starts at {f.supply.start}</Tag><Tag x={360} y={24} anchor="end" col={HAZE}>cap {f.supply.max}</Tag>
            <Tag x={190} y={98}>+1 every {f.supply.interval} s</Tag>
          </svg>
        }>
          <p>Every launch costs Supply. You start with {f.supply.start}, gain 1 every {f.supply.interval} s and can hold {f.supply.max}: at the cap, new Supply is lost, so keep launching.</p>
          <p>A downed machine is repaired in {f.repairSeconds} s and can be launched again at full cost. Trade cheap machines for dear ones and you win the Supply race.</p>
        </Section>

        <Section n={5} id="place" title="Placing and landing markers" fig={
          <Lane>
            <rect x={28} y={20} width={250} height={70} fill="rgba(62,207,122,.12)" stroke={GO} strokeWidth={2} strokeDasharray="8 6" />
            <circle cx={150} cy={55} r={18} fill="none" stroke={GO} strokeWidth={3} /><circle cx={150} cy={55} r={5} fill={GO} />
            <circle cx={236} cy={55} r={18} fill="none" stroke={ABORT} strokeWidth={3} strokeDasharray="5 4" /><path d="M228 47l16 16M244 47l-16 16" stroke={ABORT} strokeWidth={2.5} />
            <Bastion x={330} y={50} />
            <Tag x={150} y={104} col={GO}>you land here</Tag><Tag x={262} y={14} col={ABORT}>enemy inbound</Tag>
          </Lane>
        }>
          <p>Drag a card onto the lit stretch of a lane, or press its number and click the field. You choose the exact landing point, and the marker shows the flight time.</p>
          <p>Everyone's landing markers are public. A red marker tells you where an enemy will land and when: meet it, or launch somewhere else.</p>
        </Section>

        <Section n={6} id="strike" title="Strikes and bracing" fig={
          <svg viewBox="0 0 380 130" className="how-fig" aria-hidden="true">
            <circle cx={96} cy={64} r={52} fill="none" stroke={HAZE} strokeWidth={2} strokeDasharray="4 6" />
            <circle cx={96} cy={64} r={30} fill="none" stroke={GO} strokeWidth={10} opacity={0.45} /><circle cx={96} cy={64} r={30} fill="none" stroke={SIGNAL} strokeWidth={4} /><circle cx={96} cy={64} r={22} fill="none" stroke="#fff" strokeWidth={3} />
            <Arrow id="s1" x1={150} y1={22} x2={122} y2={46} col={HAZE} dash />
            <Tag x={156} y={22} anchor="start" col={HAZE}>the ring closes</Tag><Tag x={156} y={62} anchor="start">press on the mark</Tag><Tag x={156} y={100} anchor="start" col={GO}>perfect {times(f.strike.perfect)} · good {times(f.strike.good)}</Tag>
          </svg>
        }>
          <p>Both sides fill a Strike gauge: one segment every {f.strike.segmentSeconds} s, {f.strike.max} at most. A machine on the field spends segments on its Strike.</p>
          <p>The field holds for {f.strike.windup} s and a ring closes on a mark. Press on the mark: a perfect press is {times(f.strike.perfect)} damage, a good one {times(f.strike.good)}.</p>
          <p>When the enemy Strikes you get the same ring to <b>brace</b>: a perfect brace cuts the hit to {times(f.strike.bracePerfect)}, a good one to {times(f.strike.braceGood)}. Always press.</p>
        </Section>

        <Section n={7} id="surge" title="Surge" fig={
          <svg viewBox="0 0 380 110" className="how-fig" aria-hidden="true">
            <rect x={20} y={40} width={340} height={22} fill="#101720" stroke={HAZE} strokeWidth={2} />
            <rect x={246} y={43} width={111} height={16} fill={ABORT} />
            <line x1={246} y1={30} x2={246} y2={72} stroke={SIGNAL} strokeWidth={3} />
            <Tag x={246} y={22}>Surge</Tag><Tag x={302} y={92} col={ABORT}>last {f.surge.timeLeft} s</Tag><Tag x={20} y={92} anchor="start" col={HAZE}>the match clock</Tag>
          </svg>
        }>
          <p>Surge starts with {f.surge.timeLeft} s left, or sooner if a Carrier drops to {f.surge.carrierPct}% hull or a side loses both Bastions. From then on Supply comes every {f.supply.surgeInterval} s for both sides.</p>
          <p>It is the last push. If nobody's Carrier sinks, the hull left on your Bastions and Carrier decides it.</p>
        </Section>
      </div>
    </div>
  )
}

export function HowToScreen() {
  const go = useApp((a) => a.go)
  return (
    <div className="screen plain"><div className="clipboard howsheet"><span className="clip" /><HowToPanel />
      <button className="btn" data-testid="back" onClick={() => { cue('ui.back'); go('title') }}>Back to the title</button>
    </div></div>
  )
}
