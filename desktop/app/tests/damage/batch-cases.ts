import { expect } from 'vitest'
import { linear, setup, spell } from './motor-fixtures'

// Shorthand for the independent rank-one inputs of a linear spell.
export function simple(script: string, base: number, ap: number, name = 'TotalDamage', ad = 0, bonus = 0) {
  return spell(script, { [name]: linear(base, ap, ad, bonus) })
}

// Level 11, 100 AP, 100 base + 20 bonus AD, 3000 HP, no resists, rank one.
// Each list is Q W E R AA. A string asserts a refusal, not a zero.
type Expected = number | string
export function trial(id: number, scripts: unknown[], critChance = 0) {
  const subject = setup(id, scripts, { abilityPower: 100, attackDamage: 20, critChance })
  const check = (...expected: [Expected, Expected, Expected, Expected, Expected]) => {
    const { line } = subject.run()
    for (const [i, key] of (['Q', 'W', 'E', 'R', 'AA'] as const).entries()) {
      const value = expected[i]
      if (typeof value === 'number') expect(line(key).total, key).toBeCloseTo(value)
      else expect(line(key)).toMatchObject({ total: null, reason: value })
    }
  }
  return { ...subject, check }
}
