import type { DamageData, DamageResult, DamageComparison } from '~/utils/damage/types'
import { calculateDamage, compareDamage, loadDamageData } from '~/utils/damage'
import { byId, copy, newBoard, scenario, target, type Board, type Catalogue, type Side } from '~/components/damage-calc/scenario'
import { inspectBoard } from '~/components/damage-calc/exchange'
import { quickAbilities } from '~/utils/ability-data'
import { DDRAGON, toItemsMap, type ItemListResponse } from '~/utils/static-data'
import { getActiveLocale } from '#common/utils/i18n'
import { kitItemGroups, RIFT_SPELLS } from '~/utils/kit-items'
import { createResolveBuild } from '~/utils/damage/build'

interface Results {
  a: DamageResult
  b?: DamageResult
  differences?: DamageComparison['differences']
}

/** The only inputs are the manual board and patch assets. Never subscribe to a game session. */
export function useDamageScenario() {
  const roster = useChampionStatics()
  const assets = useStaticData()
  const board = useState<Board>('damage-board-v1', () => newBoard(roster.patch.value))
  const side = ref<Side>('a')
  const selected = ref(0)
  const current = computed(() => (side.value === 'b' && board.value.b) || board.value.a)
  const enemy = computed({
    get: () => board.value.targets[selected.value]!,
    set: value => board.value.targets.splice(selected.value, 1, value),
  })
  const shopItems = computed(() => {
    const map = assets.items.value
    const groups = kitItemGroups(map)
    return byId(Object.values(map).filter(item => groups.has(item.id)))
  })
  const perks = computed(() => {
    const tree = assets.runeTree.value
    if (!tree) return {}
    const ids = new Set([...tree.shardSlots.flat(), ...tree.styles.flatMap(style => [...style.keystones, ...style.subRows.flat()])])
    return byId(Object.values(tree.perks).filter(perk => ids.has(perk.id)))
  })
  const catalogue = computed<Catalogue>(() => ({
    champions: [...roster.champions.value.values()].map(c => ({
      championId: c.id, name: roster.nameOf(c.id), iconUrl: roster.portraitOf(c.id) ?? '',
    })),
    items: shopItems.value,
    spells: byId(Object.values(assets.summoners.value).filter(spell => RIFT_SPELLS.includes(spell.id))),
    runes: perks.value,
  }))
  const champion = computed(() => current.value.attacker.championId)
  watch([() => board.value.a.attacker.championId, () => board.value.b?.attacker.championId, roster.loaded], ([a, b, ready]) => {
    if (!ready) return
    void assets.loadChampion(a)
    if (b && b !== a) void assets.loadChampion(b)
  }, { immediate: true })
  const details = computed(() => assets.championStatic(champion.value))
  const abilities = computed(() => quickAbilities(details.value))

  function open(value: Board) {
    selected.value = 0
    side.value = 'a'
    board.value = copy(value)
  }

  function compare() {
    if (!board.value.b) {
      board.value.b = copy(board.value.a)
      for (const opponent of board.value.targets) {
        if (opponent.marks) opponent.marksB = copy(opponent.marks)
      }
    }
    side.value = 'b'
  }

  function discardB() {
    side.value = 'a'
    board.value.b = null
    for (const opponent of board.value.targets) delete opponent.marksB
  }

  function addTarget(duplicate: boolean) {
    if (board.value.targets.length >= 6) return
    board.value.targets.push(duplicate ? copy(enemy.value) : target('dummy'))
    selected.value = board.value.targets.length - 1
  }

  function removeTarget() {
    if (board.value.targets.length === 1) return
    const index = selected.value
    selected.value = Math.max(0, index - 1)
    board.value.targets.splice(index, 1)
  }

  const numbers = shallowRef<DamageData>()
  const revision = ref(0)
  // The effect parser reads en_US stat labels. The editor keeps the player's language.
  const english = shallowRef<Catalogue['items']>()
  const shopError = ref(false)
  const shopPending = ref(false)
  watch([roster.patch, revision], async ([patch], _, invalidate) => {
    if (getActiveLocale() === 'en' || !patch) return
    let stale = false
    invalidate(() => { stale = true })
    shopError.value = false
    shopPending.value = true
    english.value = undefined
    try {
      const file = await $fetch<ItemListResponse>(DDRAGON + '/' + patch + '/data/en_US/item.json', { timeout: 10000, retry: 1 })
      if (!stale) english.value = toItemsMap(file, patch)
    }
    catch {
      if (!stale) shopError.value = true
    }
    finally {
      if (!stale) shopPending.value = false
    }
  }, { immediate: true })
  const engineItems = computed(() => getActiveLocale() === 'en' ? assets.items.value : english.value ?? {})
  const data = computed<DamageData | undefined>(() => {
    const raw = numbers.value
    if (!raw) return undefined
    const resolveBuild = createResolveBuild(raw.patch, engineItems.value, assets.runeTree.value, raw.champions)
    return { ...raw, resolveBuild }
  })
  const pending = ref(false)
  const failure = ref(false)
  const rosterError = roster.failed
  const ids = computed(() => {
    const { a, b, targets } = board.value
    return [...new Set([a.attacker.championId, b?.attacker.championId, ...targets.map(x => x.championId)]
      .filter((id): id is number => !!id))].sort((x, y) => x - y)
  })
  const request = computed(() => [roster.patch.value, revision.value, ...ids.value].join(':'))
  const partialData = computed(() => !!numbers.value && ids.value.some(id => !numbers.value?.champions[id]?.bin))
  watch(request, async (_, __, invalidate) => {
    const patch = roster.patch.value
    let stale = false
    invalidate(() => { stale = true })
    board.value.patch = patch
    numbers.value = undefined
    failure.value = false
    pending.value = !!patch
    if (!patch) return
    const wanted = ids.value
    try {
      const loaded = await loadDamageData(patch, wanted)
      if (stale) return
      if (loaded.patch !== patch || !wanted.some(id => loaded.champions[id])) failure.value = true
      else numbers.value = loaded
    }
    catch {
      if (!stale) failure.value = true
    }
    finally {
      if (!stale) pending.value = false
    }
  }, { immediate: true })

  function retry() {
    assets.retry()
    revision.value++
    void assets.loadChampion(champion.value)
  }

  const invalid = computed(() => {
    const result = inspectBoard(JSON.stringify(board.value))
    if (typeof result === 'string') return result === 'invalidFile' ? 'invalid' : result
    return null
  })
  const valid = computed(() => !invalid.value)
  const results = computed<Results | null>(() => {
    const input = board.value
    const numbers = data.value
    if (!valid.value || !numbers || numbers.patch !== input.patch) return null
    try {
      const a = scenario(input, input.a)
      return input.b ? compareDamage(a, scenario(input, input.b), numbers) : { a: calculateDamage(a, numbers) }
    }
    catch {
      return null
    }
  })

  // A different patch or loadout can lower the cap. Validate against a neutral
  // target before replacing the editor, without sharing any of the saved inputs.
  async function verifyMana(value: Board) {
    const ids = [value.a, value.b].flatMap(trial =>
      trial?.attacker.mana == null ? [] : [trial.attacker.championId])
    if (!ids.length) return
    const patch = value.patch
    const raw = await loadDamageData(patch, [...new Set(ids)])
    if (roster.patch.value !== patch || raw.patch !== patch) return 'verifyMana'
    const resolveBuild = createResolveBuild(patch, engineItems.value, assets.runeTree.value, raw.champions)
    for (const trial of [value.a, value.b]) {
      if (!trial || trial.attacker.mana == null) continue
      const input = scenario(value, trial)
      input.attacker = { ...input.attacker }
      delete input.attacker.mana
      input.targets = [target('dummy')]
      const pool = calculateDamage(input, { ...raw, resolveBuild }).targets[0]?.mana
      if (!pool) return 'verifyMana'
      if (trial.attacker.mana > pool.maximum) return 'invalidMana'
    }
  }

  const canShare = computed(() => valid.value && (['a', 'b'] as const).every(key =>
    board.value[key]?.attacker.mana == null || results.value?.[key]?.targets.some(t => !!t.mana)))

  return {
    board, side, current, selected, enemy, catalogue, details, abilities, data, results, valid,
    open, compare, discardB, addTarget, removeTarget, retry, failure, pending, rosterError,
    engineItems, partialData, invalid, championStatic: assets.championStatic, verifyMana, canShare,
    catalogueError: computed(() => assets.unavailable.value || shopError.value),
    cataloguePending: computed(() => assets.pending.value || shopPending.value),
  }
}
