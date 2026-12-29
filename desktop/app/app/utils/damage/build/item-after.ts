import type { BuildContext, DamageHit, DamageItem, ImpactEffect, ImpactOutcome } from '../types'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { burnHits, hatefog } from './item-burn'
import { plainOnHit } from './item-effects'
import { abilitySource, hypershot, shred, spellDamage } from './item-impact'
import { stacks } from './runes'
import { cooldown } from './spells'

// State written after each impact, and what an impact sets off. Values from
// items.cdtb.bin.json 16.24.1, by id.
const energized = ['2015', '3087', '3094', '3095', '6699']

// The clock of Haunting Guise, Liandry's Torment and Riftmaker. Combat ends
// 3 s after the last damage, 4 s for Riftmaker (BuffCounterDuration).
function combat(item: DamageItem, hit: ImpactOutcome) {
  const { counters, time } = hit
  const end = 'combatEnd' + item.id
  const start = 'combatStart' + item.id
  const lasts = item.id === 4633 ? 4 : 3
  if (counters[end] == null) {
    const initial = before(time, lasts) ? stacks(item.stacks ?? 0, lasts === 4 ? 4 : 3) : 0
    counters[start] = initial ? -initial : time
  }
  else if (!before(time, counters[end])) counters[start] = time
  counters[end] = Math.max(counters[end] ?? 0, after(time, lasts))
}

// Stormsurge: DamageThreshold of maximum health within WindowDuration, then
// the strike after DelayDuration. Damage is counted after resistances, shields
// included (`wiki.ts`). A stored share was already counted when it was dealt.
function stormsurge(hit: ImpactOutcome, haste: number): DamageHit | undefined {
  const { counters, time, attacker } = hit
  if (hit.origin === 'stored' || hit.damage <= 0) return
  if (hit.random) refuse('randomHealth')
  const count = counters.surgeCount ?? 0
  counters['surgeAt' + count] = time
  counters['surgeDamage' + count] = hit.damage
  counters.surgeCount = count + 1
  if (before(time, counters.surgeReady ?? 0)) return
  let total = 0
  for (let i = count; i >= 0 && before(time, after(counters['surgeAt' + i]!, 2.5)); i--)
    total += counters['surgeDamage' + i]!
  if (total < 0.25 * hit.target.health) return
  counters.surgeReady = after(time, cooldown(30, haste))
  return { source: '4646', type: 'magic', amount: 125 + 0.1 * attacker.abilityPower, delay: 2 }
}

// Cheap Shot, Dark Harvest and Deathfire Touch read the target at the instant the
// bolt lands. Comet and Scorch are spent on the cast: only a ready one is missed.
// Vile Decay needs a champion ability (Module:ItemData), so the squall never applies it.
const squallRunes: Record<number, string | undefined> = {
  8126: undefined, 8128: undefined, 8229: 'cometReady', 8237: 'scorchReady', 8992: undefined,
}

/** Stormsurge's squall deals spell damage, which also sets off effects this hook does not reach. */
function squall(owner: BuildContext, hit: ImpactOutcome) {
  const ready = (counter: string | undefined) => counter == null || !before(hit.time, hit.counters[counter] ?? 0)
  const luden = owner.build.items.find(item => item.id === 6655)
  if (owner.build.runes.some(rune => rune.id in squallRunes && ready(squallRunes[rune.id]))
    || (luden && luden.active !== false && ready('echoReady'))) refuse('effect')
}

export function itemAfterImpact(owner: BuildContext, hit: ImpactOutcome, itemHaste: number): ImpactEffect {
  const { counters, time } = hit
  const result: ImpactEffect = {}
  if (hit.raw <= 0) return result
  if (owner.side === 'attacker' && hit.source === '4646') squall(owner, hit)
  const hits: DamageHit[] = []
  for (const item of [...owner.build.items].sort((a, b) => a.id - b.id)) {
    if (owner.side === 'target') {
      if (item.id === 4401 && hit.type === 'magic' && hit.origin !== 'stored') {
        // Force of Nature: StackRefreshTimer is one stack per cast instance each second.
        // A stated or known absence of any impairment rules immobilization out.
        if (hit.immobilized !== false && hit.impaired !== false) refuse('timing')
        if (counters.forceStep === hit.step + 1 && before(time, after(counters.forceAt!, 1))) continue
        const live = counters.forceEnd == null
          ? stacks(item.stacks ?? 0, 8)
          : before(time, counters.forceEnd) ? counters.force! : 0
        counters.force = Math.min(8, live + 1)
        counters.forceEnd = after(time, 7)
        counters.forceStep = hit.step + 1
        counters.forceAt = time
      }
      if (item.id === 6665) { // Jak'Sho, combat ends 5 s after the last damage (wiki.ts)
        if (counters.jakStart == null) {
          const initial = before(time, 5) ? stacks(item.stacks ?? 0, 5) : 0
          counters.jakStart = initial ? -initial : time
        }
        else if (!before(time, counters.jakEnd!)) counters.jakStart = time
        counters.jakEnd = after(time, 5)
      }
      continue
    }
    if (item.id === 3147 || item.id === 4633 || item.id === 6653) combat(item, hit)
    // An ability that applies on-hit effects at a fraction: their damage, behind its own hit.
    const onHit = hit.onHitShare ? plainOnHit(item.id, hit, () => hit.healthBefore) : undefined
    if (onHit) hits.push({ ...onHit, amount: onHit.amount * hit.onHitShare! })
    switch (item.id) {
      case 2503: case 2508: case 6653:
        hits.push(...burnHits(owner, item.id, hit))
        break
      case 3116: // Rylai's Crystal Scepter, SlowDuration
        if (spellDamage(hit)) result.controls = [{ kind: 'slow', seconds: 1, source: '3116' }]
        break
      case 3118:
        hits.push(...hatefog(hit))
        break
      case 3071: // basic damage counted its own before landing
        if (hit.type === 'physical' && !hit.onHit) shred(item, hit, 'carve', 5, 0.01)
        break
      case 4628: // the window opens with the hit that revealed the target
        if (hypershot(item, hit)) counters.hypershotUntil = after(time, 6)
        break
      case 4646: {
        const strike = stormsurge(hit, itemHaste)
        if (strike) hits.push(strike)
        break
      }
      case 6676: // The Collector, ExecuteThreshold. Energized damage never executes.
        if (energized.includes(hit.source)) break
        // Whether a delayed share of the target's own counts is not known.
        if (hit.origin === 'stored') {
          if (hit.healthAfter < 0.05 * hit.target.health) refuse('effect')
          break
        }
        result.execute = { source: '6676', below: 0.05 }
        break
      case 6695: // Serpent's Fang keeps the venom for DebuffDuration, never refreshed within it
        if (!before(time, counters.venomUntil ?? 0)) counters.venomUntil = after(time, 3)
        break
      case 8010:
        if (hit.type === 'magic' && abilitySource(hit)) shred(item, hit, 'decay', 4, 0.3)
        break
    }
  }
  if (hits.length) result.hits = hits
  return result
}
