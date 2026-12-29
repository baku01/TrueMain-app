import { expect, it } from 'vitest'
import { shieldsSelf, unmarkedDash } from '~/utils/damage/build/rune-coverage'
import type { BuildContext, EffectContext } from '~/utils/damage/types'

const who = (championId: number) => ({ side: 'attacker', championId }) as unknown as BuildContext
const press = (key: string) => ({ key, conditions: {} }) as unknown as EffectContext

it('asks Sudden Impact about the dashes of the new skirmishers and mages', () => {
  const dashes = [
    [11, 'Q'], [23, 'E'], [56, 'R'], [120, 'E'], [120, 'R'], [234, 'W'], [234, 'R'], [887, 'E'],
    [3, 'E'], [3, 'R'], [7, 'W'], [7, 'R'], [79, 'E'], [127, 'E'], [163, 'R'], [893, 'W'], [893, 'E'], [893, 'R'],
  ] as const
  for (const [id, key] of dashes) expect(() => unmarkedDash(who(id), press(key)), id + key).toThrow()
})

it('knows the shields of Olaf and Galio', () => {
  expect(shieldsSelf(who(2), press('W'))).toBe(true)
  expect(shieldsSelf(who(3), press('R'))).toBe(true)
})
