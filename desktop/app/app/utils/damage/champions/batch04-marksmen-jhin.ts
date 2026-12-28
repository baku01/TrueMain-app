import type { ChampionNumbers, CombatStats, DamageAttacker, DamageHit } from '../types'
import type { Cast, Kit, Rule } from './rule'
import { championStat } from '../champion-stats'
import { after, before } from '../clock'
import { numeric, positive, refuse } from '../errors'
import { levelValue, spellField, spellRecord, valueAt } from '../formula'
import { growth } from '../stats'
import { premise } from './impacts'
import { attack, count, hit } from './rule'

// Values: 16.24 jhin.bin.json, by mScriptName and value name. Behaviour the files do not carry:
// wiki.leagueoflegends.com, Template:Data Jhin/Whisper and the other Jhin ability pages.

type Part = Record<string, unknown>

/** Whether the attack speed of levels feeds the passive. No page says so, and his record has a ratio of zero
 * and no growth, so it is left out. At level 18 without items the game shows 196 attack damage if this is
 * right, and 216 if the growth counts. */
const LEVEL_SPEED_COUNTS = false

/** The three terms of Every Moment Matters. The calculation reads attack speed, which formula.ts
 * does not, so each term is read here: the level curve, then per critical chance and bonus speed. */
function terms(numbers: ChampionNumbers) {
  const calculations = spellRecord(numbers, 'JhinPassive').mSpellCalculations as Record<string, Part>
  const parts = calculations.TotalADPercent?.mFormulaParts
  if (!Array.isArray(parts) || parts.length !== 3) refuse('formula')
  const [curve, crit, speed] = parts as Part[]
  if (curve!.__type !== 'ByCharLevelBreakpointsCalculationPart' || crit!.mStat !== 8 || speed!.mStat !== 4
    || speed!.mStatFormula !== 2) refuse('formula')
  return { curve: curve!, perCrit: numeric(crit!.mCoefficient), perSpeed: numeric(speed!.mCoefficient) }
}

/**
 * 202. Whisper, on the whole of the stats, what the fight added included. Attack damage grows with level,
 * critical chance and bonus attack speed, which the attack speed itself never uses. Critical damage is reduced.
 */
export function jhinPassive(
  stats: CombatStats, attacker: Pick<DamageAttacker, 'level'>, numbers: ChampionNumbers, base: Readonly<CombatStats>,
) {
  const { curve, perCrit, perSpeed } = terms(numbers)
  const speed = positive(championStat(numbers, 'attackspeed'), 'stats')
  // Assumed either way, and said on every button. `base` already holds the growth of levels.
  const bonusSpeed = (stats.attackSpeed - (LEVEL_SPEED_COUNTS ? speed : base.attackSpeed)) / speed
  const factor = 1 + levelValue(curve, attacker.level) + perCrit * stats.critChance + perSpeed * bonusSpeed
  stats.attackDamage *= factor
  stats.attackSpeed = base.attackSpeed
  stats.critDamage *= 1 - valueAt(numbers, 'JhinPassive', 'CritReductionPercent', 1)
}

/**
 * Said on every button, since each of them reads the attack damage of the passive. No page settles
 * whether the attack speed of levels feeds it, so the figure states what it took and how much hangs on it.
 */
function passiveNote(c: Cast) {
  if (c.level === 1) return
  const perLevel = terms(c.numbers).perSpeed * valueAt(c.numbers, 'JhinPassive', 'PercentAttackSpeedPerLevel', 1)
  const [at11, at18] = [11, 18].map(level => (100 * perLevel * growth(level)).toFixed(1)) as [string, string]
  const [pt11, pt18] = [at11.replace('.', ','), at18.replace('.', ',')]
  const [counted, change, muda] = LEVEL_SPEED_COUNTS
    ? ['counts', 'lower', 'cai'] as const
    : ['does not count', 'higher', 'sobe'] as const
  premise(c,
    `Assumed: attack speed from levels ${counted} for the passive. If that is wrong, attack damage is ${change} `
    + `by ${at11}% of its value before the passive at level 11, and by ${at18}% at level 18`,
    `Suposto: a velocidade de ataque dos níveis ${LEVEL_SPEED_COUNTS ? '' : 'não '}entra na passiva. Se for o contrário, `
    + `o dano de ataque ${muda} ${pt11}% do valor anterior à passiva no nível 11 e ${pt18}% no nível 18`)
}

const press = (rule: Rule): Rule => (c) => {
  passiveNote(c)
  return rule(c)
}

