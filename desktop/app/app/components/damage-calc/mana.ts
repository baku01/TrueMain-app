import type { ChampionStaticData } from '#shared/types/static-data'
import type { AbilityKey, ChampionNumbers, ManaState } from '~/utils/damage/types'
import { activations, roles } from '~/utils/damage/champions/activation'
import { formNames, startingForm, switchesOnR } from './forms'
import { skills, type Trial } from './scenario'

// Jayce's root spell list contains the hammer spells.
const cannon = { Q: 'JayceShockBlast', W: 'JayceHyperCharge', E: 'JayceAccelerationGate' }

// Patch 16.24: the current cost is mSpell.manaValues. The older mSpell.mana array
// is stale on some spells (Tristana Q, Syndra E, Brand E), so it is never read.
function binCost(numbers: ChampionNumbers, script: string, rank: number) {
  const spells = Object.values(numbers.bin ?? {}).flatMap((entry) => {
    const { mScriptName, mSpell } = (entry ?? {}) as { mScriptName?: unknown, mSpell?: { manaValues?: { values?: unknown[] } } }
    return mSpell && String(mScriptName).toLowerCase() === script.toLowerCase() ? [mSpell] : []
  })
  const cost = spells.length === 1 ? spells[0]?.manaValues?.values?.[rank - 1] : undefined
  return typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? cost : null
}

function rankCost(key: AbilityKey, rank: number, numbers?: ChampionNumbers, details?: ChampionStaticData | null) {
  if (!rank) return null
  if (numbers?.bin) {
    const root = Object.entries(numbers.bin).find(([path]) => path.toLowerCase().endsWith('/characterrecords/root'))?.[1]
    const names = (root as { spellNames?: unknown } | undefined)?.spellNames
    const path = Array.isArray(names) && names[skills.indexOf(key)]
    const script = typeof path === 'string' && path.split('/').pop()
    const current = script ? binCost(numbers, script, rank) : null
    if (current != null) return current
  }
  // Some spells carry no manaValues. Use Data Dragon's cost for the same patch.
  const burn = details?.championSpells[key]?.costBurn?.split('/')
  const value = burn?.[burn.length === 1 ? 0 : rank - 1]
  if (!value?.trim()) return null
  const cost = Number(value)
  return Number.isFinite(cost) && cost >= 0 ? cost : null
}

// The damage engine models hits independently of resource spending. Only compare
// the listed up-front costs. A recast or a toggle may not pay the initial cost.
export function comboCost({ attacker, combo }: Trial, numbers?: ChampionNumbers, details?: ChampionStaticData | null) {
  let sum = 0
  const used = new Set<AbilityKey>()
  const id = attacker.championId
  const form = startingForm(attacker)
  // A stance switch is free. Do not price a mixed sequence from a single set of spells.
  if (switchesOnR(id) && combo.some(step => step.key === 'R'))
    return combo.some(step => ['Q', 'W', 'E'].includes(step.key)) ? null : 0
  for (const step of combo) {
    const key = skills.find(skill => step.key === skill)
    if (!key) continue
    if (formNames[id]) {
      if (!form || (step.conditions?.form != null && step.conditions.form !== form)) return null
      if (id === 150) continue
      if (form === 'spider' || form === 'cougar') return null
    }
    // A passive as a step casts nothing, so it has no cost to read.
    if (roles[attacker.championId + key] === 'passive') continue
    if ((attacker.championId === 30 && key === 'E') || (attacker.championId === 32 && key === 'W')
      || (attacker.championId === 222 && key === 'Q')) return null
    if (used.has(key)) {
      const policy = activations[attacker.championId]?.[skills.indexOf(key)]
      if (policy !== 'F' && !(policy === 'H' && key !== 'R')) return null
      if (attacker.championId === 161 && key === 'Q') return null
    }
    used.add(key)
    const cost = form === 'cannon' && key !== 'R' && numbers
      ? binCost(numbers, cannon[key], attacker.ranks[key])
      : rankCost(key, attacker.ranks[key], numbers, form ? null : details)
    if (cost == null) return null
    sum += cost
  }
  return sum
}

export function manaBudget(
  trial: Trial, pool?: ManaState, numbers?: ChampionNumbers, details?: ChampionStaticData | null,
) {
  if (!pool || pool.maximum <= 0) return
  const cost = comboCost(trial, numbers, details)
  if (cost === 0 && !pool.bonus && trial.attacker.mana === undefined) return
  return { ...pool, cost, short: cost != null && pool.available < cost }
}
