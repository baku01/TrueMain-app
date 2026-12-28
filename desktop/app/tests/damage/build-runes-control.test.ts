import { describe, expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import { runeTenacity } from '~/utils/damage/build/runes'
import type { ComboStep, DamageBuild } from '~/utils/damage/types'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, num, setup, spell, stat } from './motor-fixtures'

const tree = {
  ...RUNE_TREE,
  styles: [...RUNE_TREE.styles, {
    styleId: 8400, name: 'Resolve', iconUrl: '', keystones: [8437, 8439, 8465],
    subRows: [[8401], [8473], [8242, 8453]],
  }, {
    styleId: 8300, name: 'Inspiration', iconUrl: '', keystones: [8351, 8360, 8369],
    subRows: [[8306, 8304, 8321], [8313, 8352, 8345], [8347, 8410, 8316]],
  }],
}
const items = {
  3077: item(3077, { totalGold: 1200, description: '<stats>20 Attack Damage</stats><active>Crescent</active>' }),
  8010: item(8010, { totalGold: 2900, description: '<stats></stats><passive>Vile Decay</passive>' }),
  3111: item(3111, {
    totalGold: 1250, tags: ['Boots'], description: '<stats>20 Magic Resist<br>45 Move Speed<br>30% Tenacity</stats>',
  }),
  3152: item(3152, {
    totalGold: 2650, description: '<stats>60 Ability Power<br>350 Health<br>10 Ability Haste</stats><active>Supersonic</active>',
  }),
  3116: item(3116, {
    totalGold: 2600, description: '<stats>65 Ability Power<br>400 Health</stats><passive>Rimefrost</passive>',
  }),
  6655: item(6655, {
    totalGold: 2750, description: '<stats>100 Ability Power<br>600 Mana<br>10 Ability Haste</stats><passive>Echo</passive>',
  }),
}
const aa = (delay = 0): ComboStep => ({ key: 'AA', delay })
const q = (delay = 0): ComboStep => ({ key: 'Q', delay })
const d: ComboStep = { key: 'D' }

// 16.24 MorganaQ rank 1, 56 base AD + 3.5 per level from the champion bin.
function morgana(build: Partial<DamageBuild>, combo: ComboStep[], level = 1) {
  const fixture = setup(25, [spell('MorganaQ', { TotalDamage: calc(num(80), stat(0.9)) }, { RootDuration: 2 })])
  const { scenario, data, stats } = fixture
  Object.assign(stats, { attackdamage: 56, attackdamageperlevel: 3.5, hp: 630, hpperlevel: 104 })
  scenario.attacker = { ...scenario.attacker, level, ranks: { Q: 1, W: 0, E: 0, R: 0 }, ...build }
  scenario.combo = combo
  data.resolveBuild = createResolveBuild(data.patch, items, tree, data.champions, 'en')
  return fixture
}

// Level-1 base AD from the 16.24 champion bins.
function solo(championId: number, attackdamage: number, cast: unknown, build: Partial<DamageBuild>, combo: ComboStep[]) {
  const fixture = setup(championId, [cast])
  const { scenario, data, stats } = fixture
  stats.attackdamage = attackdamage
  scenario.attacker = { ...scenario.attacker, level: 1, ...build }
  scenario.combo = combo
  data.resolveBuild = createResolveBuild(data.patch, items, tree, data.champions, 'en')
  return fixture
}