/** Which of the four bullets this attack fires. */
function bullet(c: Cast) {
  const { counters } = c
  if (counters.jhinShot != null) return counters.jhinShot
  if (c.conditions.shot != null) return count(c.conditions.shot, 1, valueAt(c.numbers, 'JhinPassive', 'MaxAmmo', 1))
  // Out of combat he reloads, so a line that says nothing opens with a full magazine.
  premise(c, 'The first attack is the first of the four bullets', 'O primeiro ataque é o primeiro dos quatro tiros')
  return 1
}

const whisper: Rule = (c) => {
  const { counters, time } = c
  const read = (name: string) => valueAt(c.numbers, 'JhinPassive', name, 1)
  if (counters.jhinReload != null && before(time, counters.jhinReload)) refuse('timing')
  // Bullets left over are thrown away out of combat; when that starts is not known.
  if (counters.jhinLast != null && !before(time, after(counters.jhinLast, read('OutOfCombatTimeBeforeReload')))) {
    refuse('timing')
  }
  const fired = bullet(c)
  counters.jhinLast = time
  if (fired < read('MaxAmmo')) {
    counters.jhinShot = fired + 1
    return attack(c)
  }
  counters.jhinShot = 1
  counters.jhinReload = after(time, read('ReloadTime'))
  premise(c, 'The fourth bullet reads the missing health before its own damage',
    'O quarto tiro lê a vida perdida antes do próprio dano')
  const share = c.spell('JhinPassive', 'FourthShotExecutePercent', 1)
  const missing = Math.max(0, c.target.health - c.currentHealth)
  // It always crits, whatever the critical strike setting.
  return [
    { type: 'physical', amount: c.stats.attackDamage * c.stats.critDamage, attack: true, onHit: true, fixedAttack: true },
    { ...hit('physical', share * missing, 'P'), tag: 'proc' },
  ]
}

/** Dancing_Grenade: each enemy it killed on the way adds its share of the damage. */
const grenade: Rule = (c) => {
  const kills = count(c.conditions.qKills ?? 0, 0, c.value('JhinQ', 'NumberOfBounces'))
  premise(c, `Enemies the grenade killed before this one: ${kills}`, `Inimigos que a granada matou antes deste: ${kills}`)
  return [hit('physical', c.spell('JhinQ', 'TotalDamage') * (1 + c.value('JhinQ', 'PercentAmpOnKill') * kills))]
}

/** Captive_Audience: the files hold two seconds between two traps, so the first has already gone off. */
const trap: Rule = (c) => {
  const { counters, time } = c
  const placed = counters.jhinTraps ?? 0
  if (placed >= 2) refuse('timing')
  const wait = spellField(c.numbers, 'JhinE', 'cooldownTime', c.rank)
  if (counters.jhinTrapAt != null && before(time, after(counters.jhinTrapAt, wait))) refuse('timing')
  counters.jhinTraps = placed + 1
  counters.jhinTrapAt = time
  premise(c, 'The target steps on the trap as it is placed', 'O alvo pisa na armadilha assim que ela é colocada')
  return [{ ...hit('magic', c.spell('JhinE', 'TotalDamage')), delay: c.value('JhinE', 'TrapDetonationTime') }]
}

/** Curtain_Call: one press is one of the four shots. */
const curtain: Rule = (c) => {
  const { counters, time } = c
  const fired = counters.jhinCurtain ?? 0
  let number = fired + 1
  if (!fired) {
    number = count(c.conditions.rShot ?? 1, 1, 4)
    premise(c, `R shot number ${number} of four`, `Tiro ${number} de quatro do R`)
  }
  if (number > 4) refuse('timing')
  if (counters.jhinCurtainAt != null
    && before(time, after(counters.jhinCurtainAt, c.value('JhinR', 'MInimumDelayBetweenShots')))) refuse('timing')
  counters.jhinCurtain = number
  counters.jhinCurtainAt = time
  const missing = Math.max(0, 1 - c.currentHealth / c.target.health)
  let amount = c.spell('JhinR', 'DamageCalc') * (1 + c.value('JhinR', 'PercentMissingAmp') * missing)
  if (number === 4) {
    // The fourth shot crits. How added critical damage changes its own multiplier is not in the files.
    const own = c.base.critDamage * (1 - valueAt(c.numbers, 'JhinPassive', 'CritReductionPercent', 1))
    if (Math.abs(c.stats.critDamage - own) > 1e-9) refuse('effect')
    amount *= c.value('JhinR', 'FourthShotMultiplier')
  }
  return [hit('physical', amount)] satisfies DamageHit[]
}

export const jhin: Kit = {
  AA: press(whisper),
  Q: press(grenade),
  W: press(c => [hit('physical', c.spell('JhinW', 'TotalDamage'))]),
  E: press(trap),
  R: press(curtain),
}
