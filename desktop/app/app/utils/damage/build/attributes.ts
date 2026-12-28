import type { BuildContext, ChampionNumbers, CombatStats } from '../types'
import type { DamageShop, ItemStats } from './shop'
import { numeric, positive, refuse } from '../errors'
import { enabled, runeStats, stacks } from './runes'

export type BuildRoster = Record<number, ChampionNumbers>

function attackRatio(numbers?: ChampionNumbers) {
  const root = Object.entries(numbers?.bin ?? {}).find(([key]) =>
    key.toLowerCase().endsWith('/characterrecords/root'))?.[1] as {
    attackSpeedRatioModifiable?: { baseValue?: number }
  } | undefined
  return root?.attackSpeedRatioModifiable?.baseValue ?? numbers?.stats.attackspeedratio
}

// https://wiki.leagueoflegends.com/en-us/Adaptive_force
// Compare item stats before the force itself, including Magical Opus.
export function adaptive(ad: number, ap: number, context: BuildContext) {
  if (ad !== ap) return ad > ap ? 'physical' : 'magic'
  const choice = context.build.conditions?.adaptive
  if (choice === 'physical' || choice === 'magic') return choice
  return refuse('variant')
}

// 16.24.1 item.json and perks.json. The champion adds spell bonuses and
// applies the movement caps. Omit BOTH fields if a moving bonus is unresolved,
// and give what does not come and go in a fight as the standing speed.
function movementStats({ build }: BuildContext, shop: DamageShop, flat: number, percent: number): {
  moveSpeedFlat?: number
  moveSpeedPercent?: number
  standingSpeed?: { flat: number, percent: number }
} {
  let moving = false
  for (const { id, stacks } of build.items) {
    if (id === 3041 && (stacks ?? 0) >= 10) percent += 0.1
    moving ||= [1102, 2524, 3044, 3071, 3073, 3078, 3095, 3142, 3742, 3876, 4401, 4629, 4646, 6631].includes(id)
  }
  for (const { id, active } of build.runes) {
    // Celerity raises every other bonus: nothing stands without it.
    if (id === 8234) return {}
    if (id === 5010) percent += 0.025
    if (id === 8304 && build.items.some(i => shop.get(i.id)?.boots)) flat += 10
    moving ||= (id === 8232 && active !== false) || [8021, 8105, 8230, 8275, 8410].includes(id)
  }
  return moving ? { standingSpeed: { flat, percent } } : { moveSpeedFlat: flat, moveSpeedPercent: percent }
}

function addStats(total: ItemStats, stats: ItemStats) {
  for (const key of Object.keys(stats) as (keyof ItemStats)[]) {
    const value = stats[key]!
    const before = total[key] ?? 0
    // https://wiki.leagueoflegends.com/en-us/Armor_penetration and Magic_penetration
    total[key] = key.endsWith('PenPercent') ? before + (1 - before) * value : before + value
  }
}

