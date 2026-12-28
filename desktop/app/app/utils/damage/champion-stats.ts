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
}
export type ChampionStat = keyof typeof keys

/** The files store 32-bit floats: 1.55 arrives as 1.5499999523162842. */
function decimal(value: number) {
  const short = Number(value.toPrecision(7))
  return Math.fround(short) === value ? short : value
}

/** One base or growth value of the champion file. An absent or contradicted value is refused, never zero. */
export function championStat({ bin, stats }: ChampionNumbers, name: ChampionStat): number {
  if (!bin) refuse('data')
  const roots = Object.entries(bin).filter(([path]) => path.toLowerCase().endsWith('/characterrecords/root'))
  if (roots.length > 1) refuse('ambiguous')
  let record = roots[0]?.[1] as Record<string, unknown> | undefined
  if (!record) refuse('stats')
  // https://wiki.leagueoflegends.com/en-us/Thresh: his armor does not grow with levels.
  if (name === 'armorperlevel' && record.mCharacterName === 'Thresh' && !(keys.armorperlevel in record)) return 0
  if (name === 'mp' || name === 'mpperlevel') {
    record = record.primaryAbilityResource as Record<string, unknown> | undefined
    // Type 0 is mana. Energy and the other bars have no mana to report.
    if (!record || record.arType !== 0) refuse('stats')
  }
  const field = record[keys[name]] as number | { baseValue?: unknown } | undefined
  const value = decimal(numeric(typeof field === 'object' ? field?.baseValue : field, 'stats'))
  if (value === 0 && stats[name]) refuse('stats')
  return value
}
