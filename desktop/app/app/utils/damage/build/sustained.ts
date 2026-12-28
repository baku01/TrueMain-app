import type { BuildContext, DamageHit, DamageItem, DamageSplit, EffectContext } from '../types'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { effectiveResistance, multiplier } from '../stats'
import { amplifiable } from './amplification'
import { stacks } from './runes'
import { wholeSeconds } from './seconds'

// https://wiki.leagueoflegends.com/en-us/Riftmaker (Void Corruption).
// The clock advances from first combat, not from the first combo action.
// items.cdtb.bin.json 16.24.1, Items/4633: BuffCounterDuration 4 s.
export function corruption(item: DamageItem, cast: EffectContext, hits: DamageHit[]) {
  if (!hits.some(h => h.amount > 0)) return 0
  const { counters, time } = cast
  if (hits.some(h => h.delay && amplifiable(h))) refuse('timing')
  if (counters.riftStart == null) {
    const initial = stacks(item.stacks ?? 0, 4)
    counters.riftStart = initial ? -initial : time
    counters.riftEnd = 4
  }
  if (!before(time, counters.riftEnd ?? 0)) counters.riftStart = time
  const count = Math.min(4, wholeSeconds(time, counters.riftStart))
  // Ignite cannot be amplified. Its uninterrupted ticks do keep combat
  // active through the final tick, even if another cast lands in between.
  const last = after(time, Math.max(0, ...hits.map(h => h.delay ?? 0)))
  counters.riftEnd = Math.max(counters.riftEnd ?? 0, after(last, 4))
  return 0.02 * count
}

// The two hooks share a per-line record. Use the attacker's reduction
// at this cast (before new stacks) to avoid counting penetration twice.
function defenseRatio(cast: EffectContext, physical: boolean, bonus: number) {
  const { attacker, target, counters } = cast
  if (!bonus) return 1
  if (physical ? attacker.bonusArmorPenPercent : attacker.bonusMagicPenPercent) refuse('effect')
  const resistance = physical ? target.armor : target.magicResist
  const damage = (amount: number) => multiplier(effectiveResistance(amount, 0, {
    reductionPercent: physical ? counters.armorShred : counters.magicShred,
    penetration: physical ? attacker.armorPen : attacker.magicPen,
    penetrationPercent: physical ? attacker.armorPenPercent : attacker.magicPenPercent,
  }))
  return damage(resistance + bonus) / damage(resistance)
}

// https://wiki.leagueoflegends.com/en-us/Jak%27Sho,_The_Protean
// https://wiki.leagueoflegends.com/en-us/Force_of_Nature
export function defensiveStats(owner: BuildContext, cast: EffectContext, hits: readonly DamageHit[]): DamageSplit {
  const { counters, time, target } = cast
  const result = { physical: 1, magic: 1, true: 1 }
  if (!hits.some(h => h.amount > 0)) return result
  const force = owner.build.items.find(item => item.id === 4401)
  const jak = owner.build.items.find(item => item.id === 6665)
  if (!force && !jak) return result
  let extraMagic = 0
  let extraArmor = 0
  if (force) {
    // Items/4401 StackRefreshTimer 1 s applies per cast instance, so one
    // stack per cast already respects it.
    // No implicit CC inference. Only isolated, immediate magic damage
    // without immobilization has an unambiguous stack count here.
    const magic = hits.filter(h => h.type === 'magic' && h.amount > 0)
    if (magic.length) {
      if (magic.length > 1 || magic[0]?.delay || cast.conditions.impaired !== false) refuse('timing')
      const count = !before(time, counters.forceEnd ?? 7) ? 0 : counters.force ?? stacks(force.stacks ?? 0, 8)
      if (count === 8) extraMagic += 70
      counters.force = Math.min(8, count + 1)
      counters.forceEnd = after(time, 7)
    }
  }
  if (jak) {
    if (hits.some(h => h.delay)) refuse('timing')
    if (counters.jakStart == null) {
      const initial = stacks(jak.stacks ?? 0, 5)
      counters.jakStart = initial ? -initial : time
    }
    if (!before(time, counters.jakEnd ?? 5)) counters.jakStart = time
    counters.jakEnd = after(time, 5)
    if (!before(time, after(counters.jakStart, 5))) {
      extraArmor += 0.3 * (target.armor - owner.base.armor)
      extraMagic += 0.3 * (target.magicResist - owner.base.magicResist + extraMagic)
    }
  }
  result.physical = defenseRatio(cast, true, extraArmor)
  result.magic = defenseRatio(cast, false, extraMagic)
  return result
}