describe('rune triggers on a real build resolver', () => {
  it('ends the root sooner on a tenacious target', () => {
    const { scenario, run } = morgana({ runes: [{ id: 8126 }] }, [q(), aa(1.9)])
    expect(run().combo.total).toBe(146) // 80 + 56 + 10
    const target = scenario.targets[0]!
    target.runes = [{ id: 5013 }]
    expect(runeTenacity(target.runes)).toBe(0.15)
    // 2 * .85 = 1.70 s: the attack at 1.9 s finds the target free.
    expect(run().combo.total).toBe(136)
    scenario.combo = [q(), aa(1.5)]
    expect(run().combo.total).toBe(146)
    target.items = [{ id: 3111 }] // 2 * .85 * .70 = 1.19 s, and 20 magic resist
    expect(run().combo.total).toBeCloseTo(80 / 1.2 + 56)
  })

  it('uses Exhaust before the first hit and lets its slow expire', () => {
    const { scenario, run } = morgana({ runes: [{ id: 8126 }], spells: [3] }, [d, q(0.5)])
    expect(run().combo.total).toBe(80 + 10)
    scenario.combo = [d, q(4)]
    expect(run().combo.total).toBe(80)
    scenario.combo = [d, q(0.5)]
    scenario.targets[0]!.runes = [{ id: 5013 }]
    expect(run().combo.total).toBe(80 + 10) // 3 * .85 = 2.55 s, still slowed
  })

  it('starts a new window at Teleport arrival after an earlier Flash', () => {
    const build = { runes: [{ id: 8143 }], spells: [4, 12] }
    const { run } = morgana(build, [d, aa(), { key: 'F', delay: 12 }, aa(0.5)], 18)
    expect(run().combo.byType).toEqual({ physical: 231, magic: 0, true: 160 })
  })

  it('does not prime Sudden Impact from a dash during cooldown', () => {
    const build = { items: [{ id: 3152 }], spells: [4], runes: [{ id: 8143 }] }
    const rocket = (delay: number): ComboStep => ({ key: 'item', itemId: 3152, delay })
    const { scenario, run } = morgana(build, [d, aa(), rocket(9), aa(2)], 18)
    expect(run().combo.total).toBe(2 * 115.5 + 144 + 80)
    scenario.combo = [d, aa(), rocket(11), aa(1)]
    const combo = run().combo
    expect(combo.total).toBe(2 * 115.5 + 144 + 160)
    expect(combo.events.filter(h => h.source === '8143').map(h => h.time)).toEqual([0, 11])
  })

  it('consumes a final shield once and never guesses Barrier strength', () => {
    const build = {
      spells: [21], runes: [{ id: 8401, active: false }, { id: 8453 }],
      conditions: { adaptive: 'magic' },
    }
    const { scenario, run } = morgana(build, [d, aa()])
    expect(run().combo.total).toBeNull()
    // The supplied value already includes Revitalize (100 * 1.05).
    const barrier: ComboStep = { key: 'D', conditions: { newShield: 105, shieldDuration: 2.5 } }
    scenario.combo = [barrier, aa(), aa()]
    expect(run().combo.total).toBeCloseTo(112 + 5 + 0.15 * 105)
    scenario.combo = [barrier, aa(4.5)]
    expect(run().combo.total).toBe(56)
  })

  it('never assumes the size of a champion shield', () => {
    const build = { runes: [{ id: 8401, active: false }], conditions: { adaptive: 'magic' } }
    const { scenario, run } = morgana(build, [{ key: 'E' }, aa()], 3)
    scenario.attacker.ranks = { Q: 1, W: 0, E: 1, R: 0 }
    expect(run().combo.total).toBeNull()
    scenario.combo = [{ key: 'E', conditions: { newShield: 100, shieldDuration: 5 } }, aa()]
    // Attack 56 + 3.5 * 1.475, then 5 + 25 * 2 / 17 + 15% of the shield.
    expect(run().combo.total).toBeCloseTo(61.1625 + 5 + 50 / 17 + 15)
  })

  it('takes no Cheap Shot from the echo\'s proc damage', () => {
    const { run } = morgana({ items: [{ id: 6655 }], runes: [{ id: 8126 }] }, [q()])
    expect(run().combo.reason).toBeNull()
    // Q of 80 + 90% of 100 AP, then the echo of 80 and five repeats of 16.
    expect(run().combo.total).toBeCloseTo(170 + 80 + 5 * 16)
    expect(run().combo.events.some(h => h.source === '8126')).toBe(false)
  })

  it('sees an item slow before calling the next attack free of control', () => {
    const annieQ = spell('AnnieQ', { TotalDamage: calc(num(80), stat(0.8)) })
    const build = { items: [{ id: 3116 }], runes: [{ id: 8126, active: false }] }
    // Annie's kit is not reviewed for controls, so the user says she met a free target.
    const open: ComboStep = { key: 'Q', conditions: { impaired: false } }
    const { scenario, run } = solo(1, 50, annieQ, build, [open, aa(0.5)])
    scenario.attacker.ranks = { Q: 1, W: 0, E: 0, R: 0 }
    expect(run().combo.total).toBeCloseTo(80 + 0.8 * 65 + 50 + 10)
    scenario.combo = [open, { ...aa(0.5), conditions: { impaired: true } }]
    expect(run().combo.total).toBeCloseTo(80 + 0.8 * 65 + 50 + 10)
    scenario.combo = [open, { ...aa(1.5), conditions: { impaired: false } }]
    expect(run().combo.total).toBeCloseTo(80 + 0.8 * 65 + 50)
    scenario.combo = [open, aa(1.5)]
    expect(run().combo.total).toBeNull()
  })

  it('takes Cheap Shot after Garen silences, never on the hit that silences', () => {
    // 100 AD dummy fight: GarenQ 130 with SilenceDuration 1.5, Cheap Shot at level 11 is 10 + 35 * 10 / 17.
    const garenQ = spell('GarenQ', { TotalDamage: calc(num(30), stat(1, 2)) }, { SilenceDuration: 1.5 })
    const build = { runes: [{ id: 8126, active: false }] }
    const { scenario, run } = solo(86, 100, garenQ, build, [q(), aa(0.5)])
    scenario.attacker.level = 11
    scenario.attacker.ranks = { Q: 1, W: 0, E: 0, R: 0 }
    expect(run().combo.total).toBeCloseTo(130 + 100 + 10 + 35 * 10 / 17)
    expect(run().line('Q').total).toBe(130)
  })

  it('refuses Cheap Shot after an untimed silence, unless the step says otherwise', () => {
    const garenQ = spell('GarenQ', { TotalDamage: calc(num(30), stat(1, 2)) })
    const build = { runes: [{ id: 8126, active: false }] }
    const { scenario, run } = solo(86, 100, garenQ, build, [q(), aa(0.5)])
    scenario.attacker.level = 11
    scenario.attacker.ranks = { Q: 1, W: 0, E: 0, R: 0 }
    // The silenced target takes the bonus on the attack, never shown without it.
    expect(run().combo).toMatchObject({ total: null, reason: 'passive' })
    // The hit that silences cannot use its own silence.
    expect(run().line('Q').total).toBe(130)
    scenario.combo = [q(), { ...aa(0.5), conditions: { impaired: true } }]
    expect(run().combo.total).toBeCloseTo(130 + 100 + 10 + 35 * 10 / 17)
  })

  it('adds what an item active\'s area damage triggers, or refuses it', () => {
    const use = (itemId: number): ComboStep => ({ key: 'item', itemId })
    const { scenario, run } = morgana({ items: [{ id: 3152 }] }, [use(3152)])
    // 135 + 15% of 60 AP from the belt.
    expect(run().combo.total).toBe(144)
    function activate(itemId: number, others: number[] = [], runes: DamageBuild['runes'] = []) {
      scenario.attacker.items = [itemId, ...others].map(id => ({ id }))
      scenario.attacker.runes = runes
      scenario.combo = [use(itemId)]
      return run().combo
    }
    // With Luden, 160 AP: 159 from the belt, then 83 and five echoes of 16.6.
    expect(activate(3152, [6655]).total).toBeCloseTo(159 + 83 + 5 * 16.6)
    const refused = { total: null, reason: 'activeEffects' }
    expect(activate(3152, [8010])).toMatchObject(refused)
    expect(activate(3152, [], [{ id: 8229 }])).toMatchObject(refused)
    // A slow alone changes no total: Tiamat is 75% of 56 + 20 AD.
    expect(activate(3077, [3116]).total).toBe(57)
    expect(activate(3077, [3116], [{ id: 8126, active: false }])).toMatchObject({ total: null, reason: 'passive' })
    // Aery already fires on an active: 144 + 10 + 5% of 60 AP.
    expect(activate(3152, [], [{ id: 8214 }]).total).toBe(157)
    scenario.attacker.items = [{ id: 3152 }, { id: 6655 }]
    scenario.attacker.runes = []
    scenario.combo = [aa()]
    expect(run().combo.total).toBe(56)
  })

  it('refuses a target with Unflinching, which any control would activate', () => {
    // GarenQ 1000 on 100 armor is 500 without the rune. Its silence has no duration here.
    const garenQ = spell('GarenQ', { TotalDamage: calc(num(1000)) })
    const { scenario, run } = solo(86, 100, garenQ, {}, [q()])
    scenario.attacker.ranks = { Q: 1, W: 0, E: 0, R: 0 }
    scenario.targets[0]!.armor = 100
    expect(run().combo.total).toBe(500)
    scenario.targets[0]!.runes = [{ id: 8242 }]
    expect(run().combo).toMatchObject({ total: null, reason: 'passive' })
  })

  it('counts Glacial Augment rays for three seconds after a root', () => {
    const { scenario, run } = morgana({ runes: [{ id: 8351 }, { id: 8126 }] }, [q(), aa(2.5)])
    expect(run().combo.total).toBeNull()
    // The hit that roots cannot have rays of its own root behind it.
    expect(run().line('Q').total).toBe(80)
    scenario.combo = [q(), aa(5.5)]
    expect(run().combo.total).toBe(80 + 56)
  })

  it('asks whether a movement ability moved before Sudden Impact', () => {
    const ezrealE = spell('EzrealE', { Damage: calc(num(80), stat(0.75)) })
    const e = (mobility?: boolean): ComboStep => ({ key: 'E', conditions: mobility == null ? {} : { mobility } })
    const { scenario, run } = solo(81, 60, ezrealE, { runes: [{ id: 8143, active: false }] }, [e(), aa()])
    scenario.attacker.ranks = { Q: 0, W: 0, E: 1, R: 0 }
    expect(run().combo.total).toBeNull()
    scenario.combo = [e(true), aa()]
    expect(run().combo.total).toBe(80 + 20 + 60)
    scenario.combo = [e(false), aa()]
    expect(run().combo.total).toBe(80 + 60)
  })
})
