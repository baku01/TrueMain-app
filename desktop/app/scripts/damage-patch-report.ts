/**
 * Turns the differences of a patch into text for the person who accepts them.
 * Plain Node loads this file: no imports, and no syntax that types alone cannot erase.
 */
type Data = Record<string, unknown>
export type State = 'changed' | 'new' | 'gone'
export interface Difference {
  key: string
  state: State
  accepted: boolean
}
/** 0 to 3 wait for a person, 4 changes nothing in the app, 5 needs nobody. */
export interface Entry {
  priority: 0 | 1 | 2 | 3 | 4 | 5
  title: string
  lines: string[]
}

const record = (value: unknown): Data => value && typeof value === 'object' && !Array.isArray(value) ? value as Data : {}
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : []
/** The files store 0.7 as 0.699999988079071. */
const figure = (value: unknown) => typeof value === 'number' ? String(Number(value.toPrecision(6))) : String(value ?? '?')
const code = (text: string) => `\`${text.replaceAll('`', '\'')}\``

const stats: Record<number, string> = {
  0: 'AP', 1: 'armor', 2: 'AD', 6: 'magic resist', 7: 'move speed', 8: 'crit chance', 9: 'crit damage', 12: 'max health',
}
function stat({ mStat, mStatFormula }: Data) {
  const id = Number(mStat ?? 0)
  return (mStatFormula === 1 ? 'base ' : mStatFormula === 2 ? 'bonus ' : '') + (stats[id] ?? `stat ${id}`)
}

/** One part of a formula, e.g. `ADRatio × bonus AD`. Unknown parts are printed as they are in the file. */
function term(value: unknown): string {
  const part = record(value)
  const coefficient = figure(part.mCoefficient)
  const name = String(part.mDataValue)
  switch (part.__type) {
    case 'NumberCalculationPart': return figure(part.mNumber)
    case 'NamedDataValueCalculationPart': return name
    case 'EffectValueCalculationPart': return `Effect${figure(part.mEffectIndex)}Amount`
    case 'StatByCoefficientCalculationPart': return `${coefficient} × ${stat(part)}`
    case 'StatByNamedDataValueCalculationPart': return `${name} × ${stat(part)}`
    case 'StatBySubPartCalculationPart': return `${term(part.mSubpart)} × ${stat(part)}`
    case 'ProductOfSubPartsCalculationPart': return `${term(part.mPart1)} × ${term(part.mPart2)}`
    case 'SumOfSubPartsCalculationPart': return `(${list(part.mSubparts).map(term).join(' + ')})`
    case 'AbilityResourceByCoefficientCalculationPart': return `${coefficient} × ${part.mStatFormula === 2 ? 'bonus' : 'max'} mana`
    case 'BuffCounterByCoefficientCalculationPart': return `${coefficient} × stacks`
    case 'BuffCounterByNamedDataValueCalculationPart': return `${name} × stacks`
    case 'ByCharLevelInterpolationCalculationPart': return `${figure(part.mStartValue)} to ${figure(part.mEndValue)} by level`
  }
  return JSON.stringify(value, (_, inner) => typeof inner === 'number' ? Number(figure(inner)) : inner) ?? '?'
}

function terms(value: unknown): string[] {
  const calculation = record(value)
  const parts = calculation.__type === 'GameCalculation'
    ? list(calculation.mFormulaParts).map(term)
    : calculation.__type === 'GameCalculationModified' ? [String(calculation.mModifiedGameCalculation)] : [term(value)]
  return calculation.mMultiplier == null ? parts : [...parts, `all of it × ${term(calculation.mMultiplier)}`]
}

export const formula = (calculation: unknown) => terms(calculation).join(' + ').replace(' + all of it ×', ', all of it ×')

/** What `from` has and `other` lacks, counting repeats. */
function missing(from: string[], other: string[]) {
  const left = [...other]
  return from.filter((entry) => {
    const at = left.indexOf(entry)
    if (at >= 0) left.splice(at, 1)
    return at < 0
  })
}

