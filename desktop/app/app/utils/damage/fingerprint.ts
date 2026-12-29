/**
 * What a person reviewed in the patch files, reduced to short hashes.
 * `scripts/damage-patch.mjs` loads this file with plain Node, so it has no
 * imports and no syntax that types alone cannot erase.
 */
type Data = Record<string, unknown>
export type Prints = Record<string, string>

function record(value: unknown): Data | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Data : undefined
}

/** FNV-1a over JSON with sorted keys. It detects changes. It is not a security hash. */
export function digest(value: unknown): string {
  const text = JSON.stringify(value, (_, part) => {
    const node = record(part)
    return node ? Object.fromEntries(Object.entries(node).sort(([a], [b]) => a < b ? -1 : 1)) : part
  }) ?? ''
  let hash = 0x811C9DC5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return (hash >>> 0).toString(36)
}

// Fields that only choose how the client prints a calculation.
const display = new Set([
  'mDisplayAsPercent', 'mPrecision', 'mSimpleTooltipCalculationDisplay', 'mExpandedTooltipCalculationDisplay',
  'tooltipOnly', 'mIconKey',
])
// Numbers that name something, unlike the values a balance patch moves.
const identifiers = new Set(['mStat', 'mStatFormula', 'mEffectIndex', 'DamageType'])
const references = new Set([
  'mModifiedGameCalculation', 'mSpellCalculationKey', 'mDefaultGameCalculation', 'mConditionalGameCalculation',
])

/** The calculation without its values: part types, stats and cited names. */
export function shape(value: unknown, name = ''): unknown {
  if (typeof value === 'number') return identifiers.has(name) ? value : 'n'
  if (typeof value === 'string') return value.toLowerCase()
  if (Array.isArray(value)) {
    return value.length && value.every(part => typeof part === 'number') ? ['n'] : value.map(part => shape(part))
  }
  const node = record(value)
  if (!node) return value
  return Object.fromEntries(Object.entries(node)
    // The files omit a stat of zero and a false flag as often as they write them.
    .filter(([key, part]) => !display.has(key) && part !== false && !(identifiers.has(key) && part === 0))
    .map(([key, part]) => [key, shape(part, key)]))
}

function cited(value: unknown, found: Set<string>) {
  if (Array.isArray(value)) for (const part of value) cited(part, found)
  for (const [key, part] of Object.entries(record(value) ?? {})) {
    if (references.has(key) && typeof part === 'string') found.add(part.toLowerCase())
    else cited(part, found)
  }
}

// Spells we take effects from that hold no calculation, or none that we read. Their value names are the
// only structure they have.
const valuesOnly = new Set([
  'elisespidereinitial', 'elisespiderw', 'jayceaccelerationgate', 'takedown',
  'aatroxr', 'camiller', 'dariusaxegrabcone', 'ezrealpassive', 'fiorae', 'fiorar', 'garenr',
  'highlander', 'kalistaw', 'karthuswallofpain', 'nocturnep', 'nocturneshroudofdarkness', 'olaffrenziedstrikes',
  'olafragnarok', 'ryzer', 'tristanaq', 'trundledesecrate', 'twitchfullautomatic', 'undyingrage',
  'vayneinquisition', 'viegoe', 'warwickw', 'xayahw',
  'yonee', 'zedw',
])

/** The named values of a spell, e.g. `['BaseDamage', [0, 20, 45]]`. */
export function spellRows(spell: unknown): [string, unknown][] {
  const { DataValues, mDataValues } = record(spell) ?? {}
  return [DataValues, mDataValues].flatMap(list => Array.isArray(list) ? list : []).map((row) => {
    const { name, mName, values, mValues } = record(row) ?? {}
    return [String(name ?? mName), values ?? mValues ?? null]
  })
}

