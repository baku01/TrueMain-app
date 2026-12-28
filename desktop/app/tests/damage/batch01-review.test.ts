import type { ComboStep, DamageType } from '~/utils/damage'
import { expect, it } from 'vitest'
import { compareDamage } from '~/utils/damage'
import { simple, trial } from './batch-cases'
import { linear, spell } from './motor-fixtures'

it('L1-01: both decompositions of six seconds expire Nami E at the same instant', () => {
  const { scenario, data, run } = trial(267, [
    spell('NamiE', { TotalDamage: linear(20, 0.2) }, { HitCount: 3, BuffDuration: 6 }),
  ])
  function attacks(...delays: number[]): ComboStep[] {
    return [{ key: 'E' }, ...delays.map(delay => ({ key: 'AA' as const, delay }))]
  }
  scenario.combo = attacks(2.3, 2.4, 1.3)
  const b = { ...scenario, combo: attacks(2.5, 2.5, 1) }
  // Three AA and only two buffs: 3*120 + 2*(20+.2*100) = 440.
  expect(compareDamage(scenario, b, data).differences[0]?.combo).toBe(0)
  const { combo } = run()
  expect(combo.byType).toEqual({ physical: 360, magic: 80, true: 0 })
  expect(combo.events.map(e => [e.time, e.source])).toEqual([[2.3, 'AA'], [2.3, 'E'], [4.7, 'AA'], [4.7, 'E'], [6, 'AA']])
  scenario.combo = attacks(2.3, 2.4, 1.29)
  expect(run().combo.total).toBe(480)
  scenario.combo = attacks(2.3, 2.4, 1.31)
  expect(run().combo.total).toBe(440)
})

it.each(['Q', 'AA'] as const)('L1-02: R then %s interrupts the artillery series', (key) => {
  const { scenario, data, run } = trial(101, [
    simple('XerathArcanopulseChargeUp', 70, 0.9, 'TooltipTotalDamage'),
    spell('XerathLocusOfPower2', { TooltipTotalDamage: linear(170, 0.45), RampDamageCalc: linear(20, 0.05) },
      { NumberOfShots: 4, Duration: 10 }),
  ])
  // No intervening action: 215 + 240 + 265. R-Q is valid, resuming the old R is not.
  expect(run('R', 'R', 'R').combo.total).toBe(720)
  scenario.combo = [{ key: 'R' }, { key, delay: 2 }]
  expect(run().combo.total).toBe(215 + (key === 'Q' ? 160 : 120))
  const valid = { ...scenario, combo: [...scenario.combo] }
  scenario.combo.push({ key: 'R', delay: 2 })
  expect(run().combo).toMatchObject({ reason: 'timing', total: null, events: [] })
  expect(compareDamage(scenario, valid, data).differences[0]?.combo).toBeNull()
})

function mummy(type: DamageType, delay = 0) {
  const subject = trial(32, [spell('AmumuP', {}, { DebuffDuration: 3, DamageAmp: 0.1 })])
  subject.scenario.attacker.items = [{ id: 1 }]
  subject.data.resolveBuild = ({ side }) => side === 'target' ? {} : {
    bonus: { attackDamage: 20 },
    onCast: c => c.key === 'item' ? { hits: [{ type, amount: 100, delay, source: '1' }] } : {},
  }
  return subject
}

it('L1-03: Amumu refuses magic during Curse and permits physical damage and expired Curse', () => {
  const { scenario, run, data } = mummy('magic')
  const control = mummy('physical')
  scenario.combo = [{ key: 'AA' }, { key: 'item', itemId: 1, delay: 1 }]
  control.scenario.combo = scenario.combo
  // 120+100 physical is 220. Magic would also add 100*.1 true, so never return 220 there.
  expect(control.run().combo.byType).toEqual({ physical: 220, magic: 0, true: 0 })
  expect(run().combo).toMatchObject({ reason: 'passive', total: null, events: [] })
  expect(compareDamage(scenario, scenario, data).differences[0]?.combo).toBeNull()
  scenario.combo[1]!.delay = 3
  expect(run().combo.byType).toEqual({ physical: 120, magic: 100, true: 0 })
})

it('L1-03: initial Curse also covers an active before the first attack', () => {
  const { scenario, run, data } = mummy('magic')
  scenario.combo = [{ key: 'item', itemId: 1 }]
  scenario.attacker.conditions = { cursed: true }
  // The 100 magic impact needs another 100 * .1 = 10 true.
  expect(run().combo).toMatchObject({ total: null, reason: 'passive', events: [] })
  const valid = { ...scenario, attacker: { ...scenario.attacker, conditions: {} } }
  expect(compareDamage(scenario, valid, data).differences[0]?.combo).toBeNull()
  const control = mummy('physical')
  control.scenario.attacker.conditions = { cursed: true }
  control.scenario.combo = scenario.combo
  expect(control.run().combo.total).toBe(100)
})