function formulaLines(before: unknown, after: unknown): string[] {
  if (!before || !after) {
    return [...before ? [`Before: ${code(formula(before))}`] : [], ...after ? [`Now: ${code(formula(after))}`] : []]
  }
  const [old, now] = [terms(before), terms(after)]
  const [out, into] = [missing(old, now), missing(now, old)]
  if (!out.length && !into.length) return [`Same formula: ${code(formula(after))}. A calculation it cites changed, or a field this report does not name.`]
  return [
    ...out.length ? [`Left: ${out.map(code).join(', ')}`] : [], ...into.length ? [`Entered: ${into.map(code).join(', ')}`] : [],
    `Before: ${code(formula(before))}`, `Now: ${code(formula(after))}`,
  ]
}

interface Spell {
  script: string
  button: string
  calculations: Map<string, unknown>
  rows: Map<string, string>
}

/** The spells of a champion file by lowercase script name, with the button they belong to. */
export function spellsOf(bin: Data): Map<string, Spell> {
  const root = record(Object.entries(bin).find(([path]) => path.toLowerCase().endsWith('/characterrecords/root'))?.[1])
  const folders = new Map(list(root.spellNames).slice(0, 4)
    .map((path, i): [string, string] => [String(path).split('/')[0] ?? '', 'QWER'.charAt(i)]))
  const passive = String(root.mCharacterPassiveSpell ?? '').split('/').at(-2)
  if (passive) folders.set(passive, 'Passive')
  const spells = new Map<string, Spell>()
  for (const [path, entry] of Object.entries(bin)) {
    const { mScriptName, mSpell } = record(entry)
    if (typeof mScriptName !== 'string' || !mSpell) continue
    const { mSpellCalculations, DataValues, mDataValues } = record(mSpell)
    const button = folders.get(/\/Spells\/([^/]+)\//.exec(path)?.[1] ?? '') ?? 'Other'
    spells.set(mScriptName.toLowerCase(), {
      script: mScriptName, button,
      calculations: new Map(Object.entries(record(mSpellCalculations)).map(([key, value]): [string, unknown] => [key.toLowerCase(), value])),
      rows: new Map([...list(DataValues), ...list(mDataValues)].map((value): [string, string] => {
        const row = record(value)
        // Entry 0 is unlearned. Basic abilities have five ranks, ultimates three.
        const ranks = list(row.values ?? row.mValues).slice(1, button === 'R' ? 4 : 6).map(figure)
        return [String(row.name ?? row.mName), new Set(ranks).size === 1 ? ranks[0]! : ranks.join('/')]
      })),
    })
  }
  return spells
}

function rowLines(before?: Map<string, string>, after?: Map<string, string>): string[] {
  if (!before || !after) return []
  return [...new Set([...before.keys(), ...after.keys()])].filter(name => before.get(name) !== after.get(name)).map((name) => {
    const [old, now] = [before.get(name), after.get(name)]
    return old === undefined ? `Value entered: ${code(`${name} ${now}`)}`
      : now === undefined ? `Value left: ${code(`${name} ${old}`)}` : `Value: ${code(`${name} ${old} → ${now}`)}`
  })
}

export interface ChampionInput {
  name: string
  before: Data | null
  after: Data
  differences: Difference[]
  /** Names between quotes in the engine, in lowercase. */
  literals: ReadonlySet<string>
  /** Reviewed calculations the old file no longer matches. */
  replaced?: ReadonlySet<string>
  /** Links to the files. */
  files: string
}

const accepted = (difference: Difference) => difference.accepted ? ', accepted in this file' : ''
const outdated = 'Careful: the old file was replaced after the review, so "before" is not exactly what was reviewed.'

export function championEntries({ name, before, after, differences, literals, replaced, files }: ChampionInput): Entry[] {
  const [old, now] = [before ? spellsOf(before) : undefined, spellsOf(after)]
  const waiting = new Set<string>()
  const entries = differences.map((difference): Entry => {
    const [script = '', id = ''] = difference.key.split('/')
    const [left, right] = [old?.get(script), now.get(script)]
    const used = literals.has(script)
    const read = used && (literals.has(id) || id === 'totaldamage' || id === 'values')
    if (used) waiting.add(script)
    const effect = read ? 'the app refuses the lines and combos that use it until you accept. Fix the rule first if it changed.'
      : used ? 'no rule reads this calculation. The app still refuses the lines that take loose values from this spell until you accept. Check that their rule holds.'
        : 'none, the calculator does not read this spell.'
    return {
      priority: used ? 1 : 4,
      title: `${name} · ${(right ?? left)?.button ?? 'Other'} · ${code(difference.key)} ${difference.state}${accepted(difference)}`,
      lines: [
        `Effect: ${effect}`,
        ...id === 'values' ? [`Values now: ${code([...right?.rows ?? []].map(row => row.join(' ')).join(', '))}`]
          : formulaLines(left?.calculations.get(id), right?.calculations.get(id)),
        ...rowLines(left?.rows, right?.rows), ...replaced?.has(difference.key) ? [outdated] : [], files,
      ],
    }
  })
  if (!before || !old) return entries
  const base = baseLines(before, after)
  if (base.length) entries.push({ priority: 5, title: `${name} · Base stats`, lines: [...base, files] })
  for (const [script, right] of now) {
    const left = old.get(script)
    if (!left || waiting.has(script)) continue
    const moved = [...right.calculations].flatMap(([id, calculation]) => {
      const previous = left.calculations.get(id)
      if (!previous || formula(previous) === formula(calculation) || differences.some(({ key }) => key === `${script}/${id}`)) return []
      return [`${code(id)}: ${code(formula(previous))} → ${code(formula(calculation))}`]
    })
    const lines = [...rowLines(left.rows, right.rows), ...moved]
    if (!lines.length) continue
    const used = literals.has(script)
    entries.push({
      priority: used ? 5 : 4, title: `${name} · ${right.button} · ${code(right.script)} values`,
      lines: [...used ? [] : ['Effect: none, the calculator does not read this spell.'], ...lines, files],
    })
  }
  return entries
}

function baseLines(before: Data, after: Data) {
  const read = (bin: Data) => {
    const root = record(Object.entries(bin).find(([path]) => path.toLowerCase().endsWith('/characterrecords/root'))?.[1])
    const kept = Object.entries(root).filter(([key]) => /^(base(HP|Armor|MR|Damage|MoveSpeed)|attackSpeed|\w+PerLevel|critDamage)/.test(key))
    const mana = Object.entries(record(root.primaryAbilityResource)).filter(([, value]) => 'baseValue' in record(value))
      .map(([key, value]): [string, unknown] => [`mana ${key}`, value])
    return new Map([...kept, ...mana].map(([key, value]): [string, string] => [key, figure(record(value).baseValue ?? value)]))
  }
  return rowLines(read(before), read(after))
}

/** Every value of an item under a readable path. Formulas stay whole and named lists use the names. */
function flatten(value: unknown, path = '', found = new Map<string, string>()) {
  const node = record(value)
  if (String(node.__type).startsWith('GameCalculation')) found.set(path, formula(value))
  else if (Array.isArray(value) && value.some(entry => entry && typeof entry === 'object')) {
    for (const [i, entry] of value.entries()) {
      const { name, mName, mValue, values, mValues, ...rest } = record(entry)
      const label = name ?? mName
      flatten(label == null ? entry : mValue ?? values ?? mValues ?? rest, `${path}.${String(label ?? i)}`, found)
    }
  }
  else if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, entry] of Object.entries(node)) if (key !== '__type') flatten(entry, path ? `${path}.${key}` : key, found)
  }
  else if (value != null) found.set(path, Array.isArray(value) ? value.map(figure).join('/') : figure(value))
  return found
}

