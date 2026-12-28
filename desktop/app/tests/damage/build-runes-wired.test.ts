import { describe, expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import type { ComboStep, DamageBuild } from '~/utils/damage/types'
import { RUNE_TREE } from '../kit-fixtures'
import { calc, num, setup, spell } from './motor-fixtures'

// One engine test for each rune the calculator used to refuse. Attack damage is 100,
// attack speed and its ratio 1; the rune numbers are those of perks.cdtb.bin.json 16.24.
const [domination, sorcery, precision] = RUNE_TREE.styles
const tree = {
  ...RUNE_TREE,
  styles: [
    { ...domination!, keystones: [8112, 8128, 9923] }, sorcery!, { ...precision!, keystones: [8005, 8008, 8010] },
    { styleId: 8400, name: 'Resolve', iconUrl: '', keystones: [8437], subRows: [[8401], [8473], [8242]] },
    { styleId: 8300, name: 'Inspiration', iconUrl: '', keystones: [8351, 8360, 8369], subRows: [[8306], [8313], [8347]] },
  ],
}
const aa = (delay = 0): ComboStep => ({ key: 'AA', delay })

function play(build: Partial<DamageBuild>, combo: ComboStep[], championId = 25, spells: unknown[] = []) {
  const fixture = setup(championId, spells)
  const { scenario, data } = fixture
  data.resolveBuild = createResolveBuild(data.patch, {}, tree, data.champions, 'en')
  scenario.attacker = {
    ...scenario.attacker, level: 18, conditions: { melee: true, adaptive: 'physical' }, ...build,
  }
  scenario.combo = combo
  return fixture
}

describe('runes read hit by hit', () => {
  it('builds Conqueror over three attacks', () => {
    // Two stacks an attack, 4 force each at level 18: +4.8 attack damage per attack.
    const { run } = play({ runes: [{ id: 8010 }] }, [aa(), aa(1), aa(1)])
    expect(run().combo.total).toBeCloseTo(100 + 104.8 + 109.6)
  })

  it('adds Lethal Tempo\'s bolt once six stacks are up', () => {
    // Six stacks at 6%: 36% bonus attack speed, bolt 30 x 1.36 on the seventh attack.
    const { run } = play({ runes: [{ id: 8008 }] }, [aa(), ...Array.from({ length: 6 }, () => aa(1))])
    expect(run().combo.total).toBeCloseTo(7 * 100 + 40.8)
  })

  it('gives Hail of Blades\' true damage to three attacks', () => {
    const { run } = play({ runes: [{ id: 9923 }] }, [aa(), aa(0.5), aa(0.5), aa(0.5)])
    expect(run().combo.total).toBeCloseTo(4 * 100 + 3 * 20)
  })

  it('lands First Strike\'s 7% after 0.4 s', () => {
    const { combo } = play({ runes: [{ id: 8369 }] }, [aa()]).run()
    expect(combo.total).toBeCloseTo(107)
    expect(combo.events.filter(h => h.source === '8369').map(h => h.time)).toEqual([0.4])
  })

  it('blocks 60 on three attacks with the target\'s Bone Plating', () => {
    const { scenario, run } = play({}, [aa(), aa(0.2), aa(0.2), aa(0.2), aa(0.2)])
    scenario.targets[0]!.runes = [{ id: 8473 }]
    expect(run().combo.total).toBeCloseTo(100 + 3 * 40 + 100)
  })

  it('gives an exhausted target Unflinching\'s 10 armor', () => {
    const { scenario, run } = play({ spells: [3] }, [{ key: 'D' }, aa(0.5)])
    scenario.targets[0]!.runes = [{ id: 8242 }]
    expect(run().combo.total).toBeCloseTo(100 * 100 / 110)
  })

  it('procs Cheap Shot on the attack after Garen\'s Q silence', () => {
    const q = spell('GarenQ', { TotalDamage: calc(num(130)) }, { SilenceDuration: 1.5 })
    const open: ComboStep = { key: 'Q', conditions: { impaired: false } }
    const { scenario, run } = play({ level: 11, runes: [{ id: 8126, active: false }] }, [open, aa(1)], 86, [q])
    expect(run().combo.total).toBeCloseTo(130 + 100 + 10 + 35 * 10 / 17)
    // A silence without a duration is unknown on the next attack, not absent.
    const untimed = spell('GarenQ', { TotalDamage: calc(num(130)) })
    const other = play({ level: 11, runes: [{ id: 8126, active: false }] }, scenario.combo, 86, [untimed])
    expect(other.run().combo.total).toBeNull()
  })
})
