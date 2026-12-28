import type {
  BuildContext, CombatStats, DamageReason, ImpactChange, ImpactEffect, ImpactOutcome, Impact, Moment, SlotHaste, StatChange,
} from '../types'
import { failure } from '../errors'
import { itemAfterImpact } from './item-after'
import { itemOnImpact } from './item-impact'
import { itemSlotHaste, itemStatsAt } from './item-stats'
import { runeAfterImpact, runeOnImpact, runeSlotHaste, runeStatsAt } from './rune-impact'

// One answer to the engine from items and runes of a side, in the order of the
// impact contract (section 2): by kind of effect, never by inventory.

/** From attributes.ts: what picks adaptive force, and the permanent bonus. */
export interface Permanent {
  eligible: { ad: number, ap: number }
  bonus: Partial<CombatStats>
  itemHaste: number
  /** Overlord's Retribution, a share of the attack damage. 0 when it is not active. */
  retribution: number
}

function guarded<T extends { reason?: DamageReason }>(read: () => T): T | { reason: DamageReason } {
  try {
    return read()
  }
  catch (error) {
    return { reason: failure(error) }
  }
}

const added = (a = 0, b = 0) => a + b

export function composeStatsAt(owner: BuildContext, moment: Moment, permanent: Permanent): StatChange | undefined {
  return guarded<StatChange>(() => {
    const item = itemStatsAt(owner, moment) ?? {}
    // The rune picks its side from item stats alone, not from champion passives.
    const rune = runeStatsAt(owner, {
      ...moment,
      attacker: {
        ...moment.attacker,
        attackDamage: owner.base.attackDamage + permanent.eligible.ad + (item.bonus?.attackDamage ?? 0),
        abilityPower: permanent.eligible.ap + (item.bonus?.abilityPower ?? 0),
      },
    }) ?? {}
    const reason = item.reason ?? rune.reason
    if (reason) return { reason }
    const bonus: Partial<CombatStats> = { ...item.bonus }
    for (const [key, value] of Object.entries(rune.bonus ?? {}) as [keyof CombatStats, number][])
      bonus[key] = added(bonus[key], value)
    // Retribution also reads the attack damage gained during the fight.
    if (bonus.attackDamage) bonus.attackDamage *= 1 + permanent.retribution
    // Percentages of ability power add to each other and apply once, to the flat total.
    const opus = owner.build.items.some(entry => entry.id === 3089) ? 0.3 : 0
    const percent = item.abilityPowerPercent ?? 0
    if (bonus.abilityPower || percent) {
      const held = (permanent.bonus.abilityPower ?? 0) / (1 + opus)
      bonus.abilityPower = (bonus.abilityPower ?? 0) * (1 + opus + percent) + held * percent
    }
    const speed = added(item.attackSpeedRatio, rune.attackSpeedRatio)
    return {
      ...(Object.keys(bonus).length && { bonus }),
      ...(speed && { attackSpeedRatio: speed }),
      ...((item.uncapped || rune.uncapped) && { uncapped: true }),
      ...(rune.slotHaste && { slotHaste: rune.slotHaste }),
    }
  })
}

export function composeOnImpact(owner: BuildContext, impact: Impact): ImpactChange {
  return guarded<ImpactChange>(() => {
    const item = itemOnImpact(owner, impact)
    const rune = runeOnImpact(owner, impact) ?? {}
    const reason = item.reason ?? rune.reason
    if (reason) return { reason }
    // Items alone send percent reductions, `before`, penetration and `store`.
    const change: ImpactChange = { ...item, multiplier: (item.multiplier ?? 1) * (rune.multiplier ?? 1) }
    for (const key of ['amplify', 'armor', 'magicResist', 'flat'] as const) {
      if (rune[key] != null) change[key] = added(change[key], rune[key])
    }
    return change
  })
}

export function composeAfterImpact(owner: BuildContext, outcome: ImpactOutcome, itemHaste: number): ImpactEffect {
  return guarded<ImpactEffect>(() => {
    const item = itemAfterImpact(owner, outcome, itemHaste)
    const rune = runeAfterImpact(owner, outcome) ?? {}
    const reason = item.reason ?? rune.reason
    if (reason) return { reason }
    const hits = [...item.hits ?? [], ...rune.hits ?? []]
    const controls = [...item.controls ?? [], ...rune.controls ?? []]
    const kept = (item.shieldKept ?? 1) * (rune.shieldKept ?? 1)
    return {
      ...(hits.length && { hits }),
      ...(controls.length && { controls }),
      ...((item.execute ?? rune.execute) && { execute: item.execute ?? rune.execute }),
      ...(kept !== 1 && { shieldKept: kept }),
    }
  })
}

export function composeSlotHaste(owner: BuildContext): SlotHaste | undefined {
  const item = itemSlotHaste(owner)
  const rune = runeSlotHaste(owner)
  if (!item && !rune) return
  const basic = added(item?.basic, rune?.basic)
  const ultimate = added(item?.ultimate, rune?.ultimate)
  return { ...(basic && { basic }), ...(ultimate && { ultimate }) }
}
