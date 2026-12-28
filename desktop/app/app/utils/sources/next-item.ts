import type { NextItemCandidate, NextItemOrderStep, NextItemRequest, NextItemResponse } from '~/utils/next-item'
import type { Provider } from '~/utils/sources'
import type { SourceBuildStep } from '~/utils/draft-build'
import type { StaticItemData } from '#shared/types/static-data'
import type { BuildOptions } from '~/utils/sources/model'
import type { Champion } from '~/composables/useChampionStatics'
import { isBoots } from '~/utils/blitz/builds'
import { readProMatches } from '~/utils/blitz/pro'
import { draftBuildFromOptions, enemyBuiltSituations, enemySituation, proShares } from '~/utils/draft-build'
import { fitsWith } from '~/utils/item-groups'
import { championTraits, liveItems } from '~/utils/sources/champions'

/**
 * The in-game next item (and the overlay's) from the source Settings picked,
 * in the shape TrueMain's next-item endpoint answers: the build for this game
 * as the draft reads it (`utils/draft-build.ts` — the source's measured
 * build, read against the enemy team and the pros), walked against what the
 * player holds. The next item is the build's first one not yet finished; the
 * boots come at their step. A step the enemy team moved says which situation did.
 */
const READ_FACTOR = 1.6

/** Items that turn into another once their quest is done: held as the one they became, they still count as bought. */
const TRANSFORMED: Record<number, number> = { 3042: 3004, 3040: 3003, 3121: 3119, 2530: 2526 }
/** Base item id for transformed items and Ornn masterwork upgrades (`32xxxx`). */
const baseItemId = (id: number) => TRANSFORMED[id] ?? (id >= 320000 && id < 330000 ? id - 320000 : null)
/** A completed item's least price: what is held under it is a component or a starter, not a slot of the build. */
const COMPLETED_GOLD = 2000

function candidate(step: SourceBuildStep, games: number): NextItemCandidate {
  const share = games > 0 ? step.games / games : 0
  return {
    itemId: step.itemId,
    share,
    baseShare: step.reason ? share / READ_FACTOR : share,
    games: step.games,
    wins: 0,
    reasons: step.reason ? [{ axis: step.reason.axis, bucket: step.reason.bucket, factor: READ_FACTOR }] : [],
  }
}

/** The source data for one game's board, kept while the board does not change: enemy item purchases recompute synchronously without refetching. */
const boards = new Map<string, Promise<{ options: BuildOptions, traits: Map<number, Champion>, items: Record<number, StaticItemData>, pros: Map<number, number> } | null>>()

function boardFor(provider: Provider, championId: number, body: NextItemRequest) {
  const opponent = body.enemies.find(enemy => enemy.position === body.position)?.championId ?? null
  const key = `${championId}|${body.position}|${opponent ?? ''}`
  let answer = boards.get(key)
  if (!answer) {
    answer = (async () => {
      const [options, traits, items, pros] = await Promise.all([
        provider.options(championId, body.position, opponent),
        championTraits(),
        liveItems(),
        readProMatches(championId, body.position).catch(() => []),
      ])
      if (!options) return null
      return { options, traits, items, pros: proShares(pros, opponent, items) }
    })()
    // A board no source answered is asked again at the next read, not kept empty for the game.
    answer.then((board) => {
      if (!board) boards.delete(key)
    }).catch(() => boards.delete(key))
    boards.set(key, answer)
    // A handful of boards a session: the oldest goes first.
    if (boards.size > 8) boards.delete(boards.keys().next().value!)
  }
  return answer
}

