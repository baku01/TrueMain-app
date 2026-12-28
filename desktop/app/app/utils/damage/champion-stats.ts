import type { ChampionNumbers } from './types'
import { numeric, refuse } from './errors'

// CommunityDragon 16.24, CharacterRecords/Root. Data Dragon 16.24.1 lists zero
// AD growth for every champion, so its fields only name and cross-check these.
const keys = {
  hp: 'baseHPModifiable',
  hpperlevel: 'hpPerLevelModifiable',
  armor: 'baseArmorModifiable',
  armorperlevel: 'armorPerLevelModifiable',
  spellblock: 'baseMR',
  spellblockperlevel: 'mrPerLevel',
  attackdamage: 'baseDamageModifiable',
  attackdamageperlevel: 'damagePerLevelModifiable',
  attackspeed: 'attackSpeedModifiable',
  attackspeedperlevel: 'attackSpeedPerLevelModifiable',
  attackspeedratio: 'attackSpeedRatioModifiable',
  movespeed: 'baseMoveSpeedModifiable',
  critdamage: 'critDamageMultiplier',
  // Slots of primaryAbilityResource, whose names are still hashed.
  mp: '{726ee5cd}',
  mpperlevel: '{6216bf7b}',
  // Per second, where Data Dragon writes the same amount per 5 seconds.
  mpregen: '{c4ab3550}',
  mpregenperlevel: '{3a509002}',
}
export type ChampionStat = keyof typeof keys

/** Levels gained, on the curve every growing stat follows. */
export function growth(level: number): number {
  if (!Number.isInteger(level) || level < 1 || level > 18) refuse('level')
  return (level - 1) * (0.7025 + 0.0175 * (level - 1))
}

/** The files store 32-bit floats: 1.55 arrives as 1.5499999523162842. */
export function decimal(value: number) {
  const short = Number(value.toPrecision(7))
  return Math.fround(short) === value ? short : value
}

function root({ bin }: ChampionNumbers) {
  if (!bin) refuse('data')
  const roots = Object.entries(bin).filter(([path]) => path.toLowerCase().endsWith('/characterrecords/root'))
  if (roots.length > 1) refuse('ambiguous')
  return roots[0]?.[1] as Record<string, unknown> | undefined
}

/** The shop's own split of the roster. A champion of two forms is listed under both and stays undefined. */
export function isMelee(numbers: ChampionNumbers): boolean | undefined {
  const kinds = root(numbers)?.purchaseIdentities
  if (!Array.isArray(kinds) || kinds.includes('Melee') === kinds.includes('Ranged')) return undefined
  return kinds.includes('Melee')
}

/** One base or growth value of the champion file. An absent or contradicted value is refused, never zero. */
export function championStat(numbers: ChampionNumbers, name: ChampionStat): number {
  const { stats } = numbers
  let record = root(numbers)
  if (!record) refuse('stats')
  // https://wiki.leagueoflegends.com/en-us/Thresh: his armor does not grow with levels.
  if (name === 'armorperlevel' && record.mCharacterName === 'Thresh' && !(keys.armorperlevel in record)) return 0
  if (name.startsWith('mp')) {
    record = record.primaryAbilityResource as Record<string, unknown> | undefined
    // Type 0 is mana. Energy and the other bars have no mana to report.
    if (!record || record.arType !== 0) refuse('stats')
  }
  const field = record[keys[name]] as number | { baseValue?: unknown } | undefined
  const value = decimal(numeric(typeof field === 'object' ? field?.baseValue : field, 'stats'))
  if (value === 0 && stats[name]) refuse('stats')
  return value
}

/** Whether the record has the field at all. */
export function hasStat(numbers: ChampionNumbers, name: ChampionStat) {
  return root(numbers)?.[keys[name]] != null
}

/** 0 is mana, 1 is energy. Undefined: the champion has no bar to spend. */
export function resourceType(numbers: ChampionNumbers): unknown {
  const bar = root(numbers)?.primaryAbilityResource as Record<string, unknown> | undefined
  return bar?.arType
}

/** Script behind Q, W, E or R. */
export function spellScript(numbers: ChampionNumbers, slot: number): string {
  const names = root(numbers)?.spellNames
  const path: unknown = Array.isArray(names) ? names[slot] : undefined
  return typeof path === 'string' && path ? path.split('/').pop()! : refuse('data')
}

/** https://wiki.leagueoflegends.com/en-us/Attack_speed#Windup */
export function attackWindup(numbers: ChampionNumbers, speed: number): number {
  const slot = root(numbers)?.basicAttack as Record<string, unknown> | undefined
  if (!slot) refuse('data')
  const read = (name: string, absent: number) => decimal(numeric(slot[name] ?? absent, 'data'))
  const own = slot.mAttackCastTime != null || slot.mAttackTotalTime != null
  const share = own
    ? read('mAttackCastTime', Number.NaN) / read('mAttackTotalTime', Number.NaN)
    : 0.3 + read('mAttackDelayCastOffsetPercent', 0)
  if (!(share > 0 && share < 1) || speed <= 0) refuse('data')
  const base = share / championStat(numbers, 'attackspeed')
  return base + read('mAttackDelayCastOffsetPercentAttackSpeedRatio', 1) * (share / speed - base)
}
