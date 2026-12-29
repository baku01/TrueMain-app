import type { ChampionNumbers, CombatStats, DamageAttacker, DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { championStat } from '../champion-stats'
import { after, before, elapsed } from '../clock'
import { refuse } from '../errors'
import { valueAt } from '../formula'
import { premise } from './impacts'
import { attack, count, hit } from './rule'

// Values: 16.24 <name>.bin.json, by mScriptName and value name. Behaviour the files do not carry:
// the named ability page on wiki.leagueoflegends.com.

// 96. The permanent attack speed of Caustic_Spittle, for applyPassives.
export function kogmawPassive(stats: CombatStats, attacker: Pick<DamageAttacker, 'ranks'>, numbers: ChampionNumbers) {
  if (!attacker.ranks.Q) return
  const share = valueAt(numbers, 'KogMawQ', 'AttackSpeed', attacker.ranks.Q)
  stats.attackSpeed += championStat(numbers, 'attackspeedratio') * share
}

/** Bio-Arcane_Barrage: a share of the maximum health on every attack while it lasts. */
function barrage(c: Cast): DamageHit[] {
  const { counters, time } = c
  const stated = c.stated?.barrage
  // Declared on the attacker, W was on when the line started, so it ends within its duration from there.
  if (stated === undefined && c.conditions.barrage === true && counters.barrageUntil == null) {
    if (!c.ranks.W) refuse('rank')
    counters.barrageUntil = c.value('KogMawBioArcaneBarrage', 'Duration', c.ranks.W)
    premise(c, `Bio-Arcane Barrage was on at the start and lasts ${counters.barrageUntil} s at most`,
      `A Barragem Bio-Arcana estava ativa no início e dura no máximo ${counters.barrageUntil} s`)
  }
  if (stated === true && !c.ranks.W) refuse('rank')
  if (!(stated ?? before(time, counters.barrageUntil ?? 0))) {
    if (stated == null && c.conditions.barrage == null && counters.barrageUntil == null && c.ranks.W) {
      premise(c, 'Attack without Bio-Arcane Barrage', 'Ataque sem Barragem Bio-Arcana')
    }
    return []
  }
  const share = c.spell('KogMawBioArcaneBarrage', 'TotalHealthDamage', c.ranks.W)
  return [{ ...hit('magic', share * c.target.health, 'W'), tag: 'proc' }]
}

export const kogmaw: Kit = {
  AA: c => [...attack(c), ...barrage(c)],
  Q: (c) => {
    c.counters.shred = c.value('KogMawQ', 'ShredAmount') / 100
    c.counters.shredSeconds = c.value('KogMawQ', 'ShredDuration')
    premise(c, 'The damage of Q lands before its own resistance reduction',
      'O dano do Q entra antes da própria redução de resistências')
    return [hit('magic', c.spell('KogMawQ', 'TotalDamage'))]
  },
  W: (c) => {
    c.counters.barrageUntil = after(c.time, c.value('KogMawBioArcaneBarrage', 'Duration'))
    return []
  },
  E: c => [hit('magic', c.spell('KogMawVoidOoze', 'TotalDamage'))],
  // The delay is the page's. `onImpact` grows the hit with the health missing when it lands.
  R: (c) => {
    c.counters.artilleryAmp = c.value('KogMawLivingArtillery', 'TooltipMissingHealthDamageAmp')
    c.counters.artilleryMid = c.value('KogMawLivingArtillery', 'MidDamageMult')
    c.counters.artilleryMax = c.value('KogMawLivingArtillery', 'FinalDamageMult')
    return [{ ...hit('magic', c.spell('KogMawLivingArtillery', 'BaseDamageCalc')), delay: 0.6 }]
  },
  onImpact: (impact) => {
    const { counters, time, source } = impact
    const shred = before(time, counters.spittleUntil ?? 0) ? counters.shred! : 0
    let multiplier: number | undefined
    if (source === 'R') {
      const left = impact.healthBefore / impact.target.health
      const amp = counters.artilleryAmp!
      const mid = counters.artilleryMid!
      // The bonus stops growing where it reaches its cap; below that health it is replaced by the maximum.
      multiplier = left < 1 - (mid - 1) / amp ? counters.artilleryMax! : Math.min(mid, 1 + amp * (1 - left))
    }
    if (!shred && multiplier == null) return
    return {
      ...(shred ? { armorReductionPercent: shred, magicReductionPercent: shred } : {}),
      ...(multiplier != null && { multiplier }),
    }
  },
  afterImpact: ({ counters, source, time }) => {
    // The reduction starts once Q has landed.
    if (source === 'Q' && counters.shred) counters.spittleUntil = after(time, counters.shredSeconds!)
    return undefined
  },
}

const marker = 'TwitchDeadlyVenomMarker'

/** Stacks now on the target, after the cloud of W gave the ones that are due. */
function stacks(c: Cast) {
  const { counters, time } = c
  const max = c.value(marker, 'MaxStacks', 1)
  const lasts = c.value(marker, 'Duration', 1)
  // A preset mark arrives in `venom` and `toxinUntil`; its ticks keep the pace of its last application.
  if (counters.venom && counters.toxinStart == null) {
    counters.toxinStart = after(counters.toxinUntil!, -lasts)
    premise(c, 'The damage of the declared venom before your first application is not counted',
      'O dano do veneno informado antes da sua primeira aplicação não entra')
  }
  counters.venom = Math.min(max, counters.venom ?? 0)
  while (counters.cloudLeft && !before(time, counters.cloudNext!)) {
    counters.venom = Math.min(max, counters.venom! + 1)
    counters.toxinUntil = after(counters.cloudNext!, lasts)
    counters.cloudNext = after(counters.cloudNext!, 1)
    counters.cloudLeft -= 1
  }
  if (counters.venom! && before(counters.toxinUntil!, time)) counters.venom = 0
  return counters.venom!
}

/** Deadly_Venom: one stack now, and the ticks left to come, one a second on the pace of the first. */
function venom(c: Cast): DamageHit[] {
  const { counters, time } = c
  const max = c.value(marker, 'MaxStacks', 1)
  const lasts = c.value(marker, 'Duration', 1)
  const running = stacks(c)
  // The page only says "refreshing", so the pace is kept, as for the other damage over time here.
  if (running) premise(c, 'Venom refreshed: its ticks keep their pace', 'Veneno renovado: os pulsos mantêm a cadência')
  else counters.toxinStart = time
  counters.venom = Math.min(max, running + 1)
  counters.toxinUntil = after(time, lasts)
  const each = c.spell(marker, 'DamagePerSecond', 1)
  const since = counters.toxinStart!
  const cloud = { left: counters.cloudLeft ?? 0, next: counters.cloudNext ?? 0 }
  let held = counters.venom
  let until = counters.toxinUntil
  const hits: DamageHit[] = []
  for (let k = Math.floor(elapsed(time, since) + 1e-9) + 1; ; k++) {
    const at = after(since, k)
    while (cloud.left && !before(at, cloud.next)) {
      held = Math.min(max, held + 1)
      until = after(cloud.next, lasts)
      cloud.next = after(cloud.next, 1)
      cloud.left -= 1
    }
    if (before(until, at)) break
    const tick: DamageHit = { ...hit('true', held * each, 'P'), delay: elapsed(at, time), tag: 'proc' }
    hits.push({ ...tick, renew: { group: 'venom' } })
  }
  return hits
}

export const twitch: Kit = {
  AA: c => [...attack(c), ...venom(c)],
  Q: (c) => {
    premise(c, 'The attack speed of Q after leaving stealth is not counted',
      'A velocidade de ataque do Q depois de sair da camuflagem não entra na conta')
    return []
  },
  W: (c) => {
    // One stack on landing, then one a second to a target that stays in the cloud, four at most.
    const landed = count(c.conditions.caskStacks ?? 1, 1, 4)
    premise(c, `Venom stacks the cask of W gives: ${landed}`, `Acúmulos de veneno que o barril do W dá: ${landed}`)
    if (landed > 1) premise(c, 'A stack of the cloud counts for the tick of the same instant',
      'O acúmulo da nuvem conta para o pulso do mesmo instante')
    stacks(c)
    c.counters.cloudLeft = landed - 1
    c.counters.cloudNext = after(c.time, 1)
    return venom(c)
  },
  E: (c) => {
    const held = stacks(c)
    if (!held) refuse('stacks')
    premise(c, `Contaminate on ${held} venom stacks`, `Contaminar com ${held} acúmulos de veneno`)
    const base = c.value('TwitchExpunge', 'BaseDamage')
    return [
      hit('physical', base + held * c.spell('TwitchExpunge', 'PhysicalDamagePerStack')),
      hit('magic', held * c.spell('TwitchExpunge', 'MagicDamagePerStack')),
    ]
  },
  // Spray_and_Pray: attack damage for a while. The bolts hit the first target in full.
  R: (c) => {
    c.counters.kitAD = c.value('TwitchFullAutomatic', 'BonusAD')
    c.counters.kitADUntil = after(c.time, c.value('TwitchFullAutomatic', 'Duration'))
    return []
  },
}
