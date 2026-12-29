import { expect, it } from 'vitest'
import { calculateSpell, levelValue } from '~/utils/damage/formula'
import { baseStats } from '~/utils/damage/stats'
import mordekaiser from '../fixtures/damage-champions/mordekaiser.json'

it.each([
  [1, 0], [9, 0], [10, 7], [18, 63],
])('reads the omitted starting value of Mordekaiser Q at level %i', (level, bonus) => {
  const base = baseStats(mordekaiser, level)
  const input = { numbers: mordekaiser, level, base, stats: base }
  // Rank one without bonus AD or AP. Isolation multiplies the entire hit.
  expect(calculateSpell(input, 'MordekaiserQ', 'QDamage', 1)).toBe(80 + bonus)
  expect(calculateSpell(input, 'MordekaiserQ', 'EmpoweredDamageTooltip', 1)).toBeCloseTo((80 + bonus) * 1.3)
})

it('rejects an invalid starting value even when the first breakpoint comes later', () => {
  const part = {
    __type: 'ByCharLevelBreakpointsCalculationPart',
    mBreakpoints: [{ mLevel: 10, mBonusPerLevelAtAndAfter: 7 }],
  }
  for (const mLevel1Value of [null, undefined, '0', false, Number.NaN])
    expect(() => levelValue({ ...part, mLevel1Value }, 9)).toThrow('formula')
})

it('still requires a starting value for interpolation', () => {
  expect(() => levelValue({ __type: 'ByCharLevelInterpolationCalculationPart', mEndValue: 7 }, 1)).toThrow('formula')
})
