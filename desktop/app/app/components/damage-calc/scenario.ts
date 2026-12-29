import type { ChampionStaticListItem, StaticItemData, StaticPerkData, StaticSummonerSpellData } from '#shared/types/static-data'
import type { DamageScenario, DamageTarget, InitialEffect, TargetKind, ComboStep } from '~/utils/damage/types'

export interface Catalogue {
  champions: ChampionStaticListItem[]
  items: Record<number, StaticItemData>
  runes: Record<number, StaticPerkData>
  spells: Record<number, StaticSummonerSpellData>
}
export type Trial = Pick<DamageScenario, 'attacker' | 'crit' | 'combo' | 'rotation'>
export type Side = 'a' | 'b'
// Targets share equipment and health. Only marks belong to the attacking side.
export type BoardTarget = DamageTarget & { marksB?: InitialEffect[] }
export interface Board {
  version: 1
  patch: string
  duration: number
  targets: BoardTarget[]
  a: Trial
  b: Trial | null
}
export const skills = ['Q', 'W', 'E', 'R'] as const
export const actions = ['AA', 'P', ...skills, 'D', 'F'] as const
export const kinds: TargetKind[] = ['dummy', 'squishy', 'bruiser', 'tank', 'champion']
export const stepLimit = 32

export function byId<T extends { id: number }>(entries: T[]): Record<number, T> {
  return Object.fromEntries(entries.map(entry => [entry.id, entry] as const))
}

export function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

/** Editable exercises, never measured champion averages. */
export function target(kind: TargetKind, championId = 22): DamageTarget {
  if (kind === 'champion') return { kind, championId, level: 11, items: [], runes: [], spells: [] }
  const presets = { dummy: [1000, 0, 0], squishy: [1500, 50, 40], bruiser: [2200, 90, 70], tank: [3000, 150, 120] }
  const [health, armor, magicResist] = presets[kind]
  return { kind, health, armor, magicResist }
}

export function newBoard(patch: string): Board {
  return {
    version: 1, patch, duration: 6, targets: [target('dummy')], b: null,
    a: {
      attacker: {
        championId: 99, level: 11, ranks: { Q: 3, W: 1, E: 5, R: 2 },
        items: [], runes: [], spells: [],
      },
      crit: 'never', combo: [{ key: 'Q' }, { key: 'E' }, { key: 'R' }],
    },
  }
}

export function marksKey(side: Side): 'marks' | 'marksB' {
  return side === 'a' ? 'marks' : 'marksB'
}

export function scenario(board: Board, trial: Trial): DamageScenario {
  const targets = board.targets.map(({ marks, marksB, ...shared }) => {
    const active = trial === board.b ? marksB : marks
    return active?.length ? { ...shared, marks: [...active].sort((a, b) => a.key.localeCompare(b.key)) } : shared
  })
  return { ...trial, patch: board.patch, duration: board.duration, targets }
}

/** Manual inventory-dependent numbers cannot be carried into another shop build. */
export function resetSpeeds(trial: Trial) {
  const rotation = [...trial.rotation?.opening ?? [], ...trial.rotation?.priority ?? []]
  for (const entry of [trial.attacker, ...trial.combo, ...rotation]) {
    if (!entry.conditions) continue
    delete entry.conditions.itemAttackSpeed
    delete entry.conditions.bonusMoveSpeed
  }
}

export function moveStep(steps: ComboStep[], from: number, to: number) {
  if (!steps[from] || !steps[to] || from === to) return
  steps.splice(to, 0, steps.splice(from, 1)[0]!)
}

// Champions whose abilities take more points than 5, or an ultimate more than 3.
const deepRanks: Record<number, Partial<Record<typeof skills[number], number>>> = {
  43: { R: 4 }, // Karma
  60: { R: 4 }, // Elise
  76: { R: 4 }, // Nidalee
  77: { Q: 6, W: 6, E: 6, R: 6 }, // Udyr
  126: { Q: 6, W: 6, E: 6 }, // Jayce
  523: { Q: 6, W: 6, E: 6 }, // Aphelios
}

/** A saved rank above the usual limit stays visible. */
export function rankLimit(championId: number, key: typeof skills[number], current: number) {
  if (championId === 126 && key === 'R') return 1
  return Math.max(current, deepRanks[championId]?.[key] ?? (key === 'R' ? 3 : 5))
}

/** Apply free ranks on selection only. Reopening a saved scenario keeps the player's ranks. */
export function startingRanks({ championId, level, ranks }: Trial['attacker'], previousId?: number) {
  const earned = [6, 11, 16].filter(at => level >= at).length
  if (championId === 126) ranks.R = 1
  else if (championId === 60 || championId === 76) ranks.R = 1 + earned
  else if (championId === 150 || previousId === 126 || previousId === 60 || previousId === 76)
    ranks.R = championId === 43 ? 1 + earned : earned
  if (previousId === 126 || championId === 60 || championId === 76 || championId === 150) {
    for (const key of ['Q', 'W', 'E'] as const)
      ranks[key] = Math.min(ranks[key], rankLimit(championId, key, 0))
  }
}

export function minorPatch(patch: string) {
  return patch.split('.').slice(0, 2).join('.')
}

export function comboText(steps: ComboStep[], items: Catalogue['items']) {
  return steps.map(step => step.itemId ? items[step.itemId]?.name || '#' + step.itemId : step.key).join(' → ')
}

export function gold(items: { id: number }[], map: Catalogue['items']) {
  let total = 0
  for (const { id } of items) {
    const item = map[id]
    if (!item || ('priceMissing' in item && item.priceMissing) || !Number.isFinite(item.totalGold)) return null
    total += item.totalGold
  }
  return total
}

export function knownIds(board: Board, catalogue: Catalogue) {
  const champion = (id?: number) => catalogue.champions.some(c => c.championId === id)
  function valid(build: DamageTarget | Trial['attacker']) {
    return (!build.championId || champion(build.championId))
      && (build.items ?? []).every(x => !!catalogue.items[x.id])
      && (build.runes ?? []).every(x => !!catalogue.runes[x.id])
      && (build.spells ?? []).every(id => !!catalogue.spells[id])
  }
  return valid(board.a.attacker) && (!board.b || valid(board.b.attacker)) && board.targets.every(valid)
}
