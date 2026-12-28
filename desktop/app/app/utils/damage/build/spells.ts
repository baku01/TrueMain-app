import type { BuildContext, BuildCooldowns, ControlRequest, DamageAttacker, DamageHit, EffectContext } from '../types'
import { RIFT_SPELLS } from '~/utils/kit-items'
import { after, before } from '../clock'
import { refuse } from '../errors'

export function validateSpells(ids: number[]) {
  if (ids.length > 2 || new Set(ids).size !== ids.length || ids.some(id => !RIFT_SPELLS.includes(id)))
    refuse('summoner')
}

// https://wiki.leagueoflegends.com/en-us/Ability_haste#Other_types_of_haste
export function cooldown(seconds: number, haste: number) {
  return seconds * 100 / (100 + haste)
}

// Data Dragon 16.24.1 summoner.json: Exhaust, Flash and Ignite. Smite works on
// charges, and the others have no value here.
const spellSeconds: Record<number, number> = { 3: 240, 4: 300, 14: 180 }

// Spell Thief fires three bolts on every summoner spell once W is learned.
// https://wiki.leagueoflegends.com/en-us/Spell_Thief
const thief = (owner: BuildContext) => owner.championId === 142 && (owner.build as Partial<DamageAttacker>).ranks?.W !== 0

/** Cooldowns of D and F for a rotation. A spell without one stays out of it. */
export function spellCooldowns(owner: BuildContext, haste: number): Pick<BuildCooldowns, 'D' | 'F'> {
  const found: Pick<BuildCooldowns, 'D' | 'F'> = {}
  if (thief(owner)) return found
  for (const [index, key] of (['D', 'F'] as const).entries()) {
    const seconds = spellSeconds[owner.build.spells[index] ?? 0]
    if (seconds) found[key] = cooldown(seconds, haste)
  }
  return found
}

// Janna's kit reads the movement speed of the build alone, so it cannot
// include what Ghost or Heal add after the cast.
export function checkSpellSpeed(owner: BuildContext, cast: EffectContext, hits: readonly DamageHit[], pt: boolean) {
  if (owner.championId === 40 && cast.counters.spellSpeed && hits.some(h => h.source === 'P')) {
    refuse(pt
      ? 'A passiva da Janna não inclui a velocidade de movimento de Fantasma ou Curar.'
      : 'Janna’s passive does not include movement speed from Ghost or Heal.')
  }
}

// Slows of a summoner spell, at base duration: the engine applies tenacity and
// starts them after their own hit. https://wiki.leagueoflegends.com/en-us/Smite
// (upgraded versions, 2 s) and /Exhaust (3 s).
export function spellControls(owner: BuildContext, cast: EffectContext): ControlRequest[] {
  const { key } = cast
  if (key !== 'D' && key !== 'F') return []
  const id = owner.build.spells[key === 'D' ? 0 : 1]
  const seconds = id === 3 ? 3 : id === 11 ? 2 : 0
  return seconds ? [{ kind: 'slow', seconds, source: key }] : []
}

export function castSpell(owner: BuildContext, cast: EffectContext, haste: number, pt: boolean): DamageHit[] {
  const { key, counters, time, conditions } = cast
  if (key !== 'D' && key !== 'F') return []
  const id = owner.build.spells[key === 'D' ? 0 : 1]
  if (!id) refuse('summoner')
  if (thief(owner)) {
    refuse(pt
      ? 'Os mísseis do W da Zoe ao usar um feitiço de invocador não são calculados.'
      : 'Zoe’s W bolts from casting a summoner spell are not calculated.')
  }
  // Check the slot before rune effects can observe even a zero-damage cast.
  if (id !== 11) {
    const slot = 'summoner' + key
    if (before(time, counters[slot] ?? 0)) refuse('timing')
    const seconds = spellSeconds[id]
    counters[slot] = seconds == null ? Infinity : after(time, cooldown(seconds, haste))
  }
  if (id === 14) {
    // The patch files carry no champion damage for Ignite. Level table and
    // tick timing come from https://wiki.leagueoflegends.com/en-us/Ignite
    // No server tick phase in an offline scenario. Use the earliest first tick.
    const amount = owner.level <= 5 ? 14 + (owner.level - 1) * 4 : 30 + (owner.level - 5) * 5
    return Array.from({ length: 5 }, (_, i) => ({
      type: 'true', amount, delay: i * 1.056, source: key, periodic: true,
    }))
  }
  if (id === 11) {
    // The patch files carry no champion damage for Smite. The 40 comes from
    // https://wiki.leagueoflegends.com/en-us/Smite. Base Smite cannot target champions.
    if (conditions.smite !== 'unleashed' && conditions.smite !== 'primal') refuse('summoner')
    if (counters.smiteUsed) refuse('stacks') // no charge timeline
    counters.smiteUsed = 1
    return [{ type: 'true', amount: 40, source: key }]
  }
  // A Teleport step is the arrival itself. Rune effects read the condition.
  if (id === 12) conditions.mobility = true
  if (id === 6 || id === 7) counters.spellSpeed = 1
  // Cleanse, Exhaust, Flash, Ghost, Heal, Teleport and Barrier deal no
  // outgoing damage. Defender spell casts are not part of the combo.
  return []
}
