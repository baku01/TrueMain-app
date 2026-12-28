import type { BuildContext, DamageHit, EffectContext } from '../types'
import { after, before } from '../clock'
import { abilityDamage } from './item-effects'
import { missingRune } from './rune-state'

// Triggers a rune can see in game but the rotation does not put on its clock.
// Without them a rune would silently add nothing, so the line is refused.
// Ability lists follow the 16.24 tooltips (CommunityDragon champions/{id}.json).

// Shields that can land on the caster. A one-sided duel has no other ally.
const shields = new Set([
  '1E', '25E', '37W', '43E', '61E', '86W', '99W', '111W', '112Q', '147W', '412W', '711W', '888E', '902E',
])
// Dashes, leaps, blinks, teleports and stealth exits of the reviewed kits.
const dashes = new Set([
  '4R', '12W', '13R', '18W', '32Q', '42W', '51E', '54R', '57W', '67Q', '81E', '89E', '103R',
  '111Q', '113Q', '115W', '122R', '142R', '201W', '236E', '497W', '497E', '518W', '518R', '711R',
])
// Abilities whose slow or immobilization starts with their hit (control.ts).
const controls = new Set(['25Q', '51E', '54Q', '89Q', '99E', '99Q', '103E', '113E'])

export function shieldsSelf(owner: BuildContext, cast: EffectContext) {
  return shields.has(String(owner.championId) + cast.key) && cast.conditions.selfShield !== false
}

/** Sudden Impact: a movement ability has to say whether it moved. */
export function unmarkedDash(owner: BuildContext, cast: EffectContext) {
  if (cast.conditions.mobility == null && dashes.has(String(owner.championId) + cast.key)) missingRune(
    'This ability can move the champion. Set Mobility triggered for Sudden Impact.',
    'Esta habilidade pode mover o campeão. Informe Mobilidade ativada para Impacto Repentino.',
  )
}

// Seconds of the 16.24 item slows applied by this cast (item.json).
function itemSlow(owner: BuildContext, cast: EffectContext, original: readonly DamageHit[], added: DamageHit[]) {
  const { counters } = cast
  const has = (id: number) => owner.build.items.some(item => item.id === id)
  // Rylai's Crystal Scepter, Serylda's Grudge (below half health, not timed here)
  let seconds = (has(3116) || has(6694)) && abilityDamage(cast, original) ? 1 : 0
  // Blade of the Ruined King: every third attack on a champion
  if (has(3153) && original.some(hit => hit.attack || hit.onHit)) {
    counters.runeBork = ((counters.runeBork ?? 0) + 1) % 3
    if (!counters.runeBork) seconds = Math.max(seconds, 1)
  }
  // Iceborn Gauntlet's frost field, Stridebreaker's active
  if (added.some(hit => hit.source === '6662')) seconds = Math.max(seconds, 2)
  if (cast.key === 'item' && cast.itemId === 6631) seconds = 3
  return seconds
}

/** Cheap Shot: call after every damaging cast, once its hits are all listed. */
export function cheapShotGaps(owner: BuildContext, cast: EffectContext, original: readonly DamageHit[], added: DamageHit[]) {
  const { counters, conditions, time } = cast
  if (conditions.ccImmune) return
  const slow = itemSlow(owner, cast, original, added)
  const delays = [...original, ...added].map(hit => hit.delay ?? 0)
  // A procced or cooling Cheap Shot cannot miss anything here.
  if (!before(time, counters.cheapReady ?? 0)) {
    // Glacial Augment's rays outlast the immobilization by three seconds.
    const glacial = owner.build.runes.some(rune => rune.id === 8351)
      && counters.lockEnd != null && before(time, after(counters.lockEnd, 3))
    const applies = slow > 0 || (original.length > 0 && controls.has(String(owner.championId) + cast.key))
    // An earlier silence, blind or other untimed control may still be on the
    // target. Only a "target impaired" answer, on the step or for the whole
    // combo, settles it.
    const earlier = counters.earlierControl && conditions.impaired == null
    if (earlier || glacial || before(time, counters.runeSlowUntil ?? 0)
      || (applies && delays.some(delay => delay > 0))) {
      missingRune(
        'A slow or control this rotation does not time may let Cheap Shot trigger. Set whether the target is impaired.',
        'Uma lentidão ou controle sem tempo nesta rotação pode ativar Golpe Desleal. Informe se o alvo está sob controle.',
      )
    }
  }
  if (!slow) return
  const landed = after(time, Math.max(0, ...original.map(hit => hit.delay ?? 0)))
  counters.runeSlowUntil = Math.max(counters.runeSlowUntil ?? 0, after(landed, slow))
}
