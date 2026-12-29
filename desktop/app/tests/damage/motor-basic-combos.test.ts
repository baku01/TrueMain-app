import type { ActionKey, ComboStep } from '~/utils/damage'
import { expect, it } from 'vitest'
import { compareDamage, damageReason } from '~/utils/damage'
import { createResolveBuild } from '~/utils/damage/build'
import { prepare } from '~/utils/damage/prepare'
import { simulate } from '~/utils/damage/timeline'
import { RUNE_TREE } from '../kit-fixtures'
import { simple, trial } from './batch-cases'
import { linear, setup, spell } from './motor-fixtures'

// Combos that used to stop at a button without a complete rule. 120 AD and 100 AP in `trial`.

function garen(health: number) {
  const made = setup(86, [
    spell('GarenQ', { TotalDamage: linear(30, 0, 1.5) }),
    spell('GarenR', {}, { BaseDamage: 125, ExecuteDamage: 0.25 }),
  ])
  made.scenario.targets[0]!.health = health
  return made
}

it('stops at the kill when a later step reads the health of the target', () => {
  // Q = 30 + 150. R has no health to read.
  const { scenario, data, run } = garen(150)
  const { combo } = run('Q', 'R', 'AA')
  expect(combo).toMatchObject({ reason: null, total: 180, healthLost: 150, byType: { physical: 180, magic: 0, true: 0 } })
  expect(combo.assumptions).toEqual(expect.arrayContaining(['untilKill', 'killStep:1']))
  // Nothing read the health here, so the potential damage goes on.
  expect(run('Q', 'AA').combo.total).toBe(280)
  expect(run('Q', 'AA').combo.assumptions).not.toContain('untilKill')
  const late = garen(250).run('Q', 'AA', 'R').combo
  expect(late.total).toBe(280)
  expect(late.assumptions).toContain('killStep:2')
  expect(damageReason('killStep:2', 'pt-BR')).toBe('O alvo morre na ação 2')
  // A total cut at the kill says nothing about which side deals more.
  const a = { ...scenario, combo: [{ key: 'Q' }, { key: 'R' }] satisfies ComboStep[] }
  expect(compareDamage(a, a, data).differences[0]?.combo).toBeNull()
})

const switcheroo = spell('JinxQ', { RocketDamage: linear(0, 0, 1.1) },
  { MinigunAttackSpeedMax: 30, MinigunAttackSpeedDuration: 2.5, MinigunAttackSpeedStacks: 3, RocketASPDPenalty: 0.1 })

it('Jinx fires one rocket per Q and the minigun on every other attack', () => {
  const { scenario, data, run } = trial(222, [switcheroo])
  expect(run('Q', 'AA', 'Q').combo.total).toBeCloseTo(132 + 120 + 132)
  scenario.crit = 'always'
  expect(run('Q').combo.total).toBeCloseTo(264)
  // Items and runes see a basic attack: the toggle is no ability cast.
  const seen: ActionKey[] = []
  data.resolveBuild = ({ side }) => side === 'target' ? {} : {
    onCast: ({ key }) => {
      seen.push(key)
      return {}
    },
    onImpact: ({ key }) => {
      seen.push(key)
      return undefined
    },
  }
  seen.length = 0
  const { events } = run('Q').combo
  expect(events[0]!.key).toBe('Q')
  expect(new Set(seen)).toEqual(new Set(['AA']))
})

it('Jinx speeds up with each minigun stack', () => {
  const { scenario, run } = trial(222, [switcheroo])
  scenario.duration = 3
  // 15% with the first stack, 22.5% with the second and 30% with the third.
  const { events, total } = run().fight
  expect(total).toBeCloseTo(480)
  for (const [i, time] of [0, 1 / 1.15, 1 / 1.15 + 1 / 1.225, 1 / 1.15 + 1 / 1.225 + 1 / 1.3].entries())
    expect(events[i]!.time).toBeCloseTo(time)
})

it('Jinx loses a tenth of all her bonus attack speed on the rocket', () => {
  const { scenario, data } = trial(222, [switcheroo])
  const speeds: number[] = []
  data.resolveBuild = ({ side }) => side === 'target' ? {} : {
    // Four fifths more, from a build that also grows during the line.
    statsAt: () => ({ attackSpeedRatio: 0.8 }),
    onCast: ({ attacker }) => {
      speeds.push(attacker.attackSpeed)
      return {}
    },
  }
  const read = (...combo: ComboStep[]) => {
    speeds.length = 0
    simulate(prepare(scenario, scenario.targets[0]!, data), 'combo', combo)
    return speeds
  }
  // 1 + 0.9 x 0.8 = 1.72. The minigun keeps all of it.
  expect(read({ key: 'Q' })[0]).toBeCloseTo(1.72)
  // One minigun stack is 15%. The first rocket keeps it, less the tenth, and the second does not.
  const [minigun, first, second] = read({ key: 'AA' }, { key: 'Q', delay: 1 }, { key: 'Q', delay: 1 })
  expect(minigun).toBeCloseTo(1.8)
  expect(first).toBeCloseTo(1 + 0.9 * 0.95)
  expect(second).toBeCloseTo(1.72)
})

