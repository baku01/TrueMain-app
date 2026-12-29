import type { BuildContext, DamageHit, EffectContext, Impact } from '../types'
import { after, before, elapsed } from '../clock'
import { numeric, refuse } from '../errors'
import { adaptive } from './attributes'
import { abilityDamage } from './item-effects'
import { runeButton } from './rune-coverage'
import { missingRune } from './rune-state'

// Damage categories, not the number of targets selected in the calculator.
// wiki.leagueoflegends.com/en-us/Deathfire_Touch and Axiom_Arcanist.
// Spell effects on the ability pages. Takedown is both an attack and a single-target spell.
const single = new Set(['1Q', '17Q', '25Q', '31R', '63Q', '81Q', '81E', '86R', '103E', '122R',
  '60Q:human', '60Q:spider', '76Q:human', '76Q:cougar', '126E:hammer', '150E:mini'])
const area = new Set(['1W', '1R', '22W', '25R', '31Q', '31W', '55P', '63W', '81R', '99Q', '99E', '99R',
  '103Q', '115Q', '115W', '115E', '115R', '122Q',
  '60W:human', '76W:cougar', '76E:cougar', '126Q:hammer', '126Q:cannon',
  '150Q:mini', '150Q:mega', '150W:mega', '150E:mega', '150R:mega'])
const periodic = new Set(['17R', '21E', '25W', '75R', '76W:human', '126W:hammer'])

function category(owner: BuildContext, cast: Pick<EffectContext, 'key' | 'conditions'>) {
  const supplied = cast.conditions.runeDamageKind
  if (supplied === 'single' || supplied === 'area' || supplied === 'periodic') return supplied
  const key = runeButton(owner, cast)
  if (single.has(key)) return 'single'
  if (area.has(key)) return 'area'
  if (periodic.has(key)) return 'periodic'
  return refuse('variant')
}

// Axiom applies only to damage of the ultimate itself.
export function axiom(owner: BuildContext, hit: Pick<Impact, 'key' | 'source' | 'conditions'>) {
  if (hit.key !== 'R' || hit.source !== 'R') return 0
  const kind = category(owner, hit)
  if (kind === 'periodic') refuse('variant')
  return kind === 'area' ? 0.08 : 0.12
}

// Deathfire Touch keeps its first snapshot on refresh. Only append new
// ticks, keeping the original cadence even for an off-grid reapplication.
function burn(owner: BuildContext, cast: EffectContext, added: DamageHit[], amount: number) {
  const { time, counters } = cast
  const kind = category(owner, cast)
  const until = after(time, kind === 'single' ? 4 : kind === 'area' ? 2 : 1)
  if (!before(time, counters.burnEnd ?? 0)) {
    counters.burnStart = time
    counters.burnLast = time
    counters.burnTick = amount
  }
  else if (before(until, counters.burnEnd!)) refuse('timing')
  counters.burnEnd = until
  for (let at = after(counters.burnLast!, 0.5); !before(until, at); at = after(at, 0.5)) {
    const hot = before(after(counters.burnStart!, 3), at)
    added.push({ source: '8992', type: 'magic', delay: elapsed(at, time), amount: counters.burnTick! * (hot ? 1.75 : 1) })
    counters.burnLast = at
  }
}

// 16.24 perks.json. Comet and Aery travel times from the respective
// wiki pages. Aery's return flight depends on position and pickup.
export function sorcery(owner: BuildContext, cast: EffectContext, id: number, original: readonly DamageHit[], added: DamageHit[]) {
  const { attacker, counters, time, conditions } = cast
  const level = (owner.level - 1) / 17
  const ad = attacker.attackDamage - owner.base.attackDamage
  const ap = attacker.abilityPower
  const source = String(id)
  if (id === 8214) {
    if (cast.key === 'D' || cast.key === 'F') return
    if ([...original, ...added].some(h => h.delay)) refuse('timing')
    if (before(time, counters.aeryBack ?? 0)) return
    if (counters.aeryUnknown) missingRune('Set Aery’s return flight time.', 'Informe o tempo de voo de volta de Aery.')
    const flight = conditions.aeryReturn
    if (flight == null) counters.aeryUnknown = 1
    else if (numeric(flight, 'timing') < 0) refuse('timing')
    counters.aeryBack = after(after(time, 2.45), Number(flight ?? 0))
    added.push({
      source, type: adaptive(ad, ap, owner), amount: 10 + 40 * level + 0.1 * ad + 0.05 * ap, delay: 0.45,
    })
    return
  }
  if (!abilityDamage(cast, original)) return
  if (original.some(h => h.delay)) refuse('timing')
  if (id === 8992) {
    if (original.length !== 1) refuse('timing')
    burn(owner, cast, added, 1.5 + 4.5 * level + 0.035 * ad + 0.0125 * ap)
  }
  if (id === 8229 && !before(time, counters.cometReady ?? 0)) {
    if (conditions.cometDistance == null) missingRune('Set Arcane Comet’s distance.', 'Informe a distância do Cometa Arcano.')
    const distance = numeric(conditions.cometDistance, 'form')
    if (distance < 0) refuse('form')
    const factor = 1 + Math.min(1, distance / 750)
    counters.cometReady = after(time, 20 - 12 * level)
    added.push({
      source, type: 0.1 * ad > 0.05 * ap ? 'physical' : 'magic', delay: 0.825,
      amount: (15 + 85 * level + 0.1 * ad + 0.05 * ap) * factor,
    })
  }
}
