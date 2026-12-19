// npm run validate:data. Validates the data files against the schemas plus cross-file rules (20-card-data.md).
import Ajv from 'ajv'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildCardDb, budgetDeviation, deckErrors, DEFAULT_BUDGET } from '../src/engine'
import type { Budget, Deck, OperatorCard, RigCard, TacticCard } from '../src/engine'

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

const RANGE: Record<string, number> = { R1: 50, O1: 39, T1: 8 }

/** Card-level checks used by the CLI and the tests. `tolerance` is a fraction (0.06). */
export function validateCards(rigs: RigCard[], ops: OperatorCard[], tactics: TacticCard[], budget: Budget = DEFAULT_BUDGET, tolerance = 0.06): string[] {
  const errors: string[] = []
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
  const chassis = new Set(rigs.map((r) => r.chassis)), chars = new Set(ops.map((o) => o.character))
  for (const r of rigs) {
    const d = budgetDeviation(r, 'rig', budget)
    if (Math.abs(d) > tolerance) errors.push(`budget: rig ${r.id} ${r.name} is ${(d * 100).toFixed(1)}% off its ${r.rarity} cost-${r.cost} target`)
    if (r.link?.when.partner && !chassis.has(r.link.when.partner) && !chars.has(r.link.when.partner)) errors.push(`rig ${r.id}: link partner ${r.link.when.partner} unknown`)
    if (r.link?.when.sameSortie && !chassis.has(r.link.when.sameSortie) && !chars.has(r.link.when.sameSortie)) errors.push(`rig ${r.id}: link sameSortie ${r.link.when.sameSortie} unknown`)
    const cd = r.ability.cooldown; if (cd < 8 || cd > 25) errors.push(`rig ${r.id}: ability cooldown ${cd} outside 8-25`)
    if (r.ability.target === 'point' && !r.ability.effects.some((e) => e.area === 'radius')) errors.push(`rig ${r.id}: point ability without a radius effect`)
  }
  for (const o of ops) {
    const d = budgetDeviation(o, 'operator', budget)
    if (Math.abs(d) > tolerance) errors.push(`budget: operator ${o.id} ${o.name} is ${(d * 100).toFixed(1)}% off its ${o.rarity} cost-${o.cost} target`)
    if (o.skill.trigger === 'hullBelow' && o.skill.value === undefined) errors.push(`operator ${o.id}: hullBelow needs a value`)
    if (o.link?.when.partner && !chassis.has(o.link.when.partner) && !chars.has(o.link.when.partner)) errors.push(`operator ${o.id}: link partner ${o.link.when.partner} unknown`)
    if (o.link?.when.sameSortie && !chassis.has(o.link.when.sameSortie) && !chars.has(o.link.when.sameSortie)) errors.push(`operator ${o.id}: link sameSortie ${o.link.when.sameSortie} unknown`)
  }
  for (const t of tactics) {
    if (t.target === 'point' && !t.effects.some((e) => e.area === 'radius')) errors.push(`tactic ${t.id}: point tactic without a radius effect`)
  }
  return errors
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
  const tolerance = (tuning['budget.tolerance'] ?? 6) / 100
  let budget = DEFAULT_BUDGET
  if (existsSync(join(root, 'src/data/budget.json'))) budget = { ...DEFAULT_BUDGET, ...(readJson('src/data/budget.json') as Partial<Budget>) }
  else warnings.push('src/data/budget.json missing: using the defaults from 20-card-data.md')
  const files = ['rigs', 'operators', 'tactics'].map((n) => `src/data/cards/${n}.json`)
  const present = files.filter((f) => existsSync(join(root, f)))
  files.filter((f) => !present.includes(f)).forEach((f) => warnings.push(`${f} missing: card checks skipped`))
  if (present.length === 3) {
    const rigs = readJson(files[0]!) as RigCard[], ops = readJson(files[1]!) as OperatorCard[], tacs = readJson(files[2]!) as TacticCard[]
    errors.push(...validateCards(rigs, ops, tacs, budget, tolerance))
    const count = (l: { rarity: string }[]): string => ['line', 'veteran', 'elite', 'ace', 'legend'].map((r) => l.filter((c) => c.rarity === r).length).join('/')
    if (count(rigs) !== '17/17/8/5/3') warnings.push(`rig rarity counts ${count(rigs)}, set 1 expects 17/17/8/5/3`)
    if (count(ops) !== '13/13/6/4/3') warnings.push(`operator rarity counts ${count(ops)}, set 1 expects 13/13/6/4/3`)
    if (existsSync(join(root, 'src/data/cards/starters.json'))) {
      const db = buildCardDb(rigs, ops, tacs)
      const starters = readJson('src/data/cards/starters.json') as Record<string, Deck>
      for (const [k, d] of Object.entries(starters)) {
        errors.push(...schemaErrors('deck', d, `starter ${k}`))
        errors.push(...deckErrors(db, d, tuning['deck.sorties'], tuning['deck.tacticsMin'], tuning['deck.tacticsMax']).map((e) => `starter ${k}: ${e}`))
        for (const s of d.sorties) {
          if (db.rigs[s.rig] && db.rigs[s.rig]!.rarity !== 'line') errors.push(`starter ${k}: ${s.rig} is not a line card`)
          if (db.operators[s.operator] && db.operators[s.operator]!.rarity !== 'line') errors.push(`starter ${k}: ${s.operator} is not a line card`)
        }
        for (const t of d.tactics) if (db.tactics[t] && db.tactics[t]!.rarity !== 'line') errors.push(`starter ${k}: tactic ${t} is not a line card`)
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
