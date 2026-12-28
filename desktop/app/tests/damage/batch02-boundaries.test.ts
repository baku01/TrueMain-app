import { expect, it } from 'vitest'
import { trial } from './batch-cases'
import { calc, linear, modified, num, spell } from './motor-fixtures'

it('Velkoz W preserves every guaranteed third mark and rejects uncertain timing', () => {
  const { run, scenario } = trial(161, [
    spell('VelkozW', { InitialDamage: linear(30, 0.2), SecondaryDamage: linear(45, 0.25) }),
    spell('VelkozPassive', { TotalDamage: linear(135, 0.65) }, { Duration: 7, MaxStacks: 3 }),
  ])
  for (const n of [0, 1, 2]) {
    scenario.targets[0]!.marks = n ? [{ key: 'research', stacks: n, remaining: 7 }] : []
    scenario.attacker.conditions = {}
    expect(run().line('W').total).toBe(n === 1 ? null : 50 + 70 + (n ? 200 : 0))
    scenario.attacker.conditions = { secondHit: 1 }
    const w = run().line('W')
    expect(w.total).toBe(50 + 70 + (n ? 200 : 0))
    expect(w.events.filter(h => h.type === 'true').map(h => h.time)).toEqual(n ? [2 - n] : [])
  }
})

it('a leap, throw or early cancellation gives no repeat hit or item proc on that enemy', () => {
  for (const [id, key, script, base, ratio, delay, raw] of [
    [412, 'Q', 'ThreshQ', 100, 0.9, 1, 190],
    [888, 'Q', 'RenataQ', 80, 0.8, 0.5, 160],
    [85, 'E', 'KennenLightningRush', 80, 0.8, 1, 160],
  ] as const) {
    const { scenario, data, run } = trial(id, [
      spell(script, { TotalDamage: linear(base, ratio) }), spell('KennenPassive', {}, { MarkDuration: 6 }),
    ])
    data.resolveBuild = ({ side }) => side === 'target' ? {} : {
      bonus: { abilityPower: 100 },
      onCast: () => ({ hits: [{ source: 'item', amount: 10, type: 'true' }] }),
    }
    scenario.combo = [{ key }, { key, delay }, { key, delay: 5 }]
    const result = run().combo
    // Two distinct casts plus two item procs. The middle command is a recast.
    expect(result.events.map(e => e.damage)).toEqual([raw, 10, 0, raw, 10])
    expect(result.total).toBe(2 * (raw + 10))
  }
})

it('Syndra checks W after a two-spell proc and respects the eight-second lockout', () => {
  const { run, scenario } = trial(134, [
    spell('SyndraPassive', { StacksPerProc: calc(num(2)) }, {
      PassiveStacksPerLevel: 5, WUpgradeThreshold: 60, RUpgradeThreshold: 100, MaxStackAmount: 120,
      MarkDuration: 4, PassiveMarkCooldown: 8,
    }),
    spell('SyndraW', { ThrowDamage: linear(70, 0.65), PassiveBonusDamage: modified('ThrowDamage', num(0.14)) }),
    spell('SyndraQ', { TotalDamage: linear(90, 0.7) }), spell('SyndraE', { TotalDamage: linear(60, 0.6) }),
  ])
  scenario.attacker.initial = [{ key: 'splinters', stacks: 59 }]
  expect(run('Q', 'E', 'W').combo.total).toBeNull()
  scenario.attacker.conditions = { splinterEligible: true }
  expect(run('Q', 'E', 'W').combo.total).toBeCloseTo(160 + 120 + 135 + 135 * 0.14)
  scenario.attacker.initial[0]!.stacks = 57
  // 57+2 = 59. Third and fourth casts are still inside the cooldown.
  expect(run('Q', 'E', 'Q', 'E', 'W').combo.total).toBe(2 * (160 + 120) + 135)
  scenario.combo = [{ key: 'Q' }, { key: 'E' }, { key: 'Q', delay: 8 }, { key: 'E' }, { key: 'W' }]
  expect(run().combo.total).toBeCloseTo(2 * (160 + 120) + 153.9)
})
