import { describe, expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import type { ComboStep, Conditions, DamageRune } from '~/utils/damage/types'
import { RUNE_TREE } from '../kit-fixtures'
import { calc, num, setup, spell, stat } from './motor-fixtures'

const tree = {
  ...RUNE_TREE,
  styles: [
    ...RUNE_TREE.styles.map(style => style.styleId === 8200
      ? { ...style, keystones: [...style.keystones, 8992] }
      : style),
    { styleId: 8400, name: 'Resolve', iconUrl: '', keystones: [8437, 8439, 8465], subRows: [[8401], [8473], [8242]] },
  ],
}
const aa = (delay = 0): ComboStep => ({ key: 'AA', delay })
const q = (delay = 0): ComboStep => ({ key: 'Q', delay })

function trial(rune: DamageRune, combo: ComboStep[], conditions: Conditions = {}) {
  const input = setup(25, [
    spell('MorganaQ', { TotalDamage: calc(num(80), stat(0.9)) }, { RootDuration: 2 }),
  ])
  const { stats, data, scenario } = input
  Object.assign(stats, { attackdamage: 56, attackdamageperlevel: 3.5, hp: 630, hpperlevel: 104 })
  scenario.attacker = {
    ...scenario.attacker, level: 1, ranks: { Q: 1, W: 0, E: 0, R: 0 },
    runes: [rune], conditions: { adaptive: 'magic', melee: false, ...conditions },
  }
  scenario.combo = combo
  data.resolveBuild = createResolveBuild(data.patch, {}, tree, data.champions, 'en')
  return input
}

describe('rune damage on one fresh target per line', () => {
  it('harvests only below half, then uses the new soul after 35 seconds', () => {
    const { scenario, run } = trial({ id: 8128, stacks: 2 }, [aa(), aa(), aa(34), aa(1)])
    scenario.targets[0]!.currentHealth = 1500
    const result = run()
    expect(result.line('AA').total).toBe(56)
    expect(result.combo.events.filter(e => e.source === '8128').map(e => e.time)).toEqual([0, 35])
    expect(result.combo.total).toBe(4 * 56 + 30 + 22 + 30 + 33)
    expect(run().combo.total).toBe(result.combo.total)
    scenario.attacker.runes = [{ id: 8128 }]
    expect(run().combo.reason).toBe('stacks')
  })

  it('keeps the third Electrocute when the cooldown ends on an attack', () => {
    const { scenario, stats, run } = trial({ id: 8112 }, [aa()])
    stats.attackspeed = 1.5
    scenario.duration = 44.5
    scenario.targets[0]!.health = 10_000
    // The second 20 s cooldown ends on attack 64, 42.666... s: it has to count.
    const { fight } = run()
    expect(fight.events.filter(e => e.source === '8112').map(e => e.step)).toEqual([2, 34, 66])
    expect(fight.total).toBe(67 * 56 + 3 * 70)
  })

  it('sends Aery again only after outbound, linger and return', () => {
    const steps = [aa(), aa(2.9), aa(0.1)]
    const { combo } = trial({ id: 8214 }, steps, { aeryReturn: 0.55 }).run()
    expect(combo.total).toBe(3 * 56 + 2 * 10)
    expect(combo.events.filter(e => e.source === '8214').map(e => e.time)).toEqual([0.45, 3.45])
    expect(trial({ id: 8214 }, steps).run().combo.total).toBeNull()
  })

  it('caps Comet at 750, including the first ability after cooldown', () => {
    const { combo } = trial({ id: 8229 }, [q(), q(19), q(1)], { cometDistance: 800 }).run()
    expect(combo.total).toBe(3 * 80 + 2 * 15 * 2)
    expect(combo.events.filter(e => e.source === '8229').map(e => e.time)).toEqual([0.825, 20.825])
    expect(trial({ id: 8229 }, [q()], { cometDistance: 0 }).run().combo.total).toBe(95)
    expect(trial({ id: 8229 }, [q()]).run().combo.total).toBeNull()
  })

  it('extends one burn without duplicating ticks or resetting its escalation', () => {
    const { run } = trial({ id: 8992 }, [q(), q(1.25)])
    const result = run()
    expect(result.line('Q').total).toBeCloseTo(80 + 1.5 * (6 + 2 * 1.75))
    const ticks = result.combo.events.filter(e => e.source === '8992')
    expect(ticks.map(e => e.time)).toEqual([0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5])
    expect(result.combo.total).toBeCloseTo(160 + 1.5 * (6 + 4 * 1.75))
  })

  it('uses the actual ultimate category for Axiom and leaves the basic spell alone', () => {
    const input = setup(86, [spell('GarenR', {}, { BaseDamage: 125, ExecuteDamage: 0.25 })])
    const { scenario, data } = input
    scenario.attacker.level = 6
    scenario.attacker.ranks = { Q: 0, W: 0, E: 0, R: 1 }
    scenario.attacker.runes = [{ id: 8224 }]
    scenario.targets[0]!.currentHealth = 900
    data.resolveBuild = createResolveBuild(data.patch, {}, tree, data.champions, 'en')
    expect(input.run('R').combo.total).toBeCloseTo(650 * 1.12)
    expect(trial({ id: 8224 }, [q()]).run().combo.total).toBe(80)
  })

  it('requires river position and converts Waterwalking before scaling Q', () => {
    expect(trial({ id: 8232, active: true }, [q()]).run().combo.total).toBeCloseTo(80 + 0.9 * 13)
    expect(trial({ id: 8232, active: false }, [q()]).run().combo.total).toBe(80)
    expect(trial({ id: 8232 }, [q()]).run().combo.reason).toBe('passive')
  })

  it('applies Grasp after sustained combat and accounts for previous ranged gains', () => {
    const rune = { id: 8437, active: false, stacks: 3 }
    const { run } = trial(rune, [aa(), aa(2), aa(2)])
    expect(run().combo.total).toBeCloseTo(3 * 56 + (630 + 3 * 2) * 0.014)
    expect(trial(rune, [aa(), aa(4)]).run().combo.total).toBe(112)
    // The second attack is not charged, and the health gained is now counted.
    expect(trial({ ...rune, active: true }, [aa(), aa()]).run().combo.total).toBeCloseTo(2 * 56 + (630 + 3 * 2) * 0.014)
  })

  it('separates an immobilizing hit from an existing root and waits 20 seconds for Aftershock', () => {
    const { run } = trial({ id: 8439, active: true }, [q(), q(19), q(1)])
    const { combo } = run()
    expect(combo.total).toBe(3 * 80 + 2 * 25)
    expect(combo.events.filter(e => e.source === '8439').map(e => e.time)).toEqual([2.5, 22.5])
    expect(trial({ id: 8439, active: true }, [q()], { ccImmune: true }).run().combo.total).toBe(80)
  })
})