export type Kind = 'items' | 'runes' | 'spells'
/** Names the positions of what `fingerprint.ts` hashes. */
function view(kind: Kind, content: unknown, spellFields: readonly string[]): unknown {
  const [first, second, third] = list(content)
  if (kind === 'runes') return { text: first, summary: second }
  if (kind === 'spells') return { text: first, cooldown: second }
  const limits = list(second).map(entry => [String(list(entry)[0]), list(entry)[1] ?? 'no limit'])
  const spells = list(third).map((entry) => {
    const [path, ...values] = list(entry)
    return [String(path).split('/').at(-1), Object.fromEntries(values.map((value, i) => [spellFields[i], value]))]
  })
  return { ...record(first), purchaseLimit: Object.fromEntries(limits), spells: Object.fromEntries(spells) }
}

export interface ContentInput {
  kind: Kind
  names: ReadonlyMap<string, string>
  before: Data | null
  after: Data
  differences: Difference[]
  /** Ids written in our build code. */
  ids: ReadonlySet<string>
  replaced?: ReadonlySet<string>
  spellFields: readonly string[]
  files: string
}

export function contentEntries({ kind, names, before, after, differences, ids, replaced, spellFields, files }: ContentInput): Entry[] {
  const label = { items: 'Item', runes: 'Rune', spells: 'Summoner spell' }[kind]
  return differences.map((difference): Entry => {
    const { key, state } = difference
    const known = kind === 'spells' || ids.has(key)
    const side = (contents: Data | null) => contents && key in contents ? flatten(view(kind, contents[key], spellFields)) : undefined
    const [left, right] = [side(before), side(after)]
    const only = [...(right ?? left) ?? []].map(entry => entry.join(' ')).join('; ')
    return {
      priority: known ? 2 : 3,
      title: `${label} · ${names.get(key) ?? 'no name'} · ${code(key)} ${state}${accepted(difference)}`,
      lines: [
        state === 'gone' ? 'Effect: the app refuses every build that uses it, before and after you accept.'
          : `Effect: the app refuses every build that uses it until you accept. ${known
            ? 'Its numbers are written in our code: correct them first.' : 'Our code has no rule of its own for it.'}`,
        ...left && right ? rowLines(left, right) : [`${right ? 'Now' : 'Before'}: ${code(only || 'nothing readable')}`],
        ...replaced?.has(key) ? [outdated] : [], files,
      ],
    }
  })
}

