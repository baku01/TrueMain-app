import type { BuildContext, DamageHit, EffectContext } from '../types'
import { after, before } from '../clock'
import { numeric, refuse } from '../errors'
import { amplifiable } from './amplification'
import { adaptive } from './attributes'
import { abilityDamage } from './item-effects'
import { cheapShotGaps, unmarkedDash } from './rune-coverage'
import { harvest } from './rune-domination'
import { resolveRunes } from './rune-resolve'
import { axiom, sorcery } from './rune-sorcery'
import { stacks } from './runes'

// Sources: https://wiki.leagueoflegends.com/en-us/ + the named rune.
// All scalings below are for levels 1–18. The extended top-lane level
// table on the wiki includes levels 19–20, not the endpoints used here.
function electrocute(owner: BuildContext, cast: EffectContext): DamageHit | undefined {
  const { counters, attacker, time } = cast
  if (before(time, counters.electroReady ?? 0)) return
  // Electrocute: the first hit sets one deadline for the entire group.
  if (!before(time, counters.electroUntil ?? 0)) {
    counters.electroUntil = after(time, 3)
    counters.electroCount = 0
  }
  counters.electroCount = (counters.electroCount ?? 0) + 1
  if (counters.electroCount < 3) return
  counters.electroReady = after(time, 20)
  // Unlike adaptive force, compare the scaled contributions. Ties are magic.
  const ad = 0.1 * (attacker.attackDamage - owner.base.attackDamage)
  const ap = 0.05 * attacker.abilityPower
  return {
    type: ad > ap ? 'physical' : 'magic', source: '8112', delay: 0.25,
    amount: 70 + 10 * (owner.level - 1) + ad + ap,
  }
}

function threshold(cast: EffectContext, hits: DamageHit[], below: boolean) {
  const fraction = cast.currentHealth / cast.target.health
  // Coup de Grace and Cut Down cannot switch sides of their threshold
  // during a cast with just one immediate, eligible damage instance.
  const stable = below ? fraction < 0.4 : fraction <= 0.6
  if (!stable && hits.some((h, i) => amplifiable(h) && (h.delay || i))) refuse('timing')
  return below ? fraction < 0.4 : fraction > 0.6
}

// Press the Attack. The triggering hit and initial proc precede the buff.
function press(owner: BuildContext, cast: EffectContext, original: readonly DamageHit[], added: DamageHit[], initial?: number) {
  const { counters, attacker, time } = cast
  const boosted = before(time, counters.pressUntil ?? 0)
  // Ignite ticks keep combat active even if Press the Attack starts
  // between ticks. An intervening attack cannot shorten that window.
  for (const hit of added) {
    if (hit.delay && !amplifiable(hit))
      counters.pressBurnUntil = Math.max(counters.pressBurnUntil ?? 0, after(time, hit.delay))
  }
  const expires = after(Math.max(time, counters.pressBurnUntil ?? 0), 5)
  if (boosted) {
    if ([...original, ...added].some(h => h.delay && amplifiable(h))) refuse('timing')
    counters.pressUntil = expires
  }
  const contacts = original.filter(h => h.onHit || h.attack)
  if (contacts.length && !before(time, counters.pressReady ?? 0)) {
    if (contacts.length > 1 || contacts.some(h => h.delay)) refuse('timing')
    const count = !before(time, counters.pressExpires ?? 4) ? 0 : counters.pressCount ?? stacks(initial ?? 0, 2)
    counters.pressExpires = after(time, 4)
    counters.pressCount = (count + 1) % 3
    if (count === 2) {
      if (original.length > 1 || added.length) refuse('timing')
      const ad = attacker.attackDamage - owner.base.attackDamage
      added.push({
        type: adaptive(ad, attacker.abilityPower, owner), source: '8005',
        amount: 40 + 120 * (owner.level - 1) / 17,
      })
      counters.pressUntil = expires
      counters.pressReady = after(time, 6)
    }
  }
  return boosted ? 0.08 : 0
}

