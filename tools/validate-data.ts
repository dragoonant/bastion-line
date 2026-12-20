// npm run validate:data. Validates the data files against the schemas plus cross-file rules (20-card-data.md v0.2).
import Ajv from 'ajv'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { budgetDeviation, buildCardDb, DEFAULT_BUDGET, deckErrors, EFFECT_REQUIRED } from '../src/engine'
import type { Budget, Deck, Effect, LinksData, OperatorCard, RigCard, TacticCard } from '../src/engine'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const readJson = (p: string): unknown => JSON.parse(readFileSync(join(root, p), 'utf8'))
const ajv = new Ajv({ allErrors: true, strict: false })
const compiled: Record<string, ReturnType<typeof ajv.compile>> = {}
const schemaFor = (n: string) => (compiled[n] ??= ajv.compile(readJson(`src/data/schema/${n}.schema.json`) as object))

function schemaErrors(n: string, data: unknown, label: string): string[] {
  const v = schemaFor(n)
  if (v(data)) return []
  return (v.errors ?? []).map((e) => `${label}: ${e.instancePath || '/'} ${e.message}${e.params && 'allowedValues' in e.params ? ' (' + (e.params['allowedValues'] as string[]).join('|') + ')' : ''}`)
}

const RANGE: Record<string, number> = { R1: 50, O1: 39, T1: 12 }
const POINT_EFFECTS = ['blast', 'shell', 'barrage', 'leap']

function effectErrors(label: string, effects: Effect[]): string[] {
  const e: string[] = []
  for (const x of effects) {
    const req = EFFECT_REQUIRED[x.type]
    if (!req) continue
    for (const k of req) if ((x as unknown as Record<string, unknown>)[k] === undefined) e.push(`${label}: ${x.type} needs "${k}"`)
    if (x.type === 'buff' && x.kind !== 'fixed' && x.seconds === undefined) e.push(`${label}: a ${x.kind} buff needs "seconds"`)
    if (x.type === 'escalate') for (const lv of x.levels ?? []) e.push(...effectErrors(label + ' escalate', lv))
  }
  return e
}

