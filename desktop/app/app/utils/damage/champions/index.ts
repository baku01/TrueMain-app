import type { CombatStats, DamageAttacker, ChampionNumbers } from '../types'
import type { PassiveContext } from './passives'
import type { Kit } from './rule'
import { championStat } from '../champion-stats'
import { positive, refuse } from '../errors'
import { valueAt } from '../formula'
import { batch01 } from './batch01'
import { batch02 } from './batch02'
import { khazix, talon, zed } from './batch03-assassins'
import { akali, diana, dianaPassive, fizz } from './batch03-assassins-ap'
import { ekko, katarina } from './batch03-assassins-rest'
import { batch03Fighters } from './batch03-fighters'
import { anivia, cassiopeia, crimsonPact, malzahar, vladimir } from './batch03-mages'
import { deathsGrasp, livingForge, mordekaiser, ornn, sion, volibear } from './batch03-tanks'
import { aatrox, riven } from './batch04-fighters'
import { camille, fiora } from './batch04-fighters-duelists'
import { jarvaniv, pantheon, warwick, xinzhao } from './batch04-fighters-lancers'
import { draven, kaisa, xayah } from './batch04-marksmen'
import { jhin } from './batch04-marksmen-jhin'
import { kalista, samira } from './batch04-marksmen-rest'
import { kogmaw, kogmawPassive, twitch } from './batch04-marksmen-venom'
import { leblanc, lissandra } from './batch05-mages'
import { aurora, zyra } from './batch05-mages-bloom'
import { galio, swain } from './batch05-mages-channel'
import { gragas, taliyah } from './batch05-mages-ground'
import { masteryi, tryndamere } from './batch05-skirmishers'
import { gwen, viego } from './batch05-skirmishers-blade'
import { hecarim, olaf } from './batch05-skirmishers-brute'
import { nocturne, trundle } from './batch05-skirmishers-night'
import { chogath, darius, garen, nasus, teemo } from './fighters'
import { forms } from './forms'
import { ahri, annie, brand, lux, morgana, ziggs } from './mages'
import { ashe, ezreal, missFortune, vayne } from './marksmen'
import { berserkerRage, bloodlust, shroud, warpath } from './passives'
import { count } from './rule'
import { soulFurnace } from './starting'

export const kits: Record<number, Kit> = {
  1: annie, 17: teemo, 21: missFortune, 22: ashe, 25: morgana, 31: chogath,
  63: brand, 67: vayne, 75: nasus, 81: ezreal, 86: garen,
  // Keep one entry per champion in the roster. Each line selects its actual kit by form.
  ...Object.fromEntries(Object.entries(forms).map(([id, set]) => [id, set.kits[0]])),
  99: lux, 103: ahri, 115: ziggs, 122: darius,
  ...batch01,
  ...batch02,
  ...batch03Fighters,
  8: vladimir, 34: anivia, 55: katarina, 69: cassiopeia, 84: akali, 90: malzahar,
  91: talon, 105: fizz, 121: khazix, 131: diana, 238: zed, 245: ekko,
  14: sion, 82: mordekaiser, 106: volibear, 516: ornn,
  5: xinzhao, 19: warwick, 59: jarvaniv, 80: pantheon, 92: riven, 114: fiora, 164: camille, 266: aatrox,
  29: twitch, 96: kogmaw, 119: draven, 145: kaisa, 202: jhin, 360: samira, 429: kalista, 498: xayah,
  2: olaf, 11: masteryi, 23: tryndamere, 48: trundle, 56: nocturne, 120: hecarim, 234: viego, 887: gwen,
  3: galio, 7: leblanc, 50: swain, 79: gragas, 127: lissandra, 143: zyra, 163: taliyah, 893: aurora,
}

/** Learned passives apply to all hits, even if their corresponding button isn't in the sequence. */
export function applyPassives(
  stats: CombatStats, attacker: DamageAttacker, numbers: ChampionNumbers, base: CombatStats, context: PassiveContext,
) {
  if (attacker.championId === 2) berserkerRage(stats, attacker, numbers, base, context)
  if (attacker.championId === 8) crimsonPact(stats, base, numbers, attacker.items)
  if (attacker.championId === 14) soulFurnace(stats, attacker)
  if (attacker.championId === 23) bloodlust(stats, attacker, numbers, context)
  if (attacker.championId === 56) shroud(stats, attacker, numbers)
  if (attacker.championId === 82) deathsGrasp(stats, attacker.ranks, numbers)
  if (attacker.championId === 96) kogmawPassive(stats, attacker, numbers)
  if (attacker.championId === 120) warpath(stats, attacker, numbers, base, context)
  if (attacker.championId === 131) dianaPassive(stats, attacker, numbers)
  if (attacker.championId === 516) livingForge(stats, base, numbers)
  if (attacker.championId === 4 && attacker.ranks.E) {
    const ratio = positive(championStat(numbers, 'attackspeedratio'), 'stats')
    stats.attackSpeed += ratio * valueAt(numbers, 'CardmasterStack', 'AttackSpeedBonus', attacker.ranks.E) / 100
  }
  if (attacker.championId === 59 && attacker.ranks.E) {
    const ratio = positive(championStat(numbers, 'attackspeedratio'), 'stats')
    stats.attackSpeed += ratio * valueAt(numbers, 'JarvanIVDemacianStandard', 'PermanentAttackSpeed', attacker.ranks.E)
  }
  if (attacker.championId === 412 && attacker.conditions?.souls != null) {
    const souls = count(attacker.conditions.souls, 0, Number.MAX_SAFE_INTEGER)
    if (souls && attacker.items.some(i => [3089, 3041].includes(i.id))) refuse('effect')
    if (souls) {
      const bonus = souls * valueAt(numbers, 'ThreshPassiveSouls', 'StatValuePerSoul', 1)
      stats.armor += bonus
      stats.abilityPower += bonus
    }
  }
  if (attacker.championId === 1 && attacker.ranks.R > 0) {
    const pen = valueAt(numbers, 'AnnieR', 'RPercentPenBuff', attacker.ranks.R)
    stats.magicPenPercent = 1 - (1 - stats.magicPenPercent) * (1 - pen)
  }
  if (attacker.championId === 80 && attacker.ranks.R > 0) {
    const pen = valueAt(numbers, 'PantheonR', 'ArmorPenetration', attacker.ranks.R)
    stats.armorPenPercent = 1 - (1 - stats.armorPenPercent) * (1 - pen)
  }
  if (attacker.championId === 122 && attacker.ranks.E > 0) {
    const pen = valueAt(numbers, 'DariusAxeGrabCone', 'PassivePercentArmorPen', attacker.ranks.E) / 100
    stats.armorPenPercent = 1 - (1 - stats.armorPenPercent) * (1 - pen)
  }
}