export function runeEffects(owner: BuildContext, cast: EffectContext, original: readonly DamageHit[], added: DamageHit[]) {
  const { time, counters, conditions } = cast
  const runes = owner.build.runes
  const elixir = runes.some(r => r.id === 8313 && r.active)
  if (elixir && !before(time, 60)) refuse('timing')
  const progress = (owner.level - 1) / 17
  const first = [...original, ...added].find(h => h.amount > 0)
  // Teleport reports mobility on arrival. Dashes during the cooldown
  // cannot arm a future hit, even if the four-second window would overlap.
  if (runes.some(rune => rune.id === 8143) && !before(time, counters.impactReady ?? 0)) {
    const flash = (cast.key === 'D' && owner.build.spells[0] === 4)
      || (cast.key === 'F' && owner.build.spells[1] === 4)
    // Sudden_Impact#Notes: Supersonic dashes before the missiles hit.
    const rocketbelt = cast.key === 'item' && cast.itemId === 3152
    unmarkedDash(owner, cast)
    if (flash || rocketbelt || conditions.mobility === true) counters.impactUntil = after(time, 4)
  }
  resolveRunes(owner, cast, original, added)
  if (!first) return 0
  let bonus = 0
  const keystone = runes.find(r => [8128, 8214, 8229, 8992].includes(r.id))
  if (keystone?.id === 8128) harvest(owner, cast, keystone, original, added)
  else if (keystone) sorcery(owner, cast, keystone.id, original, added)
  for (const { id, active, stacks: initial } of runes) {
    if (first.delay && (id === 8126 || id === 8143 || id === 8237 || id === 8112)) refuse('timing')
    if (id === 8005) bonus += press(owner, cast, original, added, initial)
    const source = String(id)
    if (id === 8112) { // Electrocute, once per damaging cast, not per missile
      const proc = electrocute(owner, cast)
      if (proc) added.push(proc)
    }
    if (id === 8237 && abilityDamage(cast, original) && !before(time, counters.scorchReady ?? 0)) {
      // Scorch
      added.push({ source, type: 'magic', amount: 20 + 20 * progress, delay: 1 })
      counters.scorchReady = after(time, 10)
    }
    if (id === 8126 && !before(time, counters.cheapReady ?? 0)) { // Cheap Shot
      const controlled = before(time, counters.slowEnd ?? 0) || before(time, counters.lockEnd ?? 0)
      const cc = conditions.ccImmune ? false : controlled || (conditions.impaired ?? active)
      if (typeof cc !== 'boolean') refuse('passive')
      if (cc) {
        // The defender sees the target inventory only after the attacking hook.
        if (controlled) counters.runeNeedsControl = 1
        added.push({ source, type: 'true', amount: 10 + 35 * progress })
        counters.cheapReady = after(time, 4)
      }
    }
    if (id === 8143 && !before(time, counters.impactReady ?? 0)) { // Sudden Impact
      // The caller marks a qualifying dash, blink or stealth exit.
      if (active == null && conditions.mobility == null && counters.impactUntil == null) refuse('passive')
      if (active) counters.impactUntil ??= 4
      if (before(time, counters.impactUntil ?? 0)) {
        added.push({ source, type: 'true', amount: 20 + 60 * progress })
        counters.impactReady = after(time, 10)
      }
    }
  }
  // Rune procs above are later impacts too, so Cheap Shot is checked last.
  if (runes.some(r => r.id === 8126)) cheapShotGaps(owner, cast, original, added)
  const hits = [...original, ...added]
  if (elixir && hits.some(h => !before(after(time, h.delay ?? 0), 60))) refuse('timing')
  if (runes.some(r => r.id === 8224)) bonus += axiom(owner, cast, original, added)
  if (!hits.some(amplifiable)) return 0
  for (const { id } of runes) {
    if (id === 8014 && threshold(cast, hits, true)) bonus += 0.08 // Coup de Grace
    if (id === 8017 && threshold(cast, hits, false)) bonus += 0.08 // Cut Down
    if (id === 8299) { // Last Stand, attacker HP is not the target's HP
      const hp = numeric(conditions.attackerHealthFraction, 'stats')
      if (hp <= 0 || hp > 1) refuse('stats')
      if (hp <= 0.3) bonus += 0.11
      else if (hp < 0.6) refuse('variant') // intermediate breakpoints not certified
    }
  }
  return bonus
}