it('L1-03: Curse checks queued impacts at their own timestamp', () => {
  const { scenario, run } = mummy('magic', 2)
  // Launch at 0, curse at 1, magic lands at 2 before expiry at 4.
  scenario.combo = [{ key: 'item', itemId: 1 }, { key: 'AA', delay: 1 }]
  expect(run().combo.total).toBeNull()
  scenario.combo[1]!.delay = 2
  // Equal timestamps resolve the earlier cast first, before the curse.
  expect(run().combo.events.map(e => [e.source, e.time])).toEqual([['1', 2], ['AA', 2]])
})

it('L1-04: Lucian distinguishes fractional shots from stacks', () => {
  const script = spell('LucianR', { DamagePerBullet: linear(15, 0.15, 0.25) }, { Duration: 3, NumShots: 22, CritValueMod: 1 })
  const passive = spell('LucianPassive', {}, { PassiveDuration: 3.5 })
  // 22*1.25=27.5 shots lacks a rounding rule. 22*1.5=33 shots at 60 each.
  expect(trial(236, [script, passive], 0.25).run('R').combo.reason).toBe('fractionalShots')
  const { combo } = trial(236, [script, passive], 0.5).run('R')
  expect(combo.events).toHaveLength(33)
  expect(combo.byType).toEqual({ physical: 1980, magic: 0, true: 0 })
})

it('Sona: a delayed first hit cannot keep a five-second Hymn alive', () => {
  const { run, scenario } = trial(37, [
    simple('SonaR', 150, 0.5),
    spell('SonaPassive', {}, { PowerChordPassiveCountMax: 3 }),
    spell('SonaQ', { TotalDamage: linear(50, 0.4), TotalOnHitDamage: linear(10, 0.1) }, { OnHitDuration: 5 }),
  ])
  // Q at .1; .7 + 4.3 = 5. No 20 magic at expiry.
  scenario.combo = [{ key: 'Q', delay: 0.1 }, { key: 'R', delay: 0.7 }, { key: 'AA', delay: 4.3 }]
  expect(run().combo.byType).toEqual({ physical: 120, magic: 90 + 200, true: 0 })
})

it('Orianna: a four-second gap resets the next stack', () => {
  const { scenario, run } = trial(61, [
    spell('OriannaP', { TotalDamage: linear(10, 0.15), StackDamage: linear(1.5, 0.0225) },
      { StackCount: 2, StackDuration: 4 }),
    simple('OrianaIzunaCommand', 60, 0.6),
  ])
  scenario.combo = [{ key: 'AA', delay: 0.1 }, { key: 'Q', delay: 2.3 }, { key: 'AA', delay: 1.7 }]
  // 2*(10+15) + 120, no extra 15% on attack two.
  expect(run().combo.byType?.magic).toBe(170)
})

it('Nautilus: the root is ready again at exactly six seconds', () => {
  const { scenario, run } = trial(111, [spell('NautilusPassive', { BonusDamage: linear(74, 0) }, { PerTargetCD: 6 })])
  scenario.combo = [{ key: 'AA' }, { key: 'AA', delay: 2.3 }, { key: 'AA', delay: 2.4 }, { key: 'AA', delay: 1.3 }]
  expect(run().combo.total).toBe(4 * 120 + 2 * 74)
})

it('Varus: no detonation of a stack expiring at six seconds', () => {
  const { run, scenario, data } = trial(110, [
    spell('VarusW', { OnHitDamage: linear(4, 0.3, 0, 0.2), PercentHPPerStack: linear(0.025, 0.00014) },
      { DebuffDuration: 6, MaxStacks: 3 }),
    simple('VarusE', 60, 0, 'TotalDamage', 0, 0.9),
  ])
  data.resolveBuild = ({ side }) => side === 'target' ? {} : {
    bonus: { abilityPower: 100, attackDamage: 20 }, onCast: () => ({}),
  }
  scenario.attacker.spells = [4, 7]
  scenario.combo = [{ key: 'AA' }, { key: 'D', delay: 2.3 }, { key: 'F', delay: 2.4 }, { key: 'E', delay: 1.3 }]
  expect(run().combo.total).toBe(120 + 38 + 78)
})

it('Amumu carries a step-only Curse into the magic impact but does not block physical damage', () => {
  const { scenario, data, run } = mummy('magic')
  scenario.combo = [{ key: 'item', itemId: 1, conditions: { cursed: true } }]
  // A magic item would require 100 M + 10 true. No partial result or A/B delta.
  expect(run().combo).toMatchObject({ reason: 'passive', events: [], total: null })
  const control = mummy('physical')
  control.scenario.combo = scenario.combo
  expect(control.run().combo.total).toBe(100)
  const valid = mummy('magic')
  valid.scenario.combo = [{ key: 'item', itemId: 1 }]
  expect(valid.run().combo.total).toBe(100)
  expect(compareDamage(scenario, valid.scenario, data).differences[0]?.combo).toBeNull()
})