/** Card-level checks used by the CLI and the tests. */
export function validateCards(rigs: RigCard[], ops: OperatorCard[], tactics: TacticCard[], links: LinksData, budget: Budget = DEFAULT_BUDGET): { errors: string[]; warnings: string[] } {
  const errors: string[] = [], warnings: string[] = []
  const ids = new Set<string>()
  const check = (list: (RigCard | OperatorCard | TacticCard)[], schema: string): void => {
    for (const c of list) {
      errors.push(...schemaErrors(schema, c, `${schema} ${c.id}`))
      if (ids.has(c.id)) errors.push(`duplicate id ${c.id}`)
      ids.add(c.id)
      const m = /^([RTO]1)-(\d{3})$/.exec(c.id)
      if (m && (Number(m[2]) < 1 || Number(m[2]) > RANGE[m[1]!]!)) errors.push(`id ${c.id} out of range`)
    }
  }
  check(rigs, 'rig'); check(ops, 'operator'); check(tactics, 'tactic')
  errors.push(...schemaErrors('links', links, 'links.json'))
  const chassis = new Set(rigs.map((r) => r.chassis)), chars = new Set(ops.map((o) => o.character))
  const tagIds = new Set(Object.keys(links.tags)), countIds = new Set(links.counts.map((c) => c.id))
  const carriers: Record<string, number> = {}
  for (const r of rigs) {
    const d = budgetDeviation(r, 'rig', budget)
    if (Math.abs(d) > budget.tolerance) errors.push(`budget: rig ${r.id} ${r.name} is ${(d * 100).toFixed(1)}% off its ${r.rarity} cost-${r.cost} target`)
    if (r.weapons.main.kind === 'shield') errors.push(`rig ${r.id}: a shield can only be a sub weapon`)
    if (r.weapons.sub?.kind === 'shield' && r.weapons.sub.range !== 1) errors.push(`rig ${r.id}: shield sub must have range 1`)
    if (r.signature && !chars.has(r.signature)) errors.push(`rig ${r.id}: signature ${r.signature} is not an Operator character`)
    for (const t of r.links) { carriers[t] = (carriers[t] ?? 0) + 1; if (!tagIds.has(t)) errors.push(`rig ${r.id}: unknown link tag ${t}`) }
    if (r.links[0] && links.tags[r.links[0]] && links.tags[r.links[0]]!.kind !== 'banner') errors.push(`rig ${r.id}: first link must be a banner`)
    const ab = r.ability
    if (ab) {
      errors.push(...effectErrors(`rig ${r.id} ability`, ab.effects))
      if (ab.mode === 'onLaunch' && (ab.cost !== 0 || ab.cooldown !== 0)) errors.push(`rig ${r.id}: onLaunch ability must cost 0 and have no cooldown`)
      if ((ab.targeting === 'point' || ab.targeting === 'anywhere') && !ab.effects.some((e) => POINT_EFFECTS.includes(e.type) || e.area === 'radius')) errors.push(`rig ${r.id}: ${ab.targeting} ability without an effect that uses a point`)
      if ((ab.targeting === 'lock' || ab.targeting === 'point') && ab.range === undefined) errors.push(`rig ${r.id}: ${ab.targeting} ability needs "range"`)
      if (ab.mode === 'onLaunch' && ab.targeting !== 'self') errors.push(`rig ${r.id}: onLaunch ability must target self`)
    }
    errors.push(...effectErrors(`rig ${r.id} strike`, r.strike.effects ?? []))
    if ((r.strike.shape === 'areaTarget' || r.strike.shape === 'areaSelf') && r.strike.radius === undefined) warnings.push(`rig ${r.id}: area Strike without radius (the tuning default is used)`)
  }
  for (const o of ops) {
    const d = budgetDeviation(o, 'operator', budget)
    if (Math.abs(d) > budget.tolerance) errors.push(`budget: operator ${o.id} ${o.name} is ${(d * 100).toFixed(1)}% off its ${o.rarity} cost-${o.cost} target`)
    const sk = o.skill
    if ((sk.trigger === 'hullBelow' || sk.trigger === 'hullAbove') && sk.value === undefined) errors.push(`operator ${o.id}: ${sk.trigger} needs a value`)
    if (sk.trigger === 'every' && (sk.seconds === undefined || sk.maxStacks === undefined)) errors.push(`operator ${o.id}: every needs seconds and maxStacks`)
    if (sk.trigger === 'lockedByMany' && sk.min === undefined) errors.push(`operator ${o.id}: lockedByMany needs min`)
    if (o.signature && !chassis.has(o.signature)) errors.push(`operator ${o.id}: signature ${o.signature} is not a Rig chassis`)
    for (const t of o.links) { carriers[t] = (carriers[t] ?? 0) + 1; if (!tagIds.has(t)) errors.push(`operator ${o.id}: unknown link tag ${t}`) }
    if (o.links[0] && links.tags[o.links[0]] && links.tags[o.links[0]]!.kind !== 'banner') errors.push(`operator ${o.id}: first link must be a banner`)
    errors.push(...effectErrors(`operator ${o.id} skill`, sk.effects))
  }
  for (const t of tactics) {
    errors.push(...effectErrors(`tactic ${t.id}`, t.effects))
    if (t.target === 'point' && !t.effects.some((e) => e.area === 'radius' || POINT_EFFECTS.includes(e.type))) errors.push(`tactic ${t.id}: point tactic without an effect that uses a point`)
    if (t.requiresLink && !tagIds.has(t.requiresLink) && !countIds.has(t.requiresLink)) errors.push(`tactic ${t.id}: unknown requiresLink ${t.requiresLink}`)
  }
  for (const [id, def] of Object.entries(links.tags)) if ((carriers[id] ?? 0) < def.threshold) warnings.push(`link tag ${id} is carried by ${carriers[id] ?? 0} card(s), threshold ${def.threshold}`)
  return { errors, warnings }
}

