import type { CalculateDamage, Conditions, DamageData, DamageItem, DamageScenario } from '../types'
import type { DamageShop, ShopItem } from './shop'
import { buildCost } from './shop'

export interface Suggestion {
  /** Newly added IDs. Price includes the fixed inventory. */
  ids: number[]
  cost: number
  score: number
}

export interface Search {
  pool: number[]
  slots: number
  budget: number
  objective: 'combo' | 'dps' | 'timeToKill'
  exclude?: number[]
  require?: number[]
  groups?: ShopItem['group'][]
  repeatComponents?: boolean
  limit?: number
}

export interface SearchResult {
  best: Suggestion[]
  evaluated: number
  skipped: number
  reasons: string[]
}

// Resume in a task after the frame callback. Resolving inside rAF alone
// would run the next batch of simulations before the browser could paint.
function yieldFrame() {
  return new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      setTimeout(resolve, 0)
      return
    }
    const frame = requestAnimationFrame(() => {
      clearTimeout(fallback)
      setTimeout(resolve, 0)
    })
    // A minimized webview can suspend frame callbacks indefinitely.
    const fallback = setTimeout(() => {
      cancelAnimationFrame(frame)
      resolve()
    }, 100)
  })
}

// Keep champion inputs (base mana, AS ratio, adaptive tie preference) and
// earned stacks. Inventory-derived quantities must be resolved from scratch.
function inputs(conditions?: Conditions) {
  if (!conditions) return
  const copy = { ...conditions }
  delete copy.itemAttackSpeed
  delete copy.bonusMoveSpeed
  return copy
}

function trial(scenario: DamageScenario, items: DamageItem[]): DamageScenario {
  const { attacker, combo } = scenario
  const runes = attacker.runes.map(rune => rune.id === 8316 ? { id: rune.id } : { ...rune })
  return {
    ...scenario,
    attacker: { ...attacker, items, runes, conditions: inputs(attacker.conditions) },
    combo: combo.map(step => ({ ...step, conditions: inputs(step.conditions) })),
  }
}

/**
 * Exactly 'slots' additions to a fixed inventory, one selected target.
 * Enumerate combinations, never permutations. Yield even rejected branches
 * so a restrictive budget cannot starve the caller's cancellation handler.
 */
export async function searchBuilds(
  query: Search, shop: DamageShop, scenario: DamageScenario, data: DamageData,
  evaluate: CalculateDamage, cancelled: () => boolean = () => false,
): Promise<SearchResult | null> {
  if (cancelled()) return null
  const { slots, budget, objective, limit = 5, repeatComponents = false } = query
  const fixed = scenario.attacker.items.map(item => ({ ...item }))
  const cost = buildCost(shop, fixed)
  const excluded = new Set(query.exclude)
  const required = new Set(query.require)
  if (cost == null || fixed.some(item => excluded.has(item.id))
    || !Number.isInteger(slots) || slots < 1 || slots > 6 - fixed.length
    || !Number.isSafeInteger(budget) || budget < 0 || !Number.isSafeInteger(limit) || limit < 1
    || !['dps', 'combo', 'timeToKill'].includes(objective) || scenario.targets.length !== 1)
    throw new RangeError('build')
  const reasons = new Set<string>()
  const pool = [...new Set(query.pool)].filter((id) => {
    const item = shop.get(id)
    if (!item || excluded.has(id) || (query.groups && !query.groups.includes(item.group))) return false
    // The engine would refuse an item that changed in this patch. Say so
    // without spending the search on the builds that hold it.
    if (!data.review?.items || data.review.items.has(id)) return true
    reasons.add('changedItem:' + id)
    return false
  }).sort((a, b) => a - b)
  // A final shield can depend on AP, HP and heal/shield power. Never
  // silently remove a shield trigger or reuse its old magnitude.
  const shield = scenario.attacker.runes.some(r => r.id === 8401 && (r.active
    || scenario.attacker.conditions?.newShield != null || scenario.combo.some(s => s.conditions?.newShield != null)))
  const best: Suggestion[] = []
  let evaluated = 0
  let skipped = 0
  let batch = 0
  let deadline = 0
  const order = objective === 'timeToKill' ? 1 : -1

  function* candidates(start: number, ids: number[], spent: number): Generator<Suggestion | null> {
    for (let i = start; i < pool.length; i++) {
      const id = pool[i]!
      const row = shop.get(id)!
      const price = spent + row.cost
      const next = [...ids, id]
      const inventory = [...fixed, ...next.map(id => ({ id }))]
      if (price > budget || buildCost(shop, inventory) == null) {
        yield null
        continue
      }
      if (next.length === slots) {
        const fits = [...required].every(wanted => inventory.some(item => item.id === wanted))
        yield fits ? { ids: next, cost: price, score: 0 } : null
      }
      else {
        yield null
        const repeat = repeatComponents && row.group === 'component'
        yield* candidates(repeat ? i : i + 1, next, price)
      }
    }
  }

  for (const candidate of candidates(0, [], cost)) {
    if (!batch || batch >= 8 || performance.now() >= deadline) {
      await yieldFrame()
      deadline = performance.now() + 8
      batch = 0
    }
    if (cancelled()) return null
    batch++
    if (!candidate) continue
    if (shield) {
      skipped++
      reasons.add('stats')
      continue
    }
    const items = [...fixed, ...candidate.ids.map(id => ({ id }))]
    const result = evaluate(trial(scenario, items), data).targets[0]
    const line = objective === 'combo' ? result?.combo : result?.fight
    const score = objective === 'combo' ? result?.combo.total : result?.fight[objective]
    // A combo cut at the kill is no total: the stronger build would show the smaller number.
    const cut = objective === 'combo' && line?.assumptions.includes('untilKill')
    if (line?.state !== 'estimated' || cut || score == null || !Number.isFinite(score)) {
      skipped++
      reasons.add(cut ? 'untilKill'
        : line?.reason ?? (objective === 'timeToKill' && line?.state === 'estimated' ? 'horizon' : 'build'))
      continue
    }
    evaluated++
    candidate.score = score
    best.push(candidate)
    // Enumeration is by ID, so a stable sort also settles equal-cost ties.
    best.sort((a, b) => order * (a.score - b.score) || a.cost - b.cost)
    if (best.length > limit) best.pop()
  }
  return cancelled() ? null : { best, evaluated, skipped, reasons: [...reasons] }
}
