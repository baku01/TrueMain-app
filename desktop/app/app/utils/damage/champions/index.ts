import type { CombatStats, DamageAttacker, ChampionNumbers } from '../types'
import type { Kit } from './rule'
import { championStat } from '../champion-stats'
import { positive, refuse } from '../errors'
import { valueAt } from '../formula'
import { batch01 } from './batch01'
import { batch02 } from './batch02'
import { chogath, darius, garen, nasus, nidalee, teemo } from './fighters'
import { ahri, annie, brand, lux, morgana, ziggs } from './mages'
import { ashe, ezreal, missFortune, vayne } from './marksmen'
import { count } from './rule'

export const kits: Record<number, Kit> = {
  1: annie, 17: teemo, 21: missFortune, 22: ashe, 25: morgana, 31: chogath,
  63: brand, 67: vayne, 75: nasus, 76: nidalee, 81: ezreal, 86: garen,
  99: lux, 103: ahri, 115: ziggs, 122: darius,
  ...batch01,
  ...batch02,
}

/** Learned passives apply to all hits, even if their corresponding button isn't in the sequence. */
export function applyPassives(stats: CombatStats, attacker: DamageAttacker, numbers: ChampionNumbers) {
  if (attacker.championId === 4 && attacker.ranks.E) {
    const ratio = positive(championStat(numbers, 'attackspeedratio'), 'stats')
    stats.attackSpeed += ratio * valueAt(numbers, 'CardmasterStack', 'AttackSpeedBonus', attacker.ranks.E) / 100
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
  if (attacker.championId === 122 && attacker.ranks.E > 0) {
    const pen = valueAt(numbers, 'DariusAxeGrabCone', 'PassivePercentArmorPen', attacker.ranks.E) / 100
    stats.armorPenPercent = 1 - (1 - stats.armorPenPercent) * (1 - pen)
  }
}
