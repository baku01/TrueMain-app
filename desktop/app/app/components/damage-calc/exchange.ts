import type { Board } from './scenario'
import { validConditions } from './conditions'
import { actions, kinds, skills, stepLimit } from './scenario'
import { startingError } from './starting'

export const maxBytes = 48 * 1024
const prefix = 'truemain://damage/v1#'
type Fields = Record<string, unknown>

function fields(x: unknown, allowed: string[]): x is Fields {
  return typeof x === 'object' && !!x && !Array.isArray(x) && Object.keys(x).every(k => allowed.includes(k))
}

function range(x: unknown, low = 0, high = 100000): x is number {
  return typeof x === 'number' && Number.isFinite(x) && x >= low && x <= high
}

const id = (x: unknown): x is number => range(x, 1, 999999) && Number.isInteger(x)
const level = (x: unknown) => range(x, 1, 18) && Number.isInteger(x)
const list = (x: unknown, max: number, valid: (v: unknown) => boolean) =>
  Array.isArray(x) && x.length <= max && x.every(valid)

function effect(x: unknown) {
  return fields(x, ['id', 'active', 'stacks']) && id(x.id)
    && (x.active === undefined || typeof x.active === 'boolean')
    && (x.stacks === undefined || (range(x.stacks) && Number.isInteger(x.stacks)))
}

const buildKeys = ['championId', 'level', 'items', 'runes', 'spells', 'conditions']
function equipped(x: Fields) {
  return id(x.championId) && validConditions(x.conditions, x.championId, 'ranks' in x ? 'attacker' : 'target')
    && level(x.level) && list(x.items, 6, effect)
    && list(x.runes, 9, effect) && list(x.spells, 2, id)
}

function opponent(x: unknown) {
  if (!fields(x, ['kind', 'currentHealth', 'shield', 'health', 'armor', 'magicResist', 'marks', 'marksB', ...buildKeys])
    || !kinds.some(k => k === x.kind) || (x.shield !== undefined && !range(x.shield))
    || (x.currentHealth !== undefined && !range(x.currentHealth, 1))) return false
  if (x.kind === 'champion') return equipped(x) && x.health === undefined && x.armor === undefined && x.magicResist === undefined
  return buildKeys.every(k => x[k] === undefined) && range(x.health, 1) && range(x.armor, -1000)
    && range(x.magicResist, -1000) && (x.currentHealth === undefined || x.currentHealth <= x.health)
}

const rotationKeys = actions.filter(key => key !== 'P') as string[]

// An item no longer worn stays readable: only the rotation is then refused.
function rotationRow(x: unknown, championId: number) {
  return fields(x, ['key', 'itemId', 'conditions', 'uses', 'healthBelow'])
    && (x.key === 'item' ? id(x.itemId) : x.itemId === undefined && rotationKeys.includes(String(x.key)))
    && (x.uses === undefined || (range(x.uses, 1, 512) && Number.isInteger(x.uses)))
    && (x.healthBelow === undefined || range(x.healthBelow, 0.01, 1))
    && validConditions(x.conditions, championId, 'step', String(x.key))
}

function rotation(x: unknown, championId: number) {
  if (x === undefined) return true
  const row = (v: unknown) => rotationRow(v, championId)
  if (!fields(x, ['opening', 'priority']) || !list(x.priority, 13, row)) return false
  // One priority row per button.
  const buttons = (x.priority as Fields[]).map(v => String(v.key) + String(v.itemId))
  return new Set(buttons).size === buttons.length && (x.opening === undefined || list(x.opening, stepLimit, row))
}

function trial(x: unknown) {
  if (!fields(x, ['attacker', 'crit', 'combo', 'rotation'])
    || !['always', 'average', 'never'].some(c => c === x.crit)) return false
  const a = x.attacker
  if (!fields(a, [...buildKeys, 'ranks', 'initial', 'mana']) || !equipped(a) || !Array.isArray(a.items)) return false
  const { ranks, items, championId } = a
  return rotation(x.rotation, Number(championId))
    && fields(ranks, [...skills]) && skills.every(k => range(ranks[k], 0, 6) && Number.isInteger(ranks[k]))
    && list(x.combo, stepLimit, step =>
      fields(step, ['key', 'itemId', 'delay', 'conditions']) && validConditions(step.conditions, Number(championId), 'step', String(step.key))
      && (step.delay === undefined || range(step.delay, 0, 120))
      && (step.key === 'item' ? items.some(item => item.id === step.itemId) : step.itemId === undefined && actions.some(k => k === step.key)))
}

/** Only the versioned, numeric editor state crosses the clipboard boundary. No URLs, names or computed results. */
export function inspectBoard(input: string) {
  if (input.length > maxBytes) return 'invalidFile'
  try {
    const text = input.trim()
    const x: unknown = JSON.parse(text.startsWith(prefix) ? atob(text.slice(prefix.length)) : text)
    if (!fields(x, ['version', 'patch', 'a', 'b', 'targets', 'duration']) || x.version !== 1
      || typeof x.patch !== 'string' || !/^\d{1,3}\.\d{1,3}(?:\.\d{1,3})?$/.test(x.patch)
      || !range(x.duration, 1, 120) || !Array.isArray(x.targets) || !x.targets.length
      || !list(x.targets, 6, opponent) || !trial(x.a) || (x.b !== null && !trial(x.b))) return 'invalidFile'
    const board = x as unknown as Board
    return startingError(board) ?? board
  }
  catch {
    return 'invalidFile'
  }
}

export function readBoard(input: string): Board | null {
  const result = inspectBoard(input)
  return typeof result === 'string' ? null : result
}

export function boardLink(board: Board) {
  const text = JSON.stringify(board)
  if (!readBoard(text)) throw new Error('Invalid scenario')
  return prefix + btoa(text)
}
