import type { BuildContext, ChampionNumbers, DamageHit, EffectContext } from '../types'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { adaptive } from './attributes'
import { abilityDamage } from './item-effects'
import { katarinaDagger, unmarkedDash } from './rune-coverage'
import { harvest } from './rune-domination'
import { runeOnCast } from './rune-impact'
import { resolveRunes } from './rune-resolve'
import { missingRune } from './rune-state'
import { sorcery } from './rune-sorcery'
import { stacks } from './runes'

// Sources: https://wiki.leagueoflegends.com/en-us/ + the named rune.
// All scalings below are for levels 1–18. The extended top-lane level
// table on the wiki includes levels 19–20, not the endpoints used here.
// One stack per cast. The exceptions on the pages: each hit of Renekton's W counts as a use of its own, as do
// the strikes of Pantheon's armed attack and the six of Warwick's R (not the Eternal Hunger riding on them), and
// Zed's Razor Shuriken and Shadow Slash give a stack per hit while his Shadows are out.
const splitCasts = ['238Q', '58W', '80AA', '19R']

/** One entry for each stack of this cast: when it lands, which only Warwick's channel spreads out. */
function electroUses(owner: BuildContext, cast: EffectContext, original: readonly DamageHit[]) {
  const spell = String(owner.championId) + cast.key
  if (splitCasts.includes(spell)) {
    const uses = original.filter(hit => hit.amount > 0 && hit.source !== 'P')
      .map(hit => spell === '19R' ? hit.delay ?? 0 : 0)
    return uses.length ? uses : [0]
  }
  // How many slashes of Zed's E reach the target is not known.
  if (spell === '238E' && ['wShadow', 'rShadow'].some(name => before(cast.time, cast.counters[name] ?? 0))) refuse('effect')
  return [0]
}

function electrocute(owner: BuildContext, cast: EffectContext, original: readonly DamageHit[]): DamageHit | undefined {
  const { counters, attacker, time } = cast
  if (before(time, counters.electroReady ?? 0)) return
  // Electrocute: the first hit sets one deadline for the entire group.
  if (!before(time, counters.electroUntil ?? 0)) {
    counters.electroUntil = after(time, 3)
    counters.electroCount = 0
  }
  const held = counters.electroCount ?? 0
  const uses = electroUses(owner, cast, original)
  counters.electroCount = held + uses.length
  if (counters.electroCount < 3) return
  counters.electroReady = after(time, 20)
  // Unlike adaptive force, compare the scaled contributions. Ties are magic.
  const ad = 0.1 * (attacker.attackDamage - owner.base.attackDamage)
  const ap = 0.05 * attacker.abilityPower
  return {
    type: ad > ap ? 'physical' : 'magic', source: '8112', delay: 0.25 + uses[Math.max(0, 2 - held)]!,
    amount: 70 + 10 * (owner.level - 1) + ad + ap,
  }
}

// Press the Attack. The triggering hit and initial proc precede the buff, which
// `runeOnImpact` reads.
function press(owner: BuildContext, cast: EffectContext, original: readonly DamageHit[], added: DamageHit[], initial?: number) {
  const { counters, attacker, time, step } = cast
  // Ignite ticks and echoes keep combat active even if Press the Attack starts
  // between them. An intervening attack cannot shorten that window.
  for (const hit of added) {
    if (hit.delay) counters.pressBurnUntil = Math.max(counters.pressBurnUntil ?? 0, after(time, hit.delay))
  }
  const expires = after(Math.max(time, counters.pressBurnUntil ?? 0), 5)
  if (before(time, counters.pressUntil ?? 0)) counters.pressUntil = expires
  // Press_the_Attack: area damage with on-hit, Katarina's daggers included, does not count.
  const contacts = katarinaDagger(owner, cast) ? [] : original.filter(h => h.onHit || h.attack)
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
      counters.pressStep = step + 1
      counters.pressAt = time
    }
  }
}

export function runeEffects(
  owner: BuildContext, cast: EffectContext, original: readonly DamageHit[], added: DamageHit[], numbers?: ChampionNumbers,
) {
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
    // Declared for the whole line it would arm every step again.
    if (owner.build.conditions?.mobility === true) missingRune(
      'Set Mobility triggered on the action that moves the champion, not on the attacker.',
      'Informe Mobilidade ativada na ação que move o campeão, não no atacante.',
    )
    unmarkedDash(owner, cast)
    if (flash || rocketbelt || conditions.mobility === true) counters.impactUntil = after(time, 4)
  }
  resolveRunes(owner, cast, original, added)
  runeOnCast(owner, cast, added, numbers)
  if (!first) return
  const keystone = runes.find(r => [8128, 8214, 8229, 8992].includes(r.id))
  if (keystone?.id === 8128) harvest(owner, cast, keystone, original, added)
  else if (keystone) sorcery(owner, cast, keystone.id, original, added)
  for (const { id, active, stacks: initial } of runes) {
    if (first.delay && (id === 8143 || id === 8237 || id === 8112)) refuse('timing')
    if (id === 8005) press(owner, cast, original, added, initial)
    const source = String(id)
    if (id === 8112) { // Electrocute, once per damaging cast, not per missile
      const proc = electrocute(owner, cast, original)
      if (proc) added.push(proc)
    }
    if (id === 8237 && abilityDamage(cast, original) && !before(time, counters.scorchReady ?? 0)) {
      // Scorch
      added.push({ source, type: 'magic', amount: 20 + 20 * progress, delay: 1 })
      counters.scorchReady = after(time, 10)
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
  if (elixir && [...original, ...added].some(h => !before(after(time, h.delay ?? 0), 60))) refuse('timing')
}