export async function nextItemFromSource(provider: Provider, championId: number, body: NextItemRequest, signal?: AbortSignal): Promise<NextItemResponse> {
  const board = await boardFor(provider, championId, body)
  if (signal?.aborted) throw new DOMException('Next item read cancelled', 'AbortError')
  const empty = { championId, position: body.position, patch: null, build: null, boots: null, order: [], situation: {} }
  if (!board) return empty
  const opponent = body.enemies.find(enemy => enemy.position === body.position)?.championId ?? null
  const enemies = body.enemies.map(enemy => enemy.championId).sort((a, b) => a - b)
  const situations = [
    ...enemySituation(enemies, board.traits, opponent),
    ...enemyBuiltSituations(body.enemies, board.items, body.position),
  ]
  const rawSteps = draftBuildFromOptions(board.options, situations, board.items, board.pros)
  if (!rawSteps.length) return empty
  const held = new Set(body.items.flatMap((id) => {
    const base = baseItemId(id)
    return base ? [id, base] : [id]
  }))
  const hasBoots = body.items.some(id => isBoots(id) && id !== 1001)
  const done = (step: SourceBuildStep) => (step.isBoots ? hasBoots : held.has(step.itemId))
  const steps = withOffListItems(rawSteps, body.items, held, board.items, done)
  const next = steps.find(step => !done(step)) ?? null
  const order: NextItemOrderStep[] = steps.map(step => ({
    itemId: step.itemId,
    isBoots: step.isBoots,
    state: done(step) ? 'Completed' : step === next ? 'Next' : 'Upcoming',
  }))
  const lastHeld = [...steps].reverse().find(step => !step.isBoots && done(step))?.itemId ?? 0
  const nextItem = steps.find(step => !step.isBoots && !done(step))
  const boots = steps.find(step => step.isBoots)
  const games = board.options.games
  const slot = (step: SourceBuildStep | undefined) => (step
    ? { parentItemId: lastHeld, onTree: true, branchGames: games, patchWindow: 1, candidates: [candidate(step, games)] }
    : null)
  return {
    championId,
    position: body.position,
    patch: board.options.patch,
    build: slot(nextItem),
    boots: boots && !hasBoots ? slot(boots) : null,
    order,
    situation: Object.fromEntries(situations.map(entry => [entry.axis, entry.bucket])),
  }
}

/**
 * A completed item the player bought that the build does not list takes a
 * slot of it, as it does in their inventory: it is drawn done, ahead of what
 * is left to buy, and the build's last item still to buy makes room for it.
 */
function withOffListItems(steps: SourceBuildStep[], bought: number[], held: Set<number>, items: Record<number, StaticItemData>, done: (step: SourceBuildStep) => boolean): SourceBuildStep[] {
  const listed = new Set(steps.map(step => step.itemId))
  const components = new Set(steps.flatMap(step => recipeOf(step.itemId, items)))
  const extra = [...new Set(bought)].filter((itemId) => {
    const item = items[itemId]
    const base = baseItemId(itemId)
    return item && !listed.has(itemId) && (base === null || !listed.has(base)) && !components.has(itemId)
      && !isBoots(itemId) && item.totalGold >= COMPLETED_GOLD && held.has(itemId)
  })
  if (!extra.length) return steps
  const out = [...steps]
  for (const itemId of extra) {
    const at = out.findIndex(step => !step.isBoots && !done(step))
    const step: SourceBuildStep = { itemId, isBoots: false, games: 0, pros: null, reason: null }
    if (at === -1) {
      out.push(step)
      continue
    }
    out.splice(at, 0, step)
    // Prefer dropping an upcoming item that conflicts with the off-list item's exclusive group (e.g. Lifeline / Last Whisper).
    const conflict = out.findIndex(entry => !entry.isBoots && !done(entry) && entry !== step && !fitsWith(entry.itemId, [itemId]))
    const drop = conflict !== -1 ? conflict : out.findLastIndex(entry => !entry.isBoots && !done(entry) && entry !== step)
    if (drop !== -1) out.splice(drop, 1)
  }
  return out
}

/** Every component under an item, all the way down its recipe. */
function recipeOf(itemId: number, items: Record<number, StaticItemData>): number[] {
  const from = items[itemId]?.from ?? []
  return from.flatMap(id => [id, ...recipeOf(id, items)])
}