function engineTuningKeys(tuning: Record<string, number>): string[] {
  const errors: string[] = []
  const dir = join(root, 'src/engine')
  const re = /\btn\(\s*\w+\s*,\s*([`'"])([^`'"]+)\1/g
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
    const src = readFileSync(join(dir, f), 'utf8')
    for (const m of src.matchAll(re)) {
      const key = m[2]!
      if (key.includes('${')) {
        const rx = new RegExp('^' + key.replace(/[.]/g, '\\.').replace(/\$\{[^}]+\}/g, '[A-Za-z0-9]+') + '$')
        if (!Object.keys(tuning).some((k) => rx.test(k))) errors.push(`src/engine/${f}: no tuning key matches ${key}`)
      } else if (tuning[key] === undefined) errors.push(`src/engine/${f}: tuning key ${key} is not in tuning.json`)
    }
  }
  return errors
}

export function validateData(): { errors: string[]; warnings: string[] } {
  const errors: string[] = [], warnings: string[] = []
  const tuning = readJson('src/data/tuning.json') as Record<string, number>
  errors.push(...schemaErrors('tuning', tuning, 'tuning.json'))
  errors.push(...engineTuningKeys(tuning))
  let budget = DEFAULT_BUDGET
  if (existsSync(join(root, 'src/data/budget.json'))) budget = { ...DEFAULT_BUDGET, ...(readJson('src/data/budget.json') as Partial<Budget>) }
  else warnings.push('src/data/budget.json missing: using the defaults from 20-card-data.md')
  let links: LinksData = { tags: {}, counts: [] }
  if (existsSync(join(root, 'src/data/links.json'))) links = readJson('src/data/links.json') as LinksData
  else warnings.push('src/data/links.json missing: no link tags')
  const files = ['rigs', 'operators', 'tactics'].map((n) => `src/data/cards/${n}.json`)
  const present = files.filter((f) => existsSync(join(root, f)))
  files.filter((f) => !present.includes(f)).forEach((f) => warnings.push(`${f} missing: card checks skipped`))
  if (present.length === 3) {
    const rigs = readJson(files[0]!) as RigCard[], ops = readJson(files[1]!) as OperatorCard[], tacs = readJson(files[2]!) as TacticCard[]
    const r = validateCards(rigs, ops, tacs, links, budget)
    errors.push(...r.errors); warnings.push(...r.warnings)
    const count = (l: { rarity: string }[]): string => ['line', 'veteran', 'elite', 'ace', 'legend'].map((x) => l.filter((c) => c.rarity === x).length).join('/')
    if (count(rigs) !== '17/17/8/5/3') warnings.push(`rig rarity counts ${count(rigs)}, set 1 expects 17/17/8/5/3`)
    if (count(ops) !== '13/13/6/4/3') warnings.push(`operator rarity counts ${count(ops)}, set 1 expects 13/13/6/4/3`)
    if (existsSync(join(root, 'src/data/cards/starters.json'))) {
      const db = buildCardDb(rigs, ops, tacs, links)
      const starters = readJson('src/data/cards/starters.json') as Record<string, Deck>
      for (const [k, d] of Object.entries(starters)) {
        errors.push(...schemaErrors('deck', d, `starter ${k}`))
        errors.push(...deckErrors(db, d, tuning['deck.sorties']).map((e) => `starter ${k}: ${e}`))
        for (const s of d.sorties) {
          if (db.rigs[s.rig] && db.rigs[s.rig]!.rarity !== 'line') errors.push(`starter ${k}: ${s.rig} is not a line card`)
          if (db.operators[s.operator] && db.operators[s.operator]!.rarity !== 'line') errors.push(`starter ${k}: ${s.operator} is not a line card`)
        }
        for (const t of [d.tactics.main, d.tactics.sub]) if (t && db.tactics[t] && db.tactics[t]!.rarity !== 'line') errors.push(`starter ${k}: tactic ${t} is not a line card`)
      }
    } else warnings.push('starters.json missing: DECK checks skipped')
  }
  return { errors, warnings }
}

if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  const { errors, warnings } = validateData()
  for (const w of warnings) console.log(`warning: ${w}`)
  for (const e of errors) console.log(`error: ${e}`)
  console.log(errors.length ? `validate-data: ${errors.length} error(s)` : 'validate-data: ok')
  if (errors.length) process.exit(1)
}
