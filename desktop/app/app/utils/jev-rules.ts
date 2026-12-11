import type { ItemRead } from '~/utils/jev-read'
import type { Resist } from '~/utils/jev-needs'
import type { JevSlot } from '~/utils/jev-build'
import type { ItemOption } from '~/utils/sources/model'
import type { Subclass } from '~/utils/jev-classes'
import { MIN_GAMES, damageKind } from '~/utils/jev-build'
import { NOUL_YES } from '~/utils/jev-read'

/**
 * LoLTheory's draft rules (blog.loltheory.gg), those the needs model can
 * hold, as `utils/jev-recommend` and `useJevBuild` apply them. Every number
 * here is theirs; none was measured by us.
 */

/**
 * When a resistance is due: two or more enemies dealing mostly physical damage
 * call for "your first armor item before or during your second item slot"
 * (/what-is-armor-league-of-legends), two or more dealing mostly magic damage
 * for "your first MR item before or during your third item slot"
 * (/what-is-magic-resist-league-of-legends). An item slot is a completed
 * item, boots apart: the articles name Plated Steelcaps and Mercury's Treads
 * apart from the rule, as a marksman's choice.
 */
export const RESIST_DUE: Record<Resist, { enemies: number, by: number }> = {
  physical: { enemies: 2, by: 2 },
  magic: { enemies: 2, by: 3 },
}

/** Minimum damage-weighted share of a team's damage before a resistance can be forced due (matches `LITTLE` in `jev-needs`). */
const MIN_DUE_SHARE = 0.3

/**
 * The resistances the enemy team triggers: enough of its champions dealing
 * mostly that kind of damage, AND the team actually dealing a meaningful share
 * of it (so two low-damage tanks/supports on an 80% AD team do not force MR).
 */
export function duesOf(enemies: { physical: number, magic: number, weight?: number }[]): Resist[] {
  if (!enemies.length) return []
  const count = (resist: Resist) => enemies.filter(enemy => (resist === 'physical' ? enemy.physical > enemy.magic : enemy.magic > enemy.physical)).length
  const totalWeight = enemies.reduce((sum, enemy) => sum + (enemy.weight ?? 1), 0)
  const shareOf = (resist: Resist) => totalWeight > 0
    ? enemies.reduce((sum, enemy) => sum + (enemy.weight ?? 1) * enemy[resist], 0) / totalWeight
    : 0
  return (['physical', 'magic'] as const).filter(resist => count(resist) >= RESIST_DUE[resist].enemies && shareOf(resist) >= MIN_DUE_SHARE)
}

const RESIST_TAG: Record<Resist, string> = { physical: 'Armor', magic: 'SpellBlock' }
const RESIST_TAGS = new Set(Object.values(RESIST_TAG))

/**
 * The resistances due at item slot `slot` (1 the first completed item), the
 * build holding `held`: triggered, the slot at the rule's or past it and at
 * the first its class takes a guard item at (`guardFrom`, `ClassProfile`) —
 * a marksman's fourth: LoLTheory names its resistance apart from the rule's
 * item slots, "Plated Steelcaps for ADCs facing an AD assassin or heavy
 * auto-attacks" (/what-is-armor-league-of-legends), and Guardian Angel at
 * Ashe's second item was the rule's, not the bracket's — and no completed
 * item of that resistance held yet — boots do not count.
 */
export function dueAt(dues: Resist[], slot: number, held: number[], tags: (id: number) => string[], guardFrom = 1): Resist[] {
  return dues.filter(resist => slot >= Math.max(RESIST_DUE[resist].by, guardFrom) && !held.some(id => tags(id).includes(RESIST_TAG[resist]) && !tags(id).includes('Boots')))
}

