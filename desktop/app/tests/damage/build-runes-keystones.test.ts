import { describe, expect, it } from 'vitest'
import { runeManaRegen } from '~/utils/damage/build/runes'
import { aftershock, conqueror, hailOfBlades, lethalTempo } from '~/utils/damage/build/rune-keystones'
import type { BuildContext } from '~/utils/damage/types'
import { bonePlating, legendHaste, ultimateHunter, unflinching } from '~/utils/damage/build/rune-reactive'

// Expected numbers are worked from the values of the 16.24 perks.cdtb.bin.json.
describe('keystone values', () => {
  it('gives Conqueror its adaptive force by level and one stack to a ranged attack', () => {
    expect(conqueror.forcePerStack(1)).toBeCloseTo(1.8)
    expect(conqueror.forcePerStack(18)).toBeCloseTo(4)
    expect(conqueror.forcePerStack(11)).toBeCloseTo(1.8 + 2.2 * 10 / 17)
    expect([conqueror.stacksFor(true, true), conqueror.stacksFor(true, false), conqueror.stacksFor(false, true)]).toEqual([1, 2, 2])
  })

  it('takes Lethal Tempo\'s ranged numbers from its calculations and grows the bolt with bonus attack speed', () => {
    expect(lethalTempo.attackSpeedPerStack(false)).toBeCloseTo(0.06)
    expect(lethalTempo.attackSpeedPerStack(true)).toBeCloseTo(0.048)
    expect(lethalTempo.bolt(1, false, 0)).toBeCloseTo(9)
    expect(lethalTempo.bolt(18, false, 0.5)).toBeCloseTo(45)
    expect(lethalTempo.bolt(18, true, 0)).toBeCloseTo(20.01)
  })

  it('adds Hail of Blades\' true damage from level, bonus attack damage and ability power', () => {
    expect(hailOfBlades.damage(1, 0, 0)).toBeCloseTo(2)
    expect(hailOfBlades.damage(18, 100, 50)).toBeCloseTo(20 + 12 + 5)
    expect([hailOfBlades.attackSpeed(false), hailOfBlades.attackSpeed(true)]).toEqual([0.9, 0.6])
  })
})

describe('values of the runes that react in a fight', () => {
  it('caps Aftershock\'s gain by level, flat part included', () => {
    expect(aftershock.resistance(1, 0)).toBeCloseTo(45)
    expect(aftershock.resistance(1, 100)).toBeCloseTo(80)
    expect(aftershock.resistance(18, 100)).toBeCloseTo(120)
    expect(aftershock.resistance(18, 300)).toBeCloseTo(150)
  })

  it('reads Bone Plating, Unflinching and the two haste runes', () => {
    expect([bonePlating.block(1), bonePlating.block(18), bonePlating.casts, bonePlating.duration]).toEqual([30, 60, 3, 1.5])
    expect([unflinching.resist, unflinching.after]).toEqual([10, 2])
    expect([legendHaste.basicHaste(0), legendHaste.basicHaste(10)]).toEqual([0, 15])
    expect([ultimateHunter.ultimateHaste(0), ultimateHunter.ultimateHaste(5)]).toEqual([6, 31])
  })
})

describe('mana the runes give back', () => {
  const owner = (...ids: number[]) => ({ build: { items: [], runes: ids.map(id => ({ id })) } }) as unknown as BuildContext

  it('is known to be nothing for runes whose 16.24 description gives no mana', () => {
    expect(runeManaRegen(owner())).toEqual({ flat: 0, percent: 0 })
    expect(runeManaRegen(owner(8005, 8345, 8210, 5008))).toEqual({ flat: 0, percent: 0 })
  })

  it('is unknown with Presence of Mind or Manaflow Band, which restore on a trigger or from the missing mana', () => {
    expect(runeManaRegen(owner(8009))).toBeUndefined()
    expect(runeManaRegen(owner(8005, 8226))).toBeUndefined()
  })
})
