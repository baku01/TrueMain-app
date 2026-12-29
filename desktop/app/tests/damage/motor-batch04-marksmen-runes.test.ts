import { describe, expect, it } from 'vitest'
import { shieldsSelf, unmarkedDash } from '~/utils/damage/build/rune-coverage'
import type { BuildContext, EffectContext } from '~/utils/damage/types'

const who = (championId: number) => ({ championId }) as BuildContext
const press = (key: string) => ({ key, conditions: {} }) as EffectContext

describe('movement and shields of the marksmen', () => {
  it('asks Sudden Impact about their dashes and knows the shield of Kai\'Sa', () => {
    const dashes = [[29, 'Q'], [145, 'E'], [145, 'R'], [360, 'E'], [429, 'AA'], [429, 'Q'], [498, 'R']] as const
    for (const [id, key] of dashes) expect(() => unmarkedDash(who(id), press(key)), id + key).toThrow()
    expect(shieldsSelf(who(145), press('R'))).toBe(true)
  })
})
