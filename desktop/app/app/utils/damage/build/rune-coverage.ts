import type { BuildContext, EffectContext } from '../types'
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
