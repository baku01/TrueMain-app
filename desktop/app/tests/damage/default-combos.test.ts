import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { prefill, prefillMarks, prefilledText } from '~/components/damage-calc/defaults'
import { newBoard, rankLimit, scenario } from '~/components/damage-calc/scenario'
import { choices, validConditions } from '~/components/damage-calc/conditions'
import { comboForms, formAbility } from '~/components/damage-calc/forms'
import { comboCost } from '~/components/damage-calc/mana'
import { boardLink, readBoard } from '~/components/damage-calc/exchange'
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
  expect(championIds.length).toBeGreaterThanOrEqual(115)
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

it('selects the starting form and free ranks without asking for melee range', () => {
  for (const [id, form, rank] of [[60, 'human', 3], [76, 'human', 3], [126, 'cannon', 1], [150, 'mini', 2]] as const) {
    const { attacker } = picked(id).a
    expect(attacker.conditions?.form).toBe(form)
    expect(attacker.ranks.R).toBe(rank)
    expect(choices(id, 'attacker')).not.toHaveProperty('melee')
    expect(choices(id, 'step', 'E')).not.toHaveProperty('form')
    expect(choices(id, 'step', 'Q')).not.toHaveProperty('melee')
  }
  for (const key of ['Q', 'W', 'E'] as const) expect(rankLimit(126, key, 1)).toBe(6)
  expect(rankLimit(126, 'R', 1)).toBe(1)
  expect(picked(150).a.attacker.conditions).not.toHaveProperty('wall')
})

it('uses the form of the button when pricing mana and stops at a mixed combo', () => {
  const trial = picked(126).a
  const jayce = files.get(126)!
  expect(comboCost(trial, jayce)).toBeNull()
  trial.combo = [{ key: 'R' }]
  expect(comboCost(trial, jayce)).toBe(0)
  trial.combo = [{ key: 'Q' }, { key: 'E' }]
  expect(comboCost(trial, jayce)).toBe(65 + 50)
  trial.attacker.conditions = { form: 'hammer' }
  expect(comboCost(trial, jayce)).toBe(40 + 55)
  trial.combo.push({ key: 'R' }, { key: 'Q', conditions: { gate: true } })
  expect(comboForms(trial.combo, trial.attacker)).toEqual(['hammer', 'hammer', 'hammer', 'cannon', 'cannon'])
  expect(comboCost(trial, jayce)).toBeNull()
})

it('keeps paid and free ultimate ranks separate when changing champions', () => {
  const { attacker } = picked(126).a
  for (const [level, rank] of [[1, 1], [6, 2], [11, 3], [16, 4]] as const) {
    attacker.level = level
    attacker.championId = 60
    prefill(attacker, 126)
    expect(attacker.ranks.R).toBe(rank)
    attacker.championId = 150
    prefill(attacker, 60)
    expect(attacker.ranks.R).toBe(rank - 1)
  }
})

it('uses the spell names of the selected form even when the file lists the hammer first', () => {
  const { attacker } = picked(126).a
  const statics = {
    championName: 'Jayce', championIconUrl: null, partype: 'Mana',
    championSpells: { Q: { key: 'Q' as const, name: 'To the Skies! / Shock Blast', iconUrl: 'hammer' } },
  }
  expect(formAbility('Q', statics, attacker)?.name).toContain('Shock Blast')
  expect(formAbility('Q', statics, attacker)?.iconUrl).toBe('')
  expect(formAbility('Q', statics, attacker, 'hammer')?.name).toContain('To the Skies!')
})

it('keeps the transformation and timed marks when sharing a combo', () => {
  const board = picked(150)
  board.targets[0]!.marks = [{ key: 'hyper', stacks: 2, remaining: 3.5 }]
  board.a.combo = [{ key: 'Q' }, { key: 'W', conditions: { form: 'mega' } }, { key: 'R', conditions: { wall: true } }]
  expect(comboForms(board.a.combo, board.a.attacker)).toEqual(['mini', 'mega', 'mega', 'mega'])
  expect(validConditions({ form: 'mega' }, 150, 'step', 'E')).toBe(false)
  board.b = picked(76).a
  board.b.attacker.conditions = { form: 'cougar' }
  board.targets[0]!.marksB = [{ key: 'hunted', stacks: 1, remaining: 4 }]
  expect(readBoard(boardLink(board))).toEqual(board)
})
