import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { prefill, prefillMarks, prefilledText } from '~/components/damage-calc/defaults'
import { newBoard, scenario } from '~/components/damage-calc/scenario'
import { validConditions } from '~/components/damage-calc/conditions'
import { startingError } from '~/components/damage-calc/starting'
import type { ChampionNumbers, DamageData } from '~/utils/damage'
import { calculateDamage } from '~/utils/damage'
import { kits } from '~/utils/damage/champions'

// What a player sees on picking a champion: the screen's own level, ranks, combo and dummy, over the
// 16.24 files of every linked champion, cut down to the nodes the engine reads.

const patch = '16.24.1'
const folder = resolve(__dirname, '../fixtures/damage-champions')
const files = new Map(readdirSync(folder).map((name) => {
  const file = JSON.parse(readFileSync(resolve(folder, name), 'utf8')) as ChampionNumbers & { id: number }
  return [file.id, file]
}))
const championIds = Object.keys(kits).map(Number).sort((a, b) => a - b)

function picked(championId: number) {
  const board = newBoard(patch)
  board.a.attacker.championId = championId
  prefill(board.a.attacker)
  prefillMarks(board.targets[0]!, championId, 'a')
  return board
}

/** Champions whose opening combo still has no number, with why. Lines only ever leave this list. */
const refused = [
  '90 timing', // Malzahar: R over the visions of E
]

it('covers every champion in both the game files and the calculator', () => {
  expect(championIds).toEqual([...files.keys()].sort((a, b) => a - b))
  expect(championIds.length).toBeGreaterThanOrEqual(112)
})

it('gives the opening combo of every linked champion a number, but for a closed list', () => {
  const failing = championIds.flatMap((id) => {
    const board = picked(id)
    const data: DamageData = { patch, champions: { [id]: files.get(id)! }, resolveBuild: () => ({}) }
    const { combo } = calculateDamage(scenario(board, board.a), data).targets[0]!
    if (combo.reason != null) return [`${id} ${combo.reason}`]
    return Number.isFinite(combo.total) ? [] : [`${id} missing total`]
  })
  expect(failing).toEqual(refused)
})

it('states only what the screen offers, and names each condition', () => {
  for (const id of championIds) {
    const board = picked(id)
    const { attacker } = board.a
    expect(startingError(board), `${id}`).toBeUndefined()
    expect(validConditions(attacker.conditions, id, 'attacker'), `${id}`).toBe(true)
    const text = prefilledText(attacker)
    expect(text, `${id}`).not.toContain('dc.')
    expect(!!text, `${id}`).toBe(!!attacker.conditions)
  }
})

it('accepts starting Fury only in steps of five', () => {
  for (const fury of [0, 5, 95, 100]) expect(validConditions({ fury }, 23, 'attacker')).toBe(true)
  for (const fury of [-5, 1, 2.5, 105]) expect(validConditions({ fury }, 23, 'attacker')).toBe(false)
})

it('stops listing a value the player changed', () => {
  const { attacker } = picked(105).a
  expect(prefilledText(attacker)).not.toBe('')
  attacker.conditions = { fish: 'big' }
  expect(prefilledText(attacker)).toBe('')
})
