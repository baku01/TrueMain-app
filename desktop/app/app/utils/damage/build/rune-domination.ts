import type { BuildContext, DamageHit, DamageRune, EffectContext } from '../types'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { adaptive } from './attributes'
import { stacks } from './rune-state'

// 16.24 perks.json and wiki.leagueoflegends.com/en-us/Dark_Harvest.
// The soul arrives 1.75 s later, always before this duel's next legal proc.
// No takedown reset against a second champion in a single-target line.
export function harvest(owner: BuildContext, cast: EffectContext, rune: DamageRune, hits: readonly DamageHit[], added: DamageHit[]) {
  const { counters, attacker, time } = cast
  if (before(time, counters.harvestReady ?? 0)) {
    if (hits.some(h => !before(after(time, h.delay ?? 0), counters.harvestReady!))) refuse('timing')
    return
  }
  if (!hits.length) refuse('effect')
  if (hits.some(h => h.delay)) refuse('timing')
  if (cast.currentHealth >= cast.target.health / 2) {
    if (hits.length > 1) refuse('timing')
    return
  }
  const souls = counters.harvestSouls ?? stacks(rune.stacks)
  const ad = attacker.attackDamage - owner.base.attackDamage
  added.push({
    source: '8128', type: adaptive(ad, attacker.abilityPower, owner),
    amount: 30 + 11 * souls + 0.1 * ad + 0.05 * attacker.abilityPower,
  })
  counters.harvestSouls = souls + 1
  counters.harvestReady = after(time, 35)
}
