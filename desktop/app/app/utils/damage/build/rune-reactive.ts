import type { BuildContext, ControlKind, DamageHit, DamageRune, Impact, ImpactOutcome } from '../types'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { findRune as find, missingRune, procSource as proc } from './rune-state'

// Runes that answer what happens in a fight: values and readings for
// `rune-impact`. Values: CommunityDragon 16.24 game/perks.cdtb.bin.json;
// conditions: the rune's name on https://wiki.leagueoflegends.com/en-us/.

/** On the target: the three attacks or spells after the one that triggered it, each this much less, after resistances. */
export const bonePlating = {
  casts: 3,
  duration: 1.5,
  cooldown: 55,
  block: (level: number) => 30 + 30 * (level - 1) / 17,
}

/** On the target: armor and magic resist while crowd controlled and after. */
export const unflinching = { resist: 10, after: 2 }

/** Haste of the basic abilities only (Q, W, E). */
export const legendHaste = { basicHaste: (stacks: number) => 1.5 * Math.min(10, stacks) }

/** Haste of R only; one stack each enemy champion taken down. */
export const ultimateHunter = { ultimateHaste: (stacks: number) => 6 + 5 * Math.min(5, stacks) }

/** Bone Plating's block of this hit, or why it cannot be told. */
export function plating(owner: BuildContext, impact: Impact) {
  const { counters, time, step, source } = impact
  if (!before(time, counters.boneUntil ?? 0) || !(counters.boneLeft! > 0)) return
  if (proc(source)) missingRune(
    'Bone Plating against damage over time or an effect’s own damage is not known.',
    'Não se sabe como o Osso Revestido reduz dano contínuo ou de efeitos.',
  )
  const seen = counters['bone:' + step]
  if (counters.boneStep === step + 1 || seen === 2) missingRune(
    'How Bone Plating counts a second hit of the same cast is not known.',
    'Não se sabe como o Osso Revestido conta um segundo golpe da mesma conjuração.',
  )
  if (seen) return
  if (impact.shieldBefore > 0) missingRune(
    'The order of Bone Plating and a shield is not known.',
    'A ordem entre o Osso Revestido e o escudo não é conhecida.',
  )
  return bonePlating.block(owner.level)
}

/** Armor and magic resist while crowd controlled, by any kind, and 2 s after. */
export function unflinched(impact: Impact) {
  const { counters, time, controls, controlsKnown, impaired } = impact
  if (controls.length || impaired) {
    counters.unflinchSeen = time
    return true
  }
  // `control.ts` keeps the end of each kind under `cc:`, slows and disables also under their own name.
  const recent = Object.entries(counters).some(([name, end]) =>
    (name.startsWith('cc:') || name === 'slowEnd' || name === 'lockEnd' || name === 'unflinchSeen')
    && before(time, after(end, unflinching.after)))
  if (recent) return true
  if (!controlsKnown) refuse('passive')
  return false
}

// wiki.leagueoflegends.com/en-us/Cheap_Shot: the target must already be impaired, so the
// hit that applies a control never sees its own. Cripple does not count.
const cheapKinds = new Set<ControlKind>([
  'slow', 'root', 'stun', 'charm', 'fear', 'taunt', 'sleep', 'airborne', 'suppress', 'stasis',
  'polymorph', 'silence', 'disarm',
])
const cheapUnsure = new Set<ControlKind>(['blind', 'ground', 'nearsight', 'drowsy', 'berserk'])

export function cheapShot(owner: BuildContext, rune: DamageRune, outcome: ImpactOutcome): DamageHit | undefined {
  const { counters, time, source, key, conditions, controls } = outcome
  if (source === '8126' || conditions.ccImmune || before(time, counters.cheapReady ?? 0)) return
  // Proc damage does not trigger it. What an item active or a summoner spell counts as is not known.
  if (proc(source) && key !== 'item' && source !== 'D' && source !== 'F') return
  // The user may declare the target impaired, on the step or on the rune. An inactive rune declares nothing.
  const stated = outcome.impaired || (conditions.impaired === undefined && rune.active === true)
  if (!controls.some(kind => cheapKinds.has(kind))) {
    if (controls.some(kind => cheapUnsure.has(kind))) refuse('passive')
    if (!stated) {
      // Unknown is not free. A step declared free is the one thing that settles it.
      if (!outcome.controlsKnown && conditions.impaired !== false) refuse('passive')
      // Glacial Augment's rays outlast the immobilization by three seconds and are not timed.
      if (find(owner, 8351) && counters.lockEnd != null && before(time, after(counters.lockEnd, 3))) refuse('passive')
      return
    }
  }
  if (proc(source)) refuse('passive')
  counters.cheapReady = after(time, 4)
  return { source: '8126', type: 'true', amount: 10 + 35 * (owner.level - 1) / 17 }
}
