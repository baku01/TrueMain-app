import type { ChampionNumbers, CombatStats, DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { decimal } from '../champion-stats'
import { after, before } from '../clock'
import { numeric, refuse } from '../errors'
import { spellRecord, valueAt } from '../formula'
import { noCrit, premise } from './impacts'
import { attack, count, hit, utility } from './rule'

/**
 * Way of the Wanderer and Way of the Hunter change every critical strike stat,
 * so they belong to the stats and not to a rule. Call it on the sum of items,
 * runes and momentary bonuses, before the chance is capped at 1.
 * https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Way_of_the_Wanderer
 */
export function swordCrit(stats: CombatStats, numbers: ChampionNumbers, champion: 'Yasuo' | 'Yone') {
  const read = (name: string) => valueAt(numbers, `${champion}Passive`, name, 1)
  const chance = stats.critChance * (1 + read('CritChanceMultiplier'))
  // The file counts the attack damage per 100% of excess chance.
  stats.attackDamage += Math.max(0, chance - 1) * read(`${champion}CritToAD`)
  stats.critChance = Math.min(1, chance)
  stats.critDamage *= read('CritDamageMod')
}

/** Both Q abilities are basic damage on their first target, with a critical AD part. */
function steel(c: Cast, script: string, name: string): DamageHit {
  const chance = c.crit === 'always' ? 1 : c.crit === 'never' ? 0 : c.stats.critChance
  const normal = c.spell(script, name)
  const critical = chance ? c.spell(script, 'TotalDamageCrit') : normal
  return { ...hit('physical', normal + chance * (critical - normal)), attack: true, canCrit: true }
}

// Last Breath lets critical strikes alone ignore bonus armor, which no hit can say.
// Without any, the ordinary critical strike is already right.
function breathless(c: Cast) {
  if (before(c.time, c.counters.breathUntil ?? 0) && c.target.armor !== c.targetBase.armor) noCrit(c)
}

// CDragon 16.24, champion 157. Gathering Storm changes the reach and control of Q, not its damage.
export const yasuo: Kit = {
  AA: (c) => {
    breathless(c)
    return attack(c)
  },
  Q: (c) => {
    breathless(c)
    return [steel(c, 'YasuoQ1Wrapper', 'TotalDamage')]
  },
  W: utility,
  E: (c) => {
    const script = 'YasuoE'
    if (before(c.time, c.counters.sweepLock ?? 0)) refuse('timing')
    c.counters.sweepLock = after(c.time, c.value(script, 'PerTargetCooldown'))
    // One target cannot be dashed through again before the stacks end, so they come from others.
    const stacks = count(c.conditions.dashStacks ?? 0, 0, c.value(script, 'MaxStacks'))
    premise(c, `E stacks from other targets: ${stacks}`, `Cargas do E vindas de outros alvos: ${stacks}`)
    const extra = stacks ? stacks * c.spell(script, 'BonusDamagePerStack') : 0
    return [hit('magic', c.spell(script, 'TotalDamage') + extra)]
  },
  R: (c) => {
    premise(c, 'R cast on an airborne target', 'R usado em alvo no ar')
    c.counters.breathUntil = after(c.time, c.value('YasuoR', 'RBuffDuration'))
    return [hit('physical', c.spell('YasuoR', 'Damage'))]
  },
}

function halves(c: Cast, amount: number): DamageHit[] {
  const magic = amount * c.value('YonePassive', 'MagicDamageSplit', 1)
  return [hit('physical', amount - magic), hit('magic', magic)]
}

// Physical Spellblade items: half of their damage turns magic on the Azakana Sword.
const spellblades = new Set(['3057', '3078', '3508', '3877', '6662'])

// CDragon 16.24, champion 777.
export const yone: Kit = {
  checkImpact(event, counters) {
    if (event.type === 'physical' && event.time === counters.azakanaAt && spellblades.has(event.source)) refuse('effect')
  },
  AA: (c) => {
    const swings = c.counters.swords ?? 0
    c.counters.swords = swings + 1
    premise(c, 'First attack with the Steel Sword', 'Primeiro ataque com a espada de aço')
    const normal = attack(c)[0]!
    if (swings % 2 === 0) return [normal]
    c.counters.azakanaAt = c.time
    const [physical, magic] = halves(c, normal.amount)
    // Both halves are one attack: only the first counts as a contact.
    return [{ ...normal, amount: physical!.amount }, { ...magic!, source: 'P', canCrit: true, tag: 'basic' }]
  },
  Q: (c) => {
    // On-hit damage follows the sword of the last attack.
    if (c.counters.swords && c.counters.swords % 2 === 0) c.counters.azakanaAt = c.time
    return [steel(c, 'YoneQ', 'QDamage')]
  },
  W: (c) => {
    const share = c.value('YoneW', 'MaxHealthDamage')
    return halves(c, c.value('YoneW', 'BaseDamage') + share * c.target.health)
  },
  // Spirit Form stores a share of attack and ability damage and repeats it as true damage on the way back.
  // https://wiki.leagueoflegends.com/en-us/Template:Data_Yone/Soul_Unbound
  E: (c) => {
    if (before(c.time, c.counters.spiritUntil ?? 0)) {
      c.counters.spiritUntil = 0
      c.amend({ charge: 'soulUnbound', delay: 0 })
      return []
    }
    const script = 'YoneE'
    const wait = c.value(script, 'ReturnTimer')
    c.counters.spiritUntil = after(c.time, wait)
    c.counters.spiritShare = c.value(script, 'DeathmarkPercent')
    // Casting it puts the Steel Sword back in front.
    c.counters.swords = 0
    premise(c, `Spirit Form ends on the second E or after ${wait} s`,
      `A forma espiritual acaba no segundo E ou após ${wait} s`)
    return [{ ...hit('true', 0), delay: wait, charge: 'soulUnbound' }]
  },
  // `absorbed` is sealed, so it is read only when something is stored.
  afterImpact(outcome) {
    const { time, counters, source, type, damage } = outcome
    if (type === 'true' || !before(time, counters.spiritUntil ?? 0)) return
    // Items, runes and summoner spells store nothing. Dead Man's Plate counts as the champion's own.
    if (source !== '3742' && (/^\d+$/.test(source) || source === 'D' || source === 'F')) return
    // Damage taken by a shield is not stored.
    const add = counters.spiritShare! * (damage - outcome.absorbed)
    if (add > 0) return { amend: [{ charge: 'soulUnbound', add }] }
  },
  R: (c) => {
    const half = c.spell('YoneR', 'TooltipDamage')
    return [hit('physical', half), hit('magic', half)]
  },
}

/** Ionian Fervor stacks right now. A fresh line may state the ones already held. */
function held(c: Cast) {
  const max = c.value('IreliaPassive', 'MaxStacks', 1)
  if (c.counters.fervor == null) {
    c.counters.fervor = count(c.conditions.fervor ?? 0, 0, max)
    c.counters.fervorUntil = after(0, c.value('IreliaPassive', 'BuffDuration', 1))
  }
  return before(c.time, c.counters.fervorUntil!) ? c.counters.fervor! : 0
}

/** Abilities add a stack, attacks only refresh them. */
function fervor(c: Cast, gain: number) {
  const script = 'IreliaPassive'
  const stacks = Math.min(c.value(script, 'MaxStacks', 1), held(c) + gain)
  const until = after(c.time, c.value(script, 'BuffDuration', 1))
  c.counters.fervor = stacks
  c.counters.fervorUntil = until
  c.counters.kitSpeed = stacks * c.spell(script, 'SingleStackAS', 1) / 100
  c.counters.kitSpeedUntil = until
}

type Calculations = { mSpellCalculations?: { OnHitBonus?: { mFormulaParts?: { mCoefficient?: unknown }[] } } }

/** Its level part has a hashed type, so the values are read by name. The page gives 10 to 61. */
function ionianOnHit(c: Cast): DamageHit {
  const script = 'IreliaPassive'
  const record = spellRecord(c.numbers, script) as Calculations
  const ratio = decimal(numeric(record.mSpellCalculations?.OnHitBonus?.mFormulaParts?.[1]?.mCoefficient, 'formula'))
  const flat = c.value(script, 'OnHitBaseDamage', 1) + c.value(script, 'OnHitPerLevel', 1) * (c.level - 1)
  return { ...hit('magic', flat + ratio * (c.stats.attackDamage - c.base.attackDamage), 'P'), tag: 'proc' }
}

function ability(c: Cast, hits: DamageHit[]) {
  fervor(c, 1)
  return hits
}

// CDragon 16.24, champion 39.
export const irelia: Kit = {
  AA: (c) => {
    const stacks = held(c)
    const hits = attack(c)
    if (!stacks) return hits
    if (stacks === c.value('IreliaPassive', 'MaxStacks', 1)) hits.push(ionianOnHit(c))
    fervor(c, 0)
    return hits
  },
  Q: (c) => {
    const stacks = held(c)
    const max = c.value('IreliaPassive', 'MaxStacks', 1)
    const strike = { ...hit('physical', c.spell('IreliaQ', 'ChampionDamage')), onHit: true }
    const hits: DamageHit[] = [{ ...strike, tag: 'both' }]
    if (stacks === max) hits.push(ionianOnHit(c))
    else if (stacks === max - 1) {
      premise(c, 'The hit that grants the last stack has no bonus yet', 'O golpe que dá a última carga ainda não tem o bônus')
    }
    return ability(c, hits)
  },
  W: (c) => {
    const full = c.conditions.charged === true
    if (full) premise(c, 'W released fully charged', 'W liberado com carga completa')
    else premise(c, 'W released without charging', 'W liberado sem carregar')
    return ability(c, [hit('physical', c.spell('IreliaW', full ? 'MaxDamageCalc' : 'MinDamageCalc'))])
  },
  E: c => ability(c, [hit('magic', c.spell('IreliaE', 'TotalDamage'))]),
  R: (c) => {
    const hits = [hit('magic', c.spell('IreliaR', 'MissileDamage'))]
    if (c.conditions.wall === true) {
      premise(c, 'Target walks through the R blades at once', 'Alvo atravessa as lâminas do R na hora')
      hits.push(hit('magic', c.spell('IreliaR', 'ZoneDamage')))
    }
    else premise(c, 'Target does not cross the R blades', 'Alvo não atravessa as lâminas do R')
    return ability(c, hits)
  },
}
