import type { DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { after, before } from '../clock'
import { numeric, refuse } from '../errors'
import { irelia, yasuo, yone } from './batch03-fighters-swords'
import { frenzy, physical, premise, staleSpeed } from './impacts'
import { attack, count, hit, utility } from './rule'

/**
 * Sources for every button, keyed by the ID and lower-case name below:
 * https://raw.communitydragon.org/16.24/plugins/rcp-be-lol-game-data/global/default/v1/champions/{id}.json
 * https://raw.communitydragon.org/16.24/game/data/characters/{name}/{name}.bin.json
 * https://wiki.leagueoflegends.com/en-us/Template:Data_{champion}/{ability}
 * Each rule names the second's mScriptName and calculation or data values.
 */

const running = (c: Cast, mark: string) => before(c.time, c.counters[mark] ?? 0)

// 24. Stacks leave one by one after the duration, a gap no sustained attack reaches.
function relentless(c: Cast) {
  const script = 'JaxPassive'
  const held = c.counters.relentless ?? 0
  const kept = running(c, 'kitSpeedUntil') ? held : 0
  if (held && !kept) {
    const gone = after(c.counters.kitSpeedUntil!, held * c.value(script, 'FallOffRate', 1))
    if (before(c.time, gone)) staleSpeed(c)
  }
  const stacks = Math.min(c.value(script, 'MaxStacks', 1), kept + 1)
  c.counters.relentless = stacks
  frenzy(c, stacks * c.spell(script, 'AttackSpeedPerStack', 1), c.value(script, 'BuffDuration', 1))
}

// Every third attack, or every second one while Grandmaster-at-Arms lasts.
function lantern(c: Cast): DamageHit[] {
  const rank = c.ranks.R
  if (!rank) return []
  const stacks = running(c, 'lanternUntil') ? c.counters.lantern ?? 0 : 0
  c.counters.lanternUntil = after(c.time, c.value('JaxR', 'PassiveFallOffTime', rank))
  const ready = stacks >= (running(c, 'grandmasterUntil') ? 1 : 2)
  c.counters.lantern = ready ? 0 : stacks + 1
  return ready ? [{ ...hit('magic', c.spell('JaxR', 'OnHitDamage', rank), 'R'), tag: 'proc' }] : []
}

// Spent by an attack or not, the game counts it as ability damage (Data Jax/Empower, spelleffects).
const empower = (c: Cast): DamageHit =>
  ({ ...hit('magic', c.spell('JaxW', 'TotalDamage', c.ranks.W), 'W'), tag: 'ability' })

/** The next attack or Leap Strike spends Empower. */
function empowered(c: Cast): DamageHit[] {
  if (!running(c, 'empowerUntil')) return []
  c.counters.empowerUntil = 0
  return [empower(c)]
}

export const jax: Kit = {
  AA: (c) => {
    if (c.counters.relentless == null) {
      premise(c, 'Attacks start with no Relentless Assault stacks', 'Os ataques começam sem acúmulos da passiva')
    }
    if (c.ranks.R && c.counters.lantern == null) {
      premise(c, 'Attacks start with no Grandmaster-at-Arms stacks', 'Os ataques começam sem acúmulos do R')
    }
    const hits = attack(c)
    relentless(c)
    return [...hits, ...empowered(c), ...lantern(c)]
  },
  Q: c => [hit('physical', c.spell('JaxQ', 'TotalDamage')), ...empowered(c)],
  W: (c) => {
    if (c.isolated) {
      premise(c, 'One empowered attack', 'Um ataque fortalecido')
      return [...attack(c), empower(c)]
    }
    // Ten seconds, from the ability page: the file holds no duration.
    c.counters.empowerUntil = after(c.time, 10)
    return []
  },
  E: (c) => {
    const script = 'JaxE'
    const dodges = count(c.conditions.dodges ?? 0, 0, c.value(script, 'MaxDodgesForDamageIncrease'))
    premise(c, `E ends by itself, attacks dodged: ${dodges}`, `E termina sozinho, ataques desviados: ${dodges}`)
    const health = c.value(script, 'PercentHealthDamage') / 100 * c.target.health
    const amount = (c.spell(script, 'TotalDamage') + health) * (1 + dodges * c.value(script, 'PercentIncreasedPerDodge'))
    return [{ ...hit('magic', amount), delay: c.value(script, 'DodgeDuration') }]
  },
  R: (c) => {
    c.counters.grandmasterUntil = after(c.time, c.value('JaxR', 'Duration'))
    return [hit('magic', c.spell('JaxR', 'SwingDamageTotal'))]
  },
}

// 64. The second press within the window is Resonating Strike. His attack speed
// only follows abilities, so no attack sequence here can use it.
export const leesin: Kit = {
  AA: attack,
  Q: (c) => {
    const script = 'LeeSinQOne'
    if (running(c, 'sonicUntil')) {
      c.counters.sonicUntil = 0
      const missing = Math.max(0, 1 - c.currentHealth / c.target.health)
      const bonus = 1 + c.value(script, 'Q2MaxMissingHealthMod') * missing
      return [hit('physical', c.spell(script, 'RecastDamage') * bonus)]
    }
    c.counters.sonicUntil = after(c.time, c.value(script, 'ReactivateTime'))
    premise(c, 'Q connects, and a second Q is Resonating Strike', 'O Q acerta, e um segundo Q é o Ataque Ressonante')
    return [hit('physical', c.spell(script, 'InitialDamage'))]
  },
  W: utility,
  E: c => [hit('magic', c.spell('LeeSinEOne', 'InitialDamage'))],
  R: physical('LeeSinR', 'Damage'),
}

/** Attacks and Vault Breaker stack Denting Blows. The third one breaks armor for what comes after. */
function denting(c: Cast): DamageHit[] {
  const rank = c.ranks.W
  if (!rank) return []
  const value = (name: string) => c.value('ViW', name, rank)
  if (c.counters.denting == null) premise(c, 'The target starts with no W stacks', 'O alvo começa sem acúmulos do W')
  const stacks = running(c, 'dentingUntil') ? c.counters.denting ?? 0 : 0
  if (stacks < value('StacksBeforeEffect')) {
    c.counters.denting = stacks + 1
    c.counters.dentingUntil = after(c.time, value('MarkerBuffDuration'))
    return []
  }
  c.counters.denting = 0
  const duration = value('SharedBuffsDuration')
  c.counters.shredUntil = after(c.time, duration)
  c.counters.shredAmount = value('ShredAmount') / 100
  frenzy(c, value('AttackSpeed') / 100, duration)
  premise(c, 'W armor reduction starts after the third hit', 'A redução de armadura do W começa depois do terceiro golpe')
  // The item page gives this hit a stack of its own, which it says sometimes fails.
  if (c.equipped) premise(c, 'The W hit adds no extra Black Cleaver stack', 'O golpe do W não soma acúmulo extra do Cutelo Negro')
  return [{ ...hit('physical', c.spell('ViW', 'TotalDamageTooltip', rank) * c.target.health, 'W'), tag: 'proc' }]
}

// 254.
export const vi: Kit = {
  AA: c => [...attack(c), ...denting(c)],
  Q: (c) => {
    const full = c.conditions.charged === true
    if (full) premise(c, 'Q fully charged', 'Q com carga completa')
    else premise(c, 'Q without charging', 'Q sem carregar')
    const amount = c.spell('ViQ', full ? 'MaxDamageTooltip' : 'TotalDamage')
    return [hit('physical', amount), ...denting(c)]
  },
  W: utility,
  E: (c) => {
    const chance = c.crit === 'always' ? 1 : c.crit === 'never' ? 0 : c.stats.critChance
    // The critical part is extra attack damage, not a multiplier of the whole hit.
    const critical = chance ? chance * c.spell('ViE', '{36ebd3cf}') * c.stats.attackDamage : 0
    const amount = c.spell('ViE', 'TotalDamageTooltip') + critical
    return [{ ...hit('physical', amount), attack: true, onHit: true, canCrit: true, tag: 'both' }, ...denting(c)]
  },
  R: physical('ViR', 'Damage'),
}

/** The player says which casts spend Fury. A full bar pays for two. */
function fury(c: Cast) {
  if (c.conditions.empowered !== true) return false
  const spent = (c.counters.fury ?? 0) + 1
  // 100 Fury at most, 50 each.
  if (spent > 2) refuse('stacks')
  c.counters.fury = spent
  premise(c, 'Empowered by Fury', 'Fortalecido pela Fúria')
  return true
}

// 58.
export const renekton: Kit = {
  AA: attack,
  Q: c => [hit('physical', c.spell('RenektonCleave', fury(c) ? 'EmpDamage' : 'BasicDamage'))],
  W: (c) => {
    const script = 'RenektonPreExecute'
    const enraged = fury(c)
    // The empowered strike destroys shields first, which a hit cannot say.
    if (enraged && c.shield) refuse('effect')
    const each = c.spell(script, 'HitDamage')
    const strikes = count(Math.round(c.spell(script, enraged ? 'EmpTotalDamage' : 'BasicTotalDamage') / each), 2, 3)
    const chance = c.crit === 'always' ? 1 : c.crit === 'never' ? 0 : c.stats.critChance
    const critical = chance * (c.stats.critDamage - 1) * c.stats.attackDamage
    return Array.from({ length: strikes }, (_, i): DamageHit => ({
      ...hit('physical', i ? each : each + critical), attack: true, onHit: true, canCrit: !i, tag: i ? 'basic' : 'both',
    }))
  },
  E: (c) => {
    const script = 'RenektonSliceAndDice'
    if (!running(c, 'diceUntil')) {
      c.counters.diceUntil = after(c.time, c.value(script, 'DiceTimer'))
      return [hit('physical', c.spell(script, 'BasicDamage'))]
    }
    c.counters.diceUntil = 0
    if (!fury(c)) return [hit('physical', c.spell(script, 'BasicDamage'))]
    c.counters.shredUntil = after(c.time, c.value(script, 'ShredTimer'))
    c.counters.shredAmount = c.value(script, 'EnragedArmorShred') / 100
    premise(c, 'E armor reduction starts after the dash hit', 'A redução de armadura do E começa depois do golpe')
    return [hit('physical', c.spell(script, 'EmpDamage'))]
  },
  R: (c) => {
    const script = 'RenektonReignOfTheTyrant'
    const duration = c.value(script, 'BuffDuration')
    const period = c.value(script, 'TickRate')
    const ticks = count(duration / period, 1, 64)
    const amount = c.spell(script, 'TotalDamagePerSecond') * period
    c.counters.kitHealth = c.value(script, 'HealthGain')
    c.counters.kitHealthUntil = after(c.time, duration)
    c.note('zone')
    return Array.from({ length: ticks }, (_, i) =>
      ({ ...hit('magic', amount), delay: (i + 1) * period, periodic: true as const }))
  },
}

/** One Sett attack: the sides alternate, and Knuckle Down adds to its two attacks. */
function punch(c: Cast, empoweredLeft: number): DamageHit[] {
  const strike = attack(c)[0]!
  if (c.counters.rightUntil == null) premise(c, 'The first attack is the left punch', 'O primeiro ataque é o soco esquerdo')
  // Knuckle Down always goes left then right. Otherwise the right one expires after 2 s (ability page).
  const right = empoweredLeft ? empoweredLeft === 1 : running(c, 'rightUntil')
  c.counters.rightUntil = right ? 0 : after(c.time, 2)
  if (empoweredLeft) strike.amount += knuckle(c)
  // The passive's own damage is a proc, apart from the punch it rides on.
  return right
    ? [strike, { ...hit('physical', c.spell('SettPassive', 'RightPunchBonus', 1), 'P'), tag: 'proc' }]
    : [strike]
}

/** A critical strike raises the attack it rides on, never this bonus (Critical_strike, modified damage). */
function knuckle(c: Cast) {
  const rank = c.ranks.Q
  return c.value('SettQ', 'BaseDamage', rank) + c.spell('SettQ', 'MaxHealthDamageCalc', rank) * c.target.health
}

// 875.
export const sett: Kit = {
  AA: (c) => {
    const left = running(c, 'knuckleUntil') ? c.counters.knuckle ?? 0 : 0
    if (left) c.counters.knuckle = left - 1
    return punch(c, left)
  },
  Q: (c) => {
    if (c.isolated) {
      premise(c, 'One of the two empowered attacks, left punch', 'Um dos dois ataques fortalecidos, soco esquerdo')
      return punch(c, 2)
    }
    c.counters.knuckle = 2
    c.counters.knuckleUntil = after(c.time, c.value('SettQ', 'Duration'))
    return []
  },
  W: (c) => {
    const grit = numeric(c.conditions.grit ?? 0, 'stacks')
    if (grit < 0 || grit > c.spell('SettW', 'MaxGrit')) refuse('stacks')
    // The first W spends the Grit. A later one states what it holds on its own step, 0 included.
    if (grit) {
      if (c.counters.gritSpent) refuse('stacks')
      c.counters.gritSpent = 1
    }
    const center = c.conditions.center !== false
    if (center) premise(c, `W hits in the center, Grit spent: ${grit}`, `W acerta no centro, Garra gasta: ${grit}`)
    else premise(c, `W hits at the side, Grit spent: ${grit}`, `W acerta na borda, Garra gasta: ${grit}`)
    const conversion = grit ? c.spell('SettW', 'DamageConversion') * grit : 0
    return [hit(center ? 'true' : 'physical', c.spell('SettW', 'DamageCalc') + conversion)]
  },
  E: physical('SettE', 'DamageCalc'),
  R: (c) => {
    premise(c, 'R target is the one grabbed', 'O alvo do R é o agarrado')
    const bonus = c.target.health - c.targetBase.health
    premise(c, `Target bonus health: ${Math.round(bonus)}`, `Vida bônus do alvo: ${Math.round(bonus)}`)
    const amount = c.spell('SettR', 'DamageCalc') + c.spell('SettR', 'MaxHealthDamageCalc') * bonus
    return [hit('physical', amount)]
  },
}

export const batch03Fighters: Record<number, Kit> = {
  24: jax, 39: irelia, 58: renekton, 64: leesin, 157: yasuo, 254: vi, 777: yone, 875: sett,
}