// Numeric rules below refer to the named Rift entries under
// https://wiki.leagueoflegends.com/en-us/ for 16.24. Inventory order
// never controls conversion order. No combat state lives in the snapshot.
export function attributes(context: BuildContext, shop: DamageShop, roster: BuildRoster) {
  const { base, build, side, championId, level } = context
  const champion = championId == null ? undefined : roster[championId]
  const conditions = build.conditions ?? {}
  const total: ItemStats = {}
  const owns = (id: number) => build.items.some(item => item.id === id)
  for (const item of build.items) {
    const stats = shop.get(item.id)?.stats
    if (!stats) refuse('stats')
    addStats(total, stats)
    // Ionian Boots of Lucidity: Ionian Insight is outside the stats block.
    if (item.id === 3158 && stats.summonerHaste == null) addStats(total, { summonerHaste: 10 })
  }
  if (owns(3083)) { // Warmog's Armor, HPAmp over the health of the items
    // Whether health that a passive grants counts as item health is not in the file.
    if (owns(3119) || owns(6657)) refuse('effect')
    const itemHealth = build.items.reduce((sum, item) => sum + (shop.get(item.id)!.stats!.health ?? 0), 0)
    addStats(total, { health: 0.12 * itemHealth })
  }
  // Garen E reads only permanent item AS, before any shard or rune bonus.
  const itemAttackSpeed = total.speedRatio ?? 0
  const { force, conditioning, overgrowth } = runeStats(context, total, shop)
  for (const { id, stacks: count, active } of build.items) {
    switch (id) {
      case 1082: addStats(total, { abilityPower: stacks(count, 10) * 4 }); break // Dark Seal
      case 3041: addStats(total, { abilityPower: stacks(count, 25) * 5 }); break // Mejai's Soulstealer
      case 6657: { // Rod of Ages, level already reflects Timeless
        const n = stacks(count, 10)
        addStats(total, { health: n * 10, mana: n * 30, abilityPower: n * 3 })
        break
      }
      case 2526: case 3003: case 3004: case 3070: case 3119: // Manaflow, count is earned mana
        // Tear itself can hold 360. Its upgrades transform at that threshold.
        addStats(total, { mana: stacks(count, id === 3070 ? 360 : 359) })
        break
      case 3053: // Sterak's Gage
        addStats(total, { attackDamage: base.attackDamage * 0.5 })
        break
      case 6697: // Hubris, Eminence
        if (side === 'attacker' && enabled(active)) {
          const n = stacks(count)
          if (!n || typeof conditions.melee !== 'boolean') refuse('variant')
          // Items/6697: melee 15 + 3 per statue, ranged multiplier 0.667.
          addStats(total, { attackDamage: (15 + 3 * n) * (conditions.melee ? 1 : 0.667) })
        }
        break
    }
  }

  // Adaptive_force#Bonus_stats_granted_by_passive_effects: Awe and
  // Riftmaker's health conversion do not choose the adaptive stat.
  const itemAd = total.attackDamage ?? 0
  const eligibleAp = total.abilityPower ?? 0
  const mana = total.mana ?? 0
  if (owns(3003)) addStats(total, { abilityPower: mana * 0.01 }) // Archangel's Staff
  if (owns(3119)) addStats(total, { health: mana * 0.15 }) // Winter's Approach
  if (owns(3004)) { // Manamune
    const mp = conditions.baseMana
    if (numeric(mp, 'stats') < 0) refuse('stats')
    addStats(total, { attackDamage: (Number(mp) + mana) * 0.02 })
  }
  if (overgrowth) addStats(total, { health: (base.health + (total.health ?? 0)) * 0.035 })
  if (conditioning) {
    addStats(total, { armor: 8, magicResist: 8 })
    addStats(total, {
      armor: (base.armor + total.armor!) * 0.03,
      magicResist: (base.magicResist + total.magicResist!) * 0.03,
    })
  }
  if (owns(4633)) addStats(total, { abilityPower: (total.health ?? 0) * 0.02 }) // Riftmaker
  const opus = owns(3089) ? 0.3 : 0 // Rabadon's Deathcap
  // Overlord's Bloodmail: Tyranny and Retribution do choose it. Their health
  // includes Riftmaker's and Winter's Approach's.
  const overlord = side === 'attacker' && owns(2501)
  // Feast adds its health after this snapshot.
  if (overlord && championId === 31 && conditions.feastStacks) refuse('effect')
  const tyranny = overlord ? (total.health ?? 0) * 0.025 : 0 // HPToADPercentage
  // Retribution gives all of MissingHealthAD at 30% health or less and nothing
  // at full health. The curve between them is not in the file.
  const health = conditions.attackerHealthFraction
  const wounded = overlord && health != null && health !== 1
  if (wounded) {
    if (numeric(health, 'stats') <= 0 || Number(health) > 0.3) refuse('variant')
    // These add attack damage during the line or with their passive, after this snapshot.
    if ([2, 23, 29, 40, 48, 56, 67, 92, 120, 202, 266].includes(championId ?? 0)) refuse('effect')
  }
  // Retribution reads all the attack damage, a force already in the total included.
  const retribution = () => wounded ? (base.attackDamage + (total.attackDamage ?? 0) + tyranny) * 0.1 : 0
  const eligibleAd = itemAd + tyranny + retribution()
  // What picks the side of adaptive force, also for the force a fight adds later.
  const eligible = { ad: eligibleAd, ap: eligibleAp + opus * (total.abilityPower ?? 0) }
  if (force && side === 'attacker') {
    if (adaptive(eligible.ad, eligible.ap, context) === 'physical') addStats(total, { attackDamage: force * 0.6 })
    else addStats(total, { abilityPower: force })
  }
  if (opus) total.abilityPower = (total.abilityPower ?? 0) * (1 + opus)
  // The force is already in the total when it went to attack damage.
  if (overlord) addStats(total, { attackDamage: tyranny + retribution() })

  if (side === 'attacker' && owns(2517)) { // Endless Hunger, HasteFromADMelee and HasteFromADRanged
    if (typeof conditions.melee !== 'boolean') refuse('variant')
    addStats(total, { abilityHaste: 5 + (total.attackDamage ?? 0) * (conditions.melee ? 0.13 : 0.1) })
  }

  // Ryze's passive changes total mana before Manamune's AD conversion.
  if (side === 'attacker' && championId === 13 && owns(3004) && total.abilityPower) refuse('effect')

  const { speedRatio, moveSpeedFlat, moveSpeedPercent, itemHaste, summonerHaste, mana: bonusMana, ...combat } = total
  const bonus: Partial<CombatStats> = combat
  if (speedRatio && side === 'attacker') {
    // https://wiki.leagueoflegends.com/en-us/Attack_speed
    // Jhin's file gives a ratio of 0 because Whisper fixes his attack speed. His passive
    // turns bonus speed into attack damage, measured against his base attack speed.
    const ratio = positive(championId === 202 ? base.attackSpeed
      : attackRatio(champion) ?? conditions.attackSpeedRatio, 'stats')
    const speed = base.attackSpeed + speedRatio * ratio
    if (speed > 3) refuse('attack') // champion-specific caps
    bonus.attackSpeed = speedRatio * ratio
  }
  if (!Number.isInteger(level) || level < 1 || level > 18) refuse('level')
  const movement = movementStats(context, shop, moveSpeedFlat ?? 0, moveSpeedPercent ?? 0)
  return { bonus, eligible, retribution: wounded ? 0.1 : 0, itemHaste: itemHaste ?? 0, summonerHaste: summonerHaste ?? 0, bonusMana, itemAttackSpeed, ...movement }
}
