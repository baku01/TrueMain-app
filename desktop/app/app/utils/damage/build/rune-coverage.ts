import type { BuildContext, EffectContext } from '../types'
import { missingRune } from './rune-state'

// Triggers a rune can see in game but the rotation does not put on its clock.
// Without them a rune would silently add nothing, so the line is refused.
// Ability lists follow the 16.24 tooltips (CommunityDragon champions/{id}.json).

// Shields that can land on the caster. A one-sided duel has no other ally.
const shields = new Set([
  '1E', '25E', '37W', '43E', '61E', '86W', '99W', '111W', '112Q', '131W', '147W', '245W', '412W', '711W',
  '888E', '902E', '64W', '254Q', '254E', '254R', '777W', '875W', '14W', '82W', '106E', '145R',
  '59W', '92E',
  '2W', '3R',
])
// Dashes, leaps, blinks, teleports and stealth exits of the reviewed kits.
const dashes = new Set([
  '126Q:hammer', '60Q:spider', '60E:spider', '150E:mini', '150E:mega', '76W:cougar',
  '4R', '12W', '13R', '18W', '32Q', '42W', '51E', '54R', '57W', '67Q', '81E', '89E', '103R',
  '111Q', '113Q', '115W', '122R', '142R', '201W', '236E', '497W', '497E', '518W', '518R', '711R',
  '55E', '84W', '84E', '84R', '91Q', '91E', '91R', '105Q', '105E', '121E', '121R', '131E', '238W', '238R',
  '245E', '245R', '106Q', '106R', '516E', '516R',
  // Sion's R and Ornn's W lunge forward, so they are asked about too.
  '14R', '516W',
  // Marksmen. Kalista may dash after an attack or Q; Twitch leaves stealth after Q.
  '29Q', '145E', '145R', '360E', '429AA', '429Q', '498R',
  // Fighters.
  '5E', '19Q', '19R', '59Q', '59R', '80W', '80R', '92Q', '92E', '114Q', '164E', '164R', '266E',
  '11Q', '23E', '56R', '120E', '120R', '234W', '234R', '887E',
  // Mages. LeBlanc's R repeats her last basic ability, which may be the dash of W.
  '3E', '3R', '7W', '7R', '79E', '127E', '163R', '893W', '893E', '893R',
  // Only the second Q of Lee Sin and the third of Yone move them; every press of the button is asked about.
  '24Q', '39Q', '58E', '64Q', '64W', '157E', '157R', '254Q', '254R', '777Q', '777E', '777R', '875R',
])

/** A delayed impact keeps its casting form even after a transformation. */
export function runeButton(owner: BuildContext, cast: Pick<EffectContext, 'key' | 'conditions'>) {
  const key = String(owner.championId) + cast.key
  return [60, 76, 126, 150].includes(owner.championId ?? 0) && cast.conditions.form
    ? key + ':' + cast.conditions.form
    : key
}

/** Katarina's dagger step: area damage with on-hit effects. */
export function katarinaDagger(owner: BuildContext, cast: Pick<EffectContext, 'key'>) {
  return owner.championId === 55 && cast.key === 'P'
}

export function shieldsSelf(owner: BuildContext, cast: EffectContext) {
  return shields.has(String(owner.championId) + cast.key) && cast.conditions.selfShield !== false
}

/** Sudden Impact: a movement ability has to say whether it moved. */
export function unmarkedDash(owner: BuildContext, cast: EffectContext) {
  if (cast.conditions.mobility == null && dashes.has(runeButton(owner, cast))) missingRune(
    'This ability can move the champion. Set Mobility triggered for Sudden Impact.',
    'Esta habilidade pode mover o campeão. Informe Mobilidade ativada para Impacto Repentino.',
  )
}
