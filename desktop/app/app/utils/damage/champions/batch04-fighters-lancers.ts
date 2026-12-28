import type { DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { critMultiplier } from '../stats'
import { premise } from './impacts'
import { attack, count, hit, utility } from './rule'

/** Sources as in batch04-fighters.ts. */

const running = (c: Cast, mark: string) => before(c.time, c.counters[mark] ?? 0)

// 59. Martial Cadence strikes the same target again only after its wait.
function cadence(c: Cast): DamageHit[] {
  if (running(c, 'cadenceUntil')) return []
  if (c.counters.cadenceUntil == null)
    premise(c, 'Martial Cadence is ready on the first attack', 'A Cadência Marcial está pronta no primeiro ataque')
  const script = 'JarvanIVMartialCadence'
  c.counters.cadenceUntil = after(c.time, c.spell(script, 'TooltipCooldown', 1))
  // Its cap of 400 only holds against non-champions.
  const share = c.value(script, 'TooltipCurrentHealthDamage', 1) * c.currentHealth
  return [{ ...hit('physical', Math.max(c.value(script, 'MinimumCadenceDamage', 1), share), 'P'), tag: 'proc' }]
}

export const jarvaniv: Kit = {
  AA: c => [...attack(c), ...cadence(c)],
  Q: (c) => {
    const script = 'JarvanIVDragonStrike'
    const amount = c.spell(script, 'TotalDamage')
    c.counters.shredUntil = after(c.time, c.value(script, 'Effect3Amount'))
    c.counters.shredAmount = c.value(script, 'BaseARShred')
    premise(c, 'Q armor reduction starts after its own hit', 'A redução de armadura do Q começa depois do próprio golpe')
    return [hit('physical', amount)]
  },
  W: utility,
  E: (c) => {
    const script = 'JarvanIVDemacianStandard'
    c.counters.kitSpeed = c.value(script, 'BaseAuraAS')
    c.counters.kitSpeedUntil = after(c.time, c.value(script, 'Effect4Amount'))
    premise(c, 'Jarvan IV stays near the Standard', 'Jarvan IV fica perto do Estandarte')
    return [hit('magic', c.spell(script, 'TotalDamage'))]
  },
  // The leap takes 0.35 s (ability page).
  R: c => [{ ...hit('physical', c.spell('JarvanIVCataclysm', 'DamageCalc')), delay: 0.35 }],
}

// 5. Every third Determination stack. Only death is said to reset them (ability page notes).
function determination(c: Cast): DamageHit[] {
  if (c.counters.determination == null) {
    const start = count(c.conditions.stacks ?? 0, 0, 2)
    premise(c, `Determination stacks at the start: ${start}`, `Acúmulos de Determinação no início: ${start}`)
    c.counters.determination = start
  }
  c.counters.determination = (c.counters.determination! + 1) % 3
  return c.counters.determination ? [] : [{ ...hit('physical', c.spell('XinZhaoP', 'TotalDamage', 1), 'P'), tag: 'proc' }]
}

/** Three Talon Strike's bonus on one of its three attacks. Critical strikes raise it too. */
function talon(c: Cast): DamageHit[] {
  if (!running(c, 'talonUntil') || !c.counters.talon) return []
  c.counters.talon -= 1
  c.counters.talonUntil = after(c.time, 5)
  c.refund?.({ keys: ['W', 'E', 'R'], seconds: 1 })
  const amount = c.spell('XinZhaoQ', 'BonusDamage', c.ranks.Q) * critMultiplier(c.stats, c.crit)
  // It is part of the attack itself (Critical_strike page, Three Talon Strike), not ability damage.
  return [{ ...hit('physical', amount, 'Q'), canCrit: true, tag: 'basic' }]
}

const thrusting = (c: Cast): DamageHit[] => [...attack(c), ...talon(c), ...determination(c)]

export const xinzhao: Kit = {
  AA: thrusting,
  Q: (c) => {
    c.counters.talon = 3
    // Five seconds, refreshed by each of the attacks (ability page).
    c.counters.talonUntil = after(c.time, 5)
    if (!c.isolated) return []
    premise(c, 'Q: one of its three attacks', 'Q: um dos três ataques')
    return thrusting(c)
  },
  W: (c) => {
    const script = 'XinZhaoW'
    const slashes = count(c.value(script, 'HitNum'), 1, 8)
    const gap = c.value(script, 'DelayTime')
    const each = c.spell(script, 'SlashDamage') / slashes
    // The thrust follows the cast time of the file, 0.6 s, and nothing else starts before it.
    c.counters.channelUntil = after(c.time, 0.6)
    return [
      ...Array.from({ length: slashes }, (_, i): DamageHit => ({ ...hit('physical', each), delay: i * gap })),
      ...determination(c),
      { ...hit('physical', c.spell(script, 'ThrustDamage')), delay: 0.6 },
      ...determination(c).map(one => ({ ...one, delay: 0.6 })),
    ]
  },
  E: (c) => {
    const script = 'XinZhaoE'
    const value = (name: string) => c.value(script, name)
    c.counters.kitSpeed = value('ASMod') + value('APToASRatio') * c.stats.abilityPower
    // It also takes a quarter of the bonus attack speed from other sources.
    c.counters.kitSpeedShare = 1 / value('PermanentASToASRatio')
    c.counters.kitSpeedUntil = after(c.time, value('ASDuration'))
    return [hit('magic', c.spell(script, 'ChargeDamage'))]
  },
  R: (c) => {
    const share = c.value('XinZhaoR', 'PercentCurrentHealthDamage') * c.currentHealth
    return [hit('physical', c.spell('XinZhaoR', 'TotalDamage') + share)]
  },
}

/** Blood Hunt's attack speed, doubled below a quarter of health (ability page). */
function chase(counters: Record<string, number>, time: number, left: number) {
  const marked = before(time, counters.huntedUntil ?? 0)
  if (left >= 0.5 && !marked) return
  counters.kitSpeed = counters.huntBonus! * (left < 0.25 ? 2 : 1)
  counters.kitSpeedUntil = Math.max(after(time, counters.huntSeconds!), counters.huntedUntil ?? 0)
}

function hunt(c: Cast) {
  const rank = c.ranks.W
  if (!rank) return
  c.counters.huntBonus = c.value('WarwickW', 'PassiveASBonus', rank) / 100
  c.counters.huntSeconds = c.value('WarwickW', 'PassiveASDuration', rank)
  // The client text says it rises by 200% there, the ability page that it doubles.
  premise(c, 'Blood Hunt attack speed doubles below 25% health (the client text says it rises by 200%)',
    'A velocidade de ataque da Caçada dobra abaixo de 25% de vida (o texto do cliente diz que sobe 200%)')
  chase(c.counters, c.time, c.currentHealth / c.target.health)
}

// Eternal Hunger, on every attack and whatever else applies on-hit.
const hunger = (c: Cast): DamageHit => ({ ...hit('magic', c.spell('WarwickP', 'OnHitDamage', 1), 'P'), tag: 'proc' })

// 19.
export const warwick: Kit = {
  AA: (c) => {
    hunt(c)
    return [hunger(c), ...attack(c)]
  },
  Q: (c) => {
    hunt(c)
    const script = 'WarwickQ'
    // The health damage is capped against monsters only.
    const share = c.value(script, 'TargetPercentHPDamage') / 100 * c.target.health
    const bite = c.spell(script, 'BaseBiteDamage') + share
    return [hunger(c), { ...hit('magic', bite), onHit: true, tag: 'both' }]
  },
  W: (c) => {
    c.counters.huntedUntil = after(c.time, c.value('WarwickW', 'Duration'))
    premise(c, 'W marks this target', 'O W marca este alvo')
    hunt(c)
    return []
  },
  E: utility,
  // Six instances, two ninths and one ninth in turn. The larger ones apply on-hit.
  R: (c) => {
    hunt(c)
    const total = c.spell('WarwickR', 'DamageCumulative')
    const duration = c.value('WarwickR', 'RDuration')
    c.counters.channelUntil = after(c.time, duration)
    premise(c, 'R connects and lasts its full duration', 'O R acerta e dura até o fim')
    return Array.from({ length: 6 }, (_, i) => i).flatMap((i): DamageHit[] => {
      const delay = i * duration / 6
      const large = i % 2 === 0
      const tick: DamageHit = { ...hit('magic', total * (large ? 2 : 1) / 9), delay, onHit: large, tag: 'both' }
      return large ? [{ ...hunger(c), delay }, tick] : [tick]
    })
  },
  // Attack speed starts with the hit that takes the target below half.
  afterImpact(outcome) {
    const { counters, time, target, key } = outcome
    if (!counters.huntBonus || counters.huntOver || (key !== 'AA' && key !== 'Q' && key !== 'R')) return undefined
    const left = outcome.healthAfter
    // A dead target refuses the next reading, so this one is the last.
    if (left === 0) counters.huntOver = 1
    else chase(counters, time, left / target.health)
    return undefined
  },
}

// 80. Mortal Will: five actions arm the next basic ability. Nothing says whether the
// empowered cast counts toward the next five, so both ends are kept.
function will(c: Cast) {
  if (c.counters.willLow != null) return
  const start = count(c.conditions.stacks ?? 0, 0, 5)
  premise(c, `Mortal Will stacks at the start: ${start}`, `Acúmulos de Vontade Mortal no início: ${start}`)
  c.counters.willLow = c.counters.willHigh = start
}

function gain(c: Cast, stacks = 1) {
  c.counters.willLow = Math.min(5, c.counters.willLow! + stacks)
  c.counters.willHigh = Math.min(5, c.counters.willHigh! + stacks)
}

/** Spend Mortal Will on this cast when it is full, else build it. */
function empowered(c: Cast) {
  will(c)
  if (c.counters.willHigh! < 5) {
    gain(c)
    return false
  }
  if (c.counters.willLow! < 5) refuse('stacks')
  c.counters.willLow = 0
  c.counters.willHigh = 1
  return true
}

export const pantheon: Kit = {
  AA: (c) => {
    will(c)
    if (!running(c, 'vaultUntil')) {
      gain(c)
      return attack(c)
    }
    // The empowered attack: several strikes, one stack each.
    c.counters.vaultUntil = 0
    const strikes = count(c.value('PantheonW', 'EmpoweredNumHits', c.ranks.W), 1, 8)
    const total = c.spell('PantheonW', 'EmpoweredDamageMultCalcModified', c.ranks.W)
    const each = total / strikes * critMultiplier(c.stats, c.crit)
    gain(c, strikes)
    return Array.from({ length: strikes }, (): DamageHit => ({ ...hit('physical', each), attack: true, onHit: true }))
  },
  Q: (c) => {
    const script = 'PantheonQ'
    const strong = empowered(c)
    const hurled = c.conditions.charged === true
    if (hurled) premise(c, 'Q is held and hurled', 'O Q é segurado e arremessado')
    else premise(c, 'Q is a quick thrust', 'O Q é uma estocada rápida')
    const low = c.currentHealth < c.value(script, 'CritHealthThreshold') * c.target.health
    // The file gives the increased hurl no ability power, the ability page does.
    if (low && hurled && c.stats.abilityPower) refuse('effect')
    let amount = c.spell(script, low ? 'ExecuteDamageCalcModified' : hurled ? 'HoldDamageCalc' : 'TapDamageCalc')
    if (strong) amount += c.spell(script, 'EmpoweredDamageCalc')
    if (!hurled) c.refund?.({ keys: ['Q'], remaining: 1 - c.value(script, 'TapCooldownRefund') })
    return [hit('physical', amount)]
  },
  W: (c) => {
    if (empowered(c)) c.counters.vaultUntil = after(c.time, c.value('PantheonW', 'BuffDuration'))
    return [hit('physical', c.spell('PantheonW', 'MaxHealthDamageCalc') * c.target.health)]
  },
  // The file strikes 4 times a second, the ability page 8: the total is the same.
  E: (c) => {
    const script = 'PantheonE'
    // Its empowered form only adds resistances and move speed.
    empowered(c)
    const duration = c.value(script, 'ShieldDuration')
    const rate = c.value(script, 'AttacksPerSecond')
    const strikes = count(Math.round(duration * rate), 1, 32)
    const each = c.spell(script, 'DamageCalc') / strikes
    c.counters.channelUntil = after(c.time, duration)
    premise(c, 'E is held to the end', 'O E vai até o fim')
    return [
      ...Array.from({ length: strikes }, (_, i): DamageHit =>
        ({ ...hit('physical', each), delay: (i + 1) / rate, periodic: true })),
      { ...hit('physical', c.spell(script, 'ShieldDamageCalc')), delay: duration },
    ]
  },
  R: (c) => {
    will(c)
    c.counters.willLow = c.counters.willHigh = 5
    const center = c.conditions.center !== false
    if (center) premise(c, 'R lands on the target', 'O R cai em cima do alvo')
    else premise(c, 'R only catches the target at its edge', 'O R só pega o alvo na borda')
    const spear = c.spell('PantheonQ', 'HoldDamageCalc', c.ranks.Q)
    const meteor = c.spell('PantheonR', center ? 'DamageCalc' : 'MinDamage')
    // Times after the cast, from the ability page's estimates.
    c.counters.channelUntil = after(c.time, 4.25)
    return [{ ...hit('physical', spear), delay: 3 }, { ...hit('magic', meteor), delay: 4.25 }]
  },
}