/**
 * One Grievous Wounds item is enough: "GW is a binary on/off debuff…
 * Multiple simultaneous GW sources do not stack the reduction past 40%"
 * (/grievous-wounds-lol). The game's own item groups (`utils/item-groups`)
 * limit Mortal Reminder only as a Last Whisper item and Thornmail only with
 * Bramble Vest, so nothing else keeps Morellonomicon and Thornmail, or
 * Chempunk Chainsword and Mortal Reminder, out of one build. An item cuts
 * healing where Jev read so — a yes as TypeSafe reads a Noul (`NOUL_YES`):
 * a probability only past even is Jev unsure, not a second Grievous Wounds
 * item to keep out.
 */
const cutsHealing = (id: number, reads: Map<number, ItemRead>) => (reads.get(id)?.antiHeal ?? 0) >= NOUL_YES

/** Whether `id` can join `held` without a second Grievous Wounds item. */
export const healCutFits = (id: number, held: readonly number[], reads: Map<number, ItemRead>): boolean =>
  !cutsHealing(id, reads) || !held.some(other => cutsHealing(other, reads))

/**
 * When boots are finished, for an enchanter (`subclassOf`: Lulu, Soraka,
 * Janna, Nami — the four of LoLTheory's support guide, /how-to-play-support-lol
 * — and Seraphine or Karma on the support lane): "Upgrade boots after your
 * second item, not first" — the boots' timing at its lowest urgency, after
 * the second item; elsewhere Jev's reading of the lane stands.
 */
export function bootsUrgency(urgency: number | null, subclass: Subclass): number | null {
  return subclass === 'Enchanter' ? 0 : urgency
}

/**
 * Riot's tags as an enchanter's build reads them (`ClassProfile.guards`
 * 'support'): a
 * resistance only on a support's item — one with no damage of its own
 * (`damageKind` null: Locket of the Iron Solari, Knight's Vow, Zeke's
 * Convergence, Bandlepipes, Kaenic Rookern). "Locket of the Iron Solari is a
 * support and engage-tank item, not an AP mage item"
 * (/what-is-magic-resist-league-of-legends); Zhonya's Hourglass is a mage's
 * "when an AD assassin has a reliable kill window on you"
 * (/what-is-armor-league-of-legends). A mage's resistance (Zhonya's,
 * Banshee's Veil) guards the enchanter alone, not the carry it plays for:
 * into two physical damage dealers the rule's armor on Seraphine took
 * Zhonya's, the most played of its answers (868 games) — Blitz measures it at
 * −2.8 points of win probability there, Locket at +4.3 (765 games; 16.22,
 * Emerald+). What Jev read of a mage's item, its stasis against burst, still
 * counts; the rule (`dueAt`) and the draft's answers read the tags so.
 */
export const supportResists = (tags: (id: number) => string[]) => (id: number): string[] => {
  const own = tags(id)
  return damageKind(own) ? own.filter(tag => !RESIST_TAGS.has(tag)) : own
}

/**
 * The boots slot offers its three most played pairs, and past them the pairs
 * that answer this draft: Plated Steelcaps "for ADCs facing an AD assassin or
 * heavy auto-attacks" (/what-is-armor-league-of-legends), Mercury's Treads
 * into hard crowd control (/what-is-cc-league-of-legends) — on Caitlyn,
 * Steelcaps are only the fifth pair (626 games), and the rule never had them
 * to choose. Each still needs its games (`MIN_GAMES`); its statistics read as
 * any option's, against the slot's most played.
 */
export function withDraftBoots(slot: JevSlot, boots: ItemOption[], label: (id: number) => string, answers: (id: number) => boolean): JevSlot {
  if (slot.kind !== 'boots') return slot
  const shown = new Set(slot.options.map(option => option.itemIds[0]))
  const extra = boots.filter(pair => pair.games >= MIN_GAMES && !shown.has(pair.itemIds[0]) && answers(pair.itemIds[0]!))
  if (!extra.length) return slot
  return {
    ...slot,
    options: [...slot.options, ...extra.map((pair, index) => ({ key: `o${slot.options.length + index}`, games: pair.games, pickRate: pair.pickRate, winRate: pair.winRate, itemIds: pair.itemIds.slice(0, 1), label: label(pair.itemIds[0]!) }))],
  }
}
