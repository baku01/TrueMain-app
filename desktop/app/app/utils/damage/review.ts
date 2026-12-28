import type { Prints } from './fingerprint'
import type { BuildContext, ChampionNumbers, DamageAttacker, DamageScenario, DamageTarget, PatchReview } from './types'
import type { Unwatched } from './wiki'
import { refuse } from './errors'
import { championPrints } from './fingerprint'
import { optionalValue, spellRecord } from './formula'
import { pins } from './pins'
import reviewed from './reviewed.json'
import { unwatched, unwatchedCodes } from './wiki'

export interface Manifest {
  /** Patch the rules were reviewed in, e.g. 16.24. */
  patch: string
  /** By champion id, then `script/calculation`. */
  champions: Record<string, Prints>
  items: Prints
  runes: Prints
  spells: Prints
}

/** Written by scripts/damage-patch.mjs, reviewed by a person. See docs/damage-patch.md. */
export const manifest: Manifest = reviewed

function staleUses(id: number, bin: Record<string, unknown>) {
  const holds = ([, script, name, seconds]: typeof pins[number]) => {
    const ranks = typeof seconds === 'number' ? [seconds, seconds, seconds, seconds, seconds] : seconds
    const numbers = { stats: {}, bin }
    try {
      const own = spellRecord(numbers, script)[name]
      return ranks.every((value, i) => (Array.isArray(own) ? own[i + 1] : optionalValue(numbers, script, name, i + 1)) === value)
    }
    catch {
      return false
    }
  }
  return new Set(pins.filter(pin => pin[0] === id && !holds(pin)).map(pin => pin[4]))
}

/** What the loader attaches to a champion file. A champion outside the manifest has no kit to protect. */
export function reviewChampion(id: number, bin: Record<string, unknown>, known = manifest.champions[id]):
Pick<ChampionNumbers, 'reviewed' | 'changes' | 'stale'> {
  if (!known) return {}
  const now = championPrints(bin)
  const same = new Set(Object.keys(now).filter(key => now[key] === known[key]))
  const changes = [...new Set([...Object.keys(known), ...Object.keys(now)])].filter(key => !same.has(key)).sort()
  return { reviewed: same, changes, stale: staleUses(id, bin) }
}

/** Ids whose print is the reviewed one. A new id is not in the manifest, so it is left out too. */
export function matching(now: Prints, known: Prints): ReadonlySet<number> {
  return new Set(Object.keys(now).filter(id => now[id] === known[id]).map(Number))
}

/** Items, runes and spells keep their numbers in our code: anything that moved is refused by name. */
export function checkBuild(review: PatchReview | undefined, { build, side }: BuildContext) {
  if (!review) return
  const check = (ids: readonly number[], same: ReadonlySet<number> | null, code: string) => {
    for (const id of ids) {
      if (!same) refuse('data')
      if (!same.has(id)) refuse(`${code}:${id}`)
    }
  }
  check(build.items.map(item => item.id), review.items, 'changedItem')
  check(build.runes.map(rune => rune.id), review.runes, 'changedRune')
  // The target casts no summoner spell.
  if (side === 'attacker') check(build.spells, review.spells, 'changedSpell')
}

const watched = (patch: string) => patch === unwatched.patch || patch.startsWith(unwatched.patch + '.')

/** Outside the patch they were read in, values without a file stay in use but are never silent. */
export function unwatchedPremises(patch: string, attacker: DamageAttacker, target: DamageTarget): string[] {
  if (watched(patch)) return []
  const ids = (kind: 'items' | 'runes') => [...attacker[kind], ...target[kind] ?? []].map(({ id }) => id)
  const used: [Unwatched, (number | undefined)[]][] = [
    ['champions', [attacker.championId]], ['items', ids('items')], ['runes', ids('runes')], ['spells', attacker.spells],
  ]
  return used.flatMap(([kind, list]) => unwatchedCodes(kind, list))
}

/** What only the rotation reads. The other lines of the same champion stay without the premise. */
export function rotationPremises({ patch, attacker }: DamageScenario): string[] {
  return watched(patch) ? [] : unwatchedCodes('rotations', [attacker.championId])
}