const sections: [string, Entry['priority'][]][] = [
  ['Needs a decision', [0, 1, 2, 3]],
  ['Not read by the calculator: accepting changes nothing in the app', [4]],
  ['Recalculated by the app without a decision', [5]],
]

/** The report, what needs a decision first. With a limit it says what it left out, at the top and at the end. */
export function assemble(intro: string[], entries: Entry[], limit = Infinity): string {
  const counts = sections.map(([title, levels]) => `- ${title}: **${entries.filter(entry => levels.includes(entry.priority)).length}**`)
  const head = [...intro, '', ...counts, ''].join('\n')
  const blocks = sections.flatMap(([title, levels]) => entries
    .filter(entry => levels.includes(entry.priority))
    .sort((a, b) => a.priority - b.priority)
    .map((entry, i) => `${i ? '' : `\n## ${title}\n`}\n### ${entry.title}\n\n${entry.lines.map(line => `- ${line}`).join('\n')}\n`))
  const whole = head + blocks.join('')
  if (whole.length <= limit) return whole
  const notice = (left: number) => `\n> **Cut: ${left} of ${blocks.length} entries did not fit here.** The whole report is \`report.md\` in the artifact of the run.\n`
  let room = limit - head.length - 2 * notice(blocks.length).length
  let shown = 0
  for (const block of blocks) {
    if (block.length > room) break
    room -= block.length
    shown++
  }
  const cut = notice(blocks.length - shown)
  return head + cut + blocks.slice(0, shown).join('') + cut
}
