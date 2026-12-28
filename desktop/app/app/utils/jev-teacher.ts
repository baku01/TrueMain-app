import type { CompositionBuildRequest, CompositionSlot } from '~/types/build'
import type { JevSlot, Names } from '~/utils/jev-build'
import type { RankedSlot } from '~/utils/jev-recommend'
import type { BuildOptions } from '~/utils/sources/model'
import { fitsWith } from '~/utils/item-groups'
import { localInvoke, type LocalCall } from '~/utils/jev'
import { DEVIATE } from '~/utils/jev-recommend'
import { edgesOf } from '~/utils/jev-stats'
import { CORE_ITEMS, WORLD_ATLAS, closestCore, coreSlot, firstSlots, laidBuild, laterSlot, laterSlotNumbers, roomFor, standardCore } from '~/utils/jev-build'

/** The buyer is always token zero, opponents always start at token five, even in an incomplete draft. */
function teacherBoard(championId: number, request: CompositionBuildRequest) {
  const side = (players: CompositionSlot[], length: number) =>
    Array.from({ length }, (_, i) => players[i] ?? { championId: 0, position: '' })
  const players = [
    { championId, position: request.position },
    ...side(request.allies.filter(ally => ally.championId !== championId), 4),
    ...side(request.enemies, 5),
  ]
  return { champions: players.map(player => player.championId), roles: players.map(player => player.position) }
}

/** Simulate purchases sequentially within the selected source. Keep the most played
 * option for non-purchases and slots outside Teacher's item vocabulary. Never take
 * an option that wins credibly less than the most played (`DEVIATE.worse`), the rule
 * Jev's own picks follow: Teacher orders purchases, it does not see their results. */
export async function teacherBuild(championId: number, request: CompositionBuildRequest, options: BuildOptions, names: Names, consumable: (id: number) => boolean, call: LocalCall) {
  const board = teacherBoard(championId, request)
  const rank = (slot: JevSlot): RankedSlot => {
    const standard = slot.options[0]!
    return { slot, standard, scored: {}, pick: standard, teacherRanks: {} }
  }
  const ranked = firstSlots(options, names, consumable, request.position === 'UTILITY' ? WORLD_ATLAS : undefined).map(rank)
  const pick = (name: string) => ranked.find(entry => entry.slot.name === name)?.pick ?? null
  const standard = (name: string) => ranked.find(entry => entry.slot.name === name)?.standard ?? null
  const page = pick('runes')?.page
  const runes = page ? [page.primaryKeystoneId, page.primaryStyleId, page.secondaryStyleId, page.statOffense, page.statFlex, page.statDefense] : []
  const choose = async (entry: RankedSlot, items: number[], slot: number) => {
    const candidates = entry.slot.options.map(option => option.itemIds[0]!)
    if (candidates.length < 2) return
    const order = await localInvoke<number[]>('jev_teacher_rank', { ...board, items, runes, slot, candidates }, call)
    const recognized = order.filter(value => candidates.includes(value))
    entry.teacherRanks = Object.fromEntries(entry.slot.options.flatMap((option) => {
      const index = recognized.indexOf(option.itemIds[0]!)
      return index < 0 ? [] : [[option.key, index + 1]]
    }))
    const edges = edgesOf(entry.slot.options, entry.slot.kind === 'boots' ? 'boots' : 'item')
    entry.pick = recognized
      .map(id => entry.slot.options.find(option => option.itemIds[0] === id)!)
      .find(option => (edges[option.key] ?? 0) > DEVIATE.worse) ?? entry.standard
  }

  const boots = ranked.find(entry => entry.slot.kind === 'boots')
  const core: number[] = []
  const later: number[] = []
  const room = roomFor(pick('starter')?.itemIds ?? []) - (boots ? 1 : 0)
  // The model simulates boots at minute nine, before its first completed item.
  if (boots) await choose(boots, [], 0)
  const held = () => [...core, ...(boots?.pick.itemIds ?? []), ...later]
  const buy = async (slot: JevSlot | null, target: number[]) => {
    if (!slot) return
    const open = slot.options.filter(option => option.itemIds.every(id => fitsWith(id, held())))
    if (!open.length) return
    const entry = rank({ ...slot, options: open })
    await choose(entry, held(), core.length + later.length + 1)
    ranked.push(entry)
    target.push(...entry.pick.itemIds)
  }
  for (let index = 0; index < CORE_ITEMS && core.length < room; index++) {
    await buy(coreSlot(options, index, core, names), core)
  }
  const follows = closestCore(options.cores, core)
  for (const number of laterSlotNumbers(options, follows)) {
    if (core.length + later.length >= room) break
    await buy(laterSlot(options, follows, number, held(), names), later)
  }

  const source = standardCore(options.cores).slice(0, room)
  const sourceFollows = closestCore(options.cores, source)
  const sourceLater: number[] = []
  for (const number of laterSlotNumbers(options, sourceFollows)) {
    if (source.length + sourceLater.length >= room) break
    const slot = laterSlot(options, sourceFollows, number, [...source, ...(standard('boots')?.itemIds ?? []), ...sourceLater], names)
    if (slot) sourceLater.push(...slot.options[0]!.itemIds)
  }
  return { ranked, jevBuild: laidBuild(pick, core, later), standardBuild: laidBuild(standard, source, sourceLater) }
}
