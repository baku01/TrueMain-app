import type { DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { critMultiplier } from '../stats'
import { frenzy, premise } from './impacts'
import { attack, count, hit, utility } from './rule'

/** Sources as in batch04-fighters.ts. */

const running = (c: Cast, mark: string) => before(c.time, c.counters[mark] ?? 0)

// 56. Umbra Blades recharges, and each attack shortens the wait. Two ends are kept,
// since nothing says whether the empowered attack shortens the wait it starts.
function umbra(c: Cast) {
  if (c.counters.umbraLate != null) return
  let wait = 0
  if (c.conditions.passiveReady === true) premise(c, 'Umbra Blades is ready', 'Lâminas Sombrias prontas')
  else {
    wait = c.value('NocturneP', 'Cooldown', 1)
    premise(c, 'Umbra Blades was just spent', 'Lâminas Sombrias acabaram de ser usadas')
  }
  c.counters.umbraSoon = c.counters.umbraLate = after(c.time, wait)
}

/** The empowered attack, on the primary target. A critical strike uses its own AD share. */
function slash(c: Cast): DamageHit {
  const value = (name: string) => c.value('NocturneP', name, 1)
  const chance = c.crit === 'always' ? 1 : c.crit === 'never' ? 0 : Math.min(1, c.stats.critChance)
  const share = (1 - chance) * value('TotalDamageNoCritADRatio')
    + chance * value('TotalDamageCritADRatio') * c.stats.critDamage
  return { ...hit('physical', c.stats.attackDamage * share, 'P'), attack: true, onHit: true, tag: 'basic' }
}

export const nocturne: Kit = {
  AA: (c) => {
    umbra(c)
    const refund = c.value('NocturneP', 'AAChampMonsterCDR', 1)
    if (!before(c.time, c.counters.umbraLate!)) {
      c.counters.umbraLate = after(c.time, c.value('NocturneP', 'Cooldown', 1))
      c.counters.umbraSoon = after(c.counters.umbraLate, -refund)
      return [slash(c)]
    }
    if (!before(c.time, c.counters.umbraSoon!)) refuse('timing')
    c.counters.umbraLate = after(c.counters.umbraLate!, -refund)
    c.counters.umbraSoon = after(c.counters.umbraSoon!, -refund)
    return attack(c)
  },
  // The blade does not gain from the attack damage of a trail already running (ability page notes).
  Q: (c) => {
    const script = 'NocturneDuskbringer'
    const trail = running(c, 'trailUntil') ? c.counters.kitAD ?? 0 : 0
    const base = c.value(script, 'BaseDamage')
    let amount = c.spell(script, 'TotalDamage')
    if (trail) {
      const bonus = c.stats.attackDamage - c.base.attackDamage
      amount = base + (amount - base) * (bonus - trail) / bonus
    }
    if (c.conditions.trail !== false) {
      premise(c, 'Nocturne follows the Dusk Trail: the next actions have its attack damage',
        'Nocturne segue o Rastro Crepuscular: as próximas ações têm o dano de ataque dele')
      c.counters.kitAD = c.value(script, 'BonusTrailAD')
      c.counters.trailUntil = c.counters.kitADUntil = after(c.time, c.value(script, 'TrailDuration'))
    }
    return [hit('physical', amount)]
  },
  // The passive attack speed is applied with the build. A blocked ability adds it once more.
  W: (c) => {
    if (c.conditions.blocked !== true) return []
    const script = 'NocturneShroudofDarkness'
    premise(c, 'W blocks an ability', 'O W bloqueia uma habilidade')
    frenzy(c, c.value(script, 'ActiveAS') / 100, c.value(script, 'DoubleASDuration'))
    return []
  },
  E: (c) => {
    if (c.conditions.tether === false) refuse('variant')
    premise(c, 'E: the tether holds to its end', 'E: o elo dura até o fim')
    const script = 'NocturneUnspeakableHorror'
    // One part every 0.5 s (ability page).
    const ticks = count(Math.round(c.value(script, 'LeashDuration') / 0.5), 1, 16)
    const each = c.spell(script, 'TotalDamage') / ticks
    return Array.from({ length: ticks }, (_, i): DamageHit =>
      ({ ...hit('magic', each), delay: (i + 1) / 2, periodic: true }))
  },
  // The first press only darkens. The recast, open after 0.25 s, is the dash.
  R: (c) => {
    const script = 'NocturneParanoia'
    const dash = hit('physical', c.spell(script, 'Damage'))
    if (c.isolated) {
      premise(c, 'R: the recast dash', 'R: o avanço da reativação')
      return [dash]
    }
    if (!running(c, 'paranoiaUntil')) {
      premise(c, 'R: this press only darkens; the dash is the recast', 'R: este uso só escurece; o avanço é a reativação')
      c.counters.paranoiaAt = c.time
      c.counters.paranoiaUntil = after(c.time, c.value(script, 'ParanoiaDuration'))
      return []
    }
    if (before(c.time, after(c.counters.paranoiaAt!, 0.25))) refuse('timing')
    c.counters.paranoiaUntil = 0
    return [dash]
  },
}

/** Chomp is the attack itself: only that part of it takes a critical strike (Critical_strike page). */
function chomp(c: Cast): DamageHit {
  const script = 'TrundleTrollSmash'
  const rank = c.ranks.Q
  const attackPart = c.stats.attackDamage * (critMultiplier(c.stats, c.crit) - 1)
  const amount = c.spell(script, 'TotalDamage', rank) + attackPart
  c.counters.kitAD = c.value(script, 'BonusAD', rank)
  c.counters.kitADUntil = after(c.time, c.value(script, 'SapDebuffDuration', rank))
  return { ...hit('physical', amount, 'Q'), attack: true, onHit: true, tag: 'both' }
}

// 48.
export const trundle: Kit = {
  AA: (c) => {
    if (!running(c, 'chompUntil')) return attack(c)
    c.counters.chompUntil = 0
    return [chomp(c)]
  },
  Q: (c) => {
    if (c.isolated) {
      premise(c, 'Q: the empowered attack', 'Q: o ataque fortalecido')
      c.counters.kitSwing = c.step + 1
      return [chomp(c)]
    }
    premise(c, 'Q: its damage comes with the next attack', 'Q: o dano sai no próximo ataque')
    c.counters.chompUntil = after(c.time, c.value('TrundleTrollSmash', 'PrepDuration'))
    return []
  },
  W: (c) => {
    premise(c, 'Trundle stays in the frozen domain', 'Trundle fica no domínio congelado')
    frenzy(c, c.value('trundledesecrate', 'ASBonus'), c.value('trundledesecrate', 'Duration'))
    return []
  },
  E: utility,
  // Half at once, the rest once a second. The resistance reduction grows the same way.
  R: (c) => {
    const script = 'TrundlePain'
    const value = (name: string) => c.value(script, name)
    const total = c.spell(script, 'TotalPercentHPDamage') * c.target.health
    const upfront = value('PercentOfDamageAndShredUpfront')
    const ticks = count(value('NumberOfTicks'), 1, 8)
    c.counters.drainAt = c.time
    c.counters.drainUntil = after(c.time, value('ShredDuration'))
    c.counters.drainUpfront = value('ArmorMRShred') * upfront
    c.counters.drainStep = value('ArmorMRShred') * (1 - upfront) / ticks
    c.counters.drainTicks = ticks
    premise(c, 'R: each part lands before the reduction it adds', 'R: cada parte acerta antes da redução que ela soma')
    return [
      hit('magic', total * upfront),
      ...Array.from({ length: ticks }, (_, i): DamageHit =>
        ({ ...hit('magic', total * (1 - upfront) / ticks), delay: i + 1, periodic: true })),
    ]
  },
  onImpact: ({ counters, time, source, key }) => {
    if (!before(time, counters.drainUntil ?? 0)) return undefined
    let steps = 0
    while (steps < counters.drainTicks! && !before(time, after(counters.drainAt!, steps + 1))) steps++
    let share = counters.drainUpfront! + counters.drainStep! * steps
    // The drain's own parts land before the step they add.
    if (source === 'R' && key === 'R') share = steps ? share - counters.drainStep! : 0
    return share ? { armorReductionPercent: share, magicReductionPercent: share } : undefined
  },
}
