import { expect, it } from 'vitest'
import { declared, declareText } from '~/components/damage-calc/declare'
import type { Conditions, DamageResult, DamageScenario } from '~/utils/damage/types'

const line = (key: string, reason: string) => ({ key, reason })
const result = (lines: [string, string][], combo: string) => ({
  targets: [{ lines: lines.map(([key, reason]) => line(key, reason)), combo: line('combo', combo), fight: line('fight', 'fight') }],
}) as unknown as DamageResult
const scenario = (championId: number, conditions?: Conditions, combo: { key: string, conditions?: Conditions }[] = []) =>
  ({ attacker: { championId, conditions }, combo }) as unknown as DamageScenario
const reasons = (value: DamageResult) => {
  const { lines, combo, fight } = value.targets[0]!
  return [...lines.map(row => row.reason), combo.reason, fight.reason]
}

it('names the unstated condition on the button and on the combo that presses it', () => {
  const refused = result([['Q', 'rank'], ['E', 'variant']], 'variant')
  expect(reasons(declared(refused, scenario(8, undefined, [{ key: 'Q' }, { key: 'E' }]))))
    .toEqual(['rank', 'declare:8:charged', 'declare:8:charged', 'fight'])
  // Stated, the same refusal has another cause and keeps its own words.
  expect(reasons(declared(refused, scenario(8, { charged: false }, [{ key: 'E' }]))))
    .toEqual(['rank', 'variant', 'variant', 'fight'])
})

it('reads the step conditions for the combo and the attacker ones for the button', () => {
  const refused = result([['E', 'variant']], 'variant')
  expect(reasons(declared(refused, scenario(8, undefined, [{ key: 'E', conditions: { charged: true } }]))))
    .toEqual(['declare:8:charged', 'variant', 'fight'])
})

it('lists every condition a button still needs', () => {
  expect(reasons(declared(result([['R', 'variant']], 'timing'), scenario(34, undefined, [{ key: 'R' }]))))
    .toEqual(['declare:34:fullyFormed,ticks', 'timing', 'fight'])
})

it('asks for the stones only on the buttons that set them off', () => {
  expect(reasons(declared(result([['Q', 'variant'], ['W', 'stacks']], 'stacks'),
    scenario(163, undefined, [{ key: 'E' }, { key: 'W' }]))))
    .toEqual(['declare:163:workedGround', 'declare:163:stones', 'declare:163:stones', 'fight'])
  expect(declareText('declare:163:workedGround')).toContain('state it on the step')
  expect(declareText('declare:7:mimic')).toContain('R copies')
})

it('names the same key by what it does on each champion', () => {
  expect(reasons(declared(result([['W', 'variant']], 'variant'), scenario(266, undefined, [{ key: 'W' }]))))
    .toEqual(['declare:266:tether', 'declare:266:tether', 'fight'])
  expect(declareText('declare:266:tether')).toContain('W chain holds')
  expect(declareText('declare:498:feathersHit')).toContain('E feathers through the target')
})