/** Every calculation of one champion file, as `script/calculation`. Values may change freely. */
export function championPrints(bin: Data): Prints {
  const prints: Prints = {}
  for (const entry of Object.values(bin)) {
    const { mScriptName, mSpell } = record(entry) ?? {}
    if (typeof mScriptName === 'string' && valuesOnly.has(mScriptName.toLowerCase()))
      prints[`${mScriptName.toLowerCase()}/values`] = digest(spellRows(mSpell).map(([name]) => name.toLowerCase()).sort())
    const calculations = record(record(mSpell)?.mSpellCalculations)
    if (typeof mScriptName !== 'string' || !calculations) continue
    const byName = new Map(Object.entries(calculations).map(([key, value]) => [key.toLowerCase(), value]))
    for (const name of byName.keys()) {
      // A change inside a cited calculation also changes the ones that cite it.
      const reached = new Set([name])
      for (const id of reached) cited(byName.get(id), reached)
      prints[`${mScriptName.toLowerCase()}/${name}`] = digest([
        name, ...[...reached].sort().map(id => [id, shape(byName.get(id))]),
      ])
    }
  }
  return prints
}

// Art, sound, texts, shop layout and the numbers of other game modes.
const cosmetic = new Set([
  'mDisplayName', 'mItemDataClient', 'mVFXResourceResolver', 'mItemAdviceAttributes', 'RecommendationTags',
  'ShopOrderPriority', 'DataValuesModeOverride', 'itemVOGroup', 'epicness', 'SecondaryEpicness', 'mCategories',
  'mItemCalloutSpectator', 'mItemCalloutPlayer', 'mDeathRecapName', 'ShowCooldownVfxToAllies', 'ShowCooldownInPings',
  'LastMajorChangeMajorPatchVersion', 'LastMajorChangeMinorPatchVersion', 'mDisabledDescriptionOverride',
])
export const spellFields = [
  'cooldownTime', 'mEffectAmount', 'DataValues', 'mDataValues', 'mSpellCalculations', 'mCoefficient',
  'mMaxAmmo', 'mAmmoRechargeTime',
]

type Contents = Record<string, unknown>
function digests(contents: Contents): Prints {
  return Object.fromEntries(Object.entries(contents).map(([id, content]) => [id, digest(content)]))
}

/** What the print of each item covers. The patch report shows these contents side by side. */
export function itemContents(file: Data): Contents {
  const spells = new Map<string, unknown[]>()
  for (const [path, entry] of Object.entries(file)) {
    const id = /^Items\/(\d+)\/Spells\//.exec(path)?.[1]
    const spell = record(record(entry)?.mSpell)
    if (id && spell) spells.set(id, [...spells.get(id) ?? [], [path, ...spellFields.map(key => spell[key] ?? null)]])
  }
  const contents: Contents = {}
  for (const entry of Object.values(file)) {
    const item = record(entry)
    if (!item || item.__type !== 'ItemData') continue
    const { itemID: id, mItemGroups: links } = item
    // Longer numbers are the copies used by other modes.
    if (typeof id !== 'number' || id >= 10000) continue
    const groups = Array.isArray(links) ? links.map(String) : []
    contents[id] = [
      Object.fromEntries(Object.entries(item).filter(([key]) => !cosmetic.has(key))),
      groups.map(path => [path, record(file[path])?.mMaxGroupOwnable ?? null]),
      (spells.get(String(id)) ?? []).sort((a, b) => String(a) < String(b) ? -1 : 1),
    ]
  }
  return contents
}

/** Items keep their effect values in our code, so any value or structure change counts. */
export function itemPrints(file: Data): Prints {
  return digests(itemContents(file))
}

const plain = (text: unknown) => String(text ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()

function rows(list: unknown): Data[] {
  return Array.isArray(list) ? list.filter(row => typeof record(row)?.id === 'number') : []
}

/** Runes publish their numbers in the default (en_US) text of perks.json. */
export function runeContents(perks: unknown): Contents {
  return Object.fromEntries(rows(perks).map(({ id, longDesc, shortDesc }) =>
    [String(id), [plain(longDesc), plain(shortDesc)]]))
}

export function runePrints(perks: unknown): Prints {
  return digests(runeContents(perks))
}

/** summoner-spells.json carries the cooldown and the text, not the damage. */
export function spellContents(spells: unknown): Contents {
  return Object.fromEntries(rows(spells).map(({ id, description, cooldown }) =>
    [String(id), [plain(description), cooldown ?? null]]))
}

export function spellPrints(spells: unknown): Prints {
  return digests(spellContents(spells))
}