it('Jinx fires the bolt of Lethal Tempo with the attack speed of the rocket', () => {
  const { scenario, data, run } = setup(222, [switcheroo])
  data.resolveBuild = createResolveBuild(data.patch, {}, RUNE_TREE, data.champions, 'en')
  // With no items, bonus AD and AP are tied at zero. Choose physical damage for the bolt.
  Object.assign(scenario.attacker, { conditions: { melee: false, adaptive: 'physical' }, runes: [{ id: 8008, stacks: 6 }] })
  // The rocket is 110. The bolt: 0.667 x (9 + 21 x 10/17) x (1 + 0.9 x 6 x 4.8%).
  expect(run('Q').combo.total).toBeCloseTo(110 + 17.934)
  // The minigun: 100, and the whole 28.8%.
  expect(run('AA').combo.total).toBeCloseTo(100 + 18.344)
})

it('Twisted Fate shows his passive E in a combo without adding to it', () => {
  const { scenario, run } = trial(4, [
    simple('WildCards', 60, 0.85, 'TotalDamage', 0, 0.5),
    spell('CardmasterStack', { BonusDamage: linear(65, 0.4, 0, 0.2) }, { AttackSpeedBonus: 15 }),
  ])
  const { combo, line } = run('Q', 'E', 'R')
  expect(combo.total).toBeCloseTo(155)
  expect(combo.assumptions).toContain('passiveStep')
  expect(line('E').total).toBeCloseTo(109)
  scenario.attacker.ranks.E = 0
  expect(run('Q', 'E').combo.reason).toBe('unlearned')
})

it('Corki softens the target for whatever lands during E and two seconds after it', () => {
  const { scenario, run } = trial(42, [
    simple('RapidReload', 0, 0, 'BasicAttackTOOLTIP', 0.2), simple('PhosphorusBomb', 60, 1, 'TotalDamage', 0, 1.25),
    spell('GGun', { TotalDamage: linear(80, 0, 0, 2.4) },
      { SprayDuration: 4, TicksPerSecond: 4, ShredMax: -12, ShredCap: 4, ShredDuration: 2 }),
  ])
  const then = (key: ActionKey, delay: number) => {
    scenario.combo = [{ key: 'E' }, { key, delay }]
    return run().combo.events.filter(event => event.key === key).reduce((sum, event) => sum + event.damage, 0)
  }
  const target = scenario.targets[0]!
  Object.assign(target, { armor: 100, magicResist: 100 })
  expect(run('E').combo.events.map(event => event.time)).toEqual(Array.from({ length: 16 }, (_, i) => (i + 1) / 4))
  expect(then('AA', 0)).toBeCloseTo(60 + 24)
  expect(then('AA', 0.5)).toBeCloseTo(12000 / 194 + 24)
  expect(then('AA', 1)).toBeCloseTo(12000 / 188 + 24)
  expect(then('Q', 1)).toBeCloseTo(18500 / 188)
  expect(then('AA', 5.9)).toBeCloseTo(12000 / 188 + 24)
  expect(then('AA', 6)).toBeCloseTo(60 + 24)
  // Two stacks leave 4 of 10 armor, and four stop at 0.
  target.armor = 10
  expect(then('AA', 0.5)).toBeCloseTo(12000 / 104 + 24)
  expect(then('AA', 1)).toBeCloseTo(120 + 24)
})

it('Varus detonates with R and lets it build the next stacks', () => {
  const { scenario, run } = trial(110, [
    spell('VarusW', { OnHitDamage: linear(4, 0.3, 0, 0.2), PercentHPPerStack: linear(0.025, 0.00014) },
      { DebuffDuration: 6, MaxStacks: 3 }),
    simple('VarusE', 60, 0, 'TotalDamage', 0, 0.9),
    spell('VarusR', { TotalDamage: linear(150, 1) }, { PassiveStacksAdded: 3, TimeBetweenStackAddition: 0.5 }),
  ])
  // Per stack 3.9% of 3000. An attack is 120 + 38, E 78 and R 250.
  const three = 3 * 117
  expect(run('E', 'R').combo.total).toBeCloseTo(328)
  expect(run('AA', 'AA', 'AA', 'R').combo.total).toBeCloseTo(3 * 158 + 250 + three)
  // Three attacks fill it whatever the chain already gave.
  expect(run('R', 'AA', 'AA', 'AA', 'E').combo.total).toBeCloseTo(250 + 3 * 158 + 78 + three)
  const chained = (...steps: ComboStep[]) => {
    scenario.combo = [{ key: 'R' }, ...steps]
    return run().combo
  }
  expect(chained({ key: 'E', delay: 1 }).reason).toBe('stacks')
  expect(chained({ key: 'E', delay: 1.5 }).total).toBeCloseTo(328 + three)
  expect(chained({ key: 'E', delay: 1.5 }, { key: 'E', delay: 1 }).total).toBeCloseTo(406 + three)
  // They last six seconds from the last one, which lands at 1 s or at 1.5 s.
  expect(chained({ key: 'E', delay: 7.2 }).reason).toBe('stacks')
  expect(chained({ key: 'E', delay: 7.5 }).total).toBeCloseTo(328)
})
