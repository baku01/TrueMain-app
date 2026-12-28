import { expect, it } from 'vitest'
import { calculateDamage } from '~/utils/damage'
import { setup } from './motor-fixtures'

// Only positive safe integers enter this oracle. No timers or floating sums.
const ceiling = (a: number, b: number) => Math.floor((a + b - 1) / b)

it('counts attacks on [0, duration) from the exact speed and duration fractions', () => {
  const { scenario, stats, run } = setup(99)
  for (const hundredths of [25, 60, 63, 75, 89, 100, 112, 125, 144, 175, 200, 225, 250, 288, 300]) {
    stats.attackspeed = hundredths / 100
    for (const ms of [1, 250, 1000, 1250, 2000, 3500, 6000, 12000, 25000, 50000, 75000, 120000]) {
      scenario.duration = ms / 1000
      const count = ceiling(ms * hundredths, 100000)
      const { fight } = run()
      expect(fight.events).toHaveLength(count)
      expect(fight.total).toBe(100 * count)
      expect(fight.events[count - 1]?.time).toBeCloseTo((count - 1) * 100 / hundredths, 10)
    }
  }
})

it('excludes an impact at index 28 exactly on the boundary even if division rounds down', () => {
  const { scenario, run } = setup(99, [], { attackSpeed: 0.12 })
  scenario.targets[0]!.health = 2850
  for (const us of [24999999, 25000000, 25000001]) {
    scenario.duration = us / 1000000
    const { fight } = run()
    // 28/(112/100) = 25. 28*100 < 2850 <= 29*100.
    expect(fight.events).toHaveLength(us > 25000000 ? 29 : 28)
    if (us > 25000000) expect(fight.timeToKill).toBeCloseTo(25, 12)
    else expect(fight.timeToKill).toBeNull()
  }
})

it('uses one boundary for an attack that exhausts shield and health together', () => {
  const { scenario, run } = setup(99)
  for (const life of [49999, 50000, 50001]) {
    Object.assign(scenario.targets[0]!, { health: life / 1000, shield: 150, armor: 50 })
    for (const duration of [3, 4]) {
      scenario.duration = duration
      // Three hits of 200/3 = 150 shield + 50 HP.
      const { fight } = run()
      expect(fight.timeToKill).toBe(life <= 50000 ? 2 : duration === 4 ? 3 : null)
      expect(fight.events[2]?.absorbed).toBeCloseTo(50 / 3, 10)
      expect(fight.events[2]?.healthLost).toBeCloseTo(Math.min(life, 50000) / 1000, 10)
      expect(fight.events[2]?.healthAfter).toBeCloseTo(Math.max(0, life - 50000) / 1000, 10)
    }
  }
})

it('kills on the exact rational hit, conserves both pools, and ignores target order', () => {
  const { stats, scenario, data } = setup(99)
  scenario.duration = 120
  stats.attackspeed = 3
  // With armor r each hit deals 10000/(100+r). Generate exact thresholds
  // after n hits by choosing n so that the denominator divides 10000*n.
  for (const [armor, group] of [[0, 1], [50, 3], [75, 7], [85, 37], [185, 57], [230, 33]] as const) {
    for (const n of [group, 2 * group, Math.floor(350 / group) * group]) {
      const full = n * 10000 * 1000 / (100 + armor)
      expect(Number.isSafeInteger(full)).toBe(true)
      const shield = Math.floor(full * 7 / 9)
      scenario.targets = [-1, 0, 1].map(offset => ({
        kind: 'dummy', armor, magicResist: 0, health: (full - shield + offset) / 1000, shield: shield / 1000,
      }))
      const forward = calculateDamage(scenario, data).targets
      const backward = calculateDamage({ ...scenario, targets: [...scenario.targets].reverse() }, data).targets.reverse()
      for (const [i, { fight }] of forward.entries()) {
        const amount = full + i - 1
        const hits = ceiling(amount * (100 + armor), 10000 * 1000)
        expect(fight.timeToKill).toBe((hits - 1) / 3)
        expect(fight.events[hits - 1]?.healthAfter).toBe(0)
        if (hits > 1) expect(fight.events[hits - 2]?.healthAfter).toBeGreaterThan(0)
        const applied = fight.events.reduce((a, e) => a + e.absorbed! + e.healthLost!, 0)
        expect(applied).toBeCloseTo(amount / 1000, 7)
        expect(fight.events.reduce((a, e) => a + e.absorbed!, 0)).toBeCloseTo(shield / 1000, 7)
        expect(fight.events.reduce((a, e) => a + e.healthLost!, 0)).toBeCloseTo((amount - shield) / 1000, 7)
        const reverse = backward[i]!.fight
        expect(reverse.events[hits - 1]).toEqual(fight.events[hits - 1])
        expect([reverse.total, reverse.timeToKill, reverse.healthLost]).toEqual([fight.total, fight.timeToKill, fight.healthLost])
      }
    }
  }
})

it('keeps index four at 25/7 seconds strictly inside the longer window', () => {
  const { scenario, run } = setup(99, [], { attackSpeed: 0.12 })
  scenario.targets[0]!.health = 450
  for (const us of [3571428, 3571429, 24999999, 25000000, 25000001]) {
    scenario.duration = us / 1000000
    const count = ceiling(us * 28, 25000000)
    const { fight } = run()
    expect(fight.events).toHaveLength(count)
    expect(fight.total).toBe(100 * count)
    if (us * 7 > 25000000) expect(fight.timeToKill).toBeCloseTo(25 / 7, 12)
    else expect(fight.timeToKill).toBeNull()
  }
})

it('filters delayed effects independently of their in-window originating attack', () => {
  const { scenario, data, run } = setup(99)
  scenario.duration = 1
  data.resolveBuild = ({ side }) => side === 'target' ? {} : {
    onCast: () => ({ hits: [9999999, 10000000, 10000001].map(n => ({
      amount: 10, type: 'magic' as const, delay: n / 10000000,
    })) }),
  }
  expect(run().fight.events.map(e => e.time)).toEqual([0, 0.9999999])
})
