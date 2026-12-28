import { describe, expect, it } from 'vitest'
import { createResolveBuild } from '~/utils/damage/build'
import type { ComboStep, DamageBuild } from '~/utils/damage/types'
import { item, RUNE_TREE } from '../kit-fixtures'
import { calc, num, setup, spell, stat } from './motor-fixtures'

// Numbers app 0.5.253 showed wrong, one case each.

const [domination, ...others] = RUNE_TREE.styles
const tree = {
  ...RUNE_TREE,
  styles: [{ ...domination!, keystones: [8112, 8128, 9923] }, ...others, {
    styleId: 8400, name: 'Resolve', iconUrl: '', keystones: [8439], subRows: [[8401], [8473], [8242]],
  }],
}
const row = (id: number, stats: string) => item(id, { description: `<stats>${stats}</stats><passive>Effect</passive>` })
const items = {
  3032: row(3032, '50 Attack Damage<br>45% Attack Speed'),
  3047: row(3047, '25 Armor'),
  3124: row(3124, '30 Attack Damage<br>30 Ability Power<br>25% Attack Speed'),
}
const melee = { melee: true, adaptive: 'physical' }
const aa = (delay = 0): ComboStep => ({ key: 'AA', delay })
const q = (delay = 0): ComboStep => ({ key: 'Q', delay })

function play(build: Partial<DamageBuild>, combo: ComboStep[], championId = 25, scripts: unknown[] = []) {
  const fixture = setup(championId, scripts)
  const { scenario, data } = fixture
  data.resolveBuild = createResolveBuild(data.patch, items, tree, data.champions, 'en')
  scenario.attacker = { ...scenario.attacker, conditions: melee, ...build }
  scenario.combo = combo
  return fixture
}

const hits = (fixture: ReturnType<typeof play>, source: string) =>
  fixture.run().combo.events.filter(event => event.source === source).map(event => event.time)

const onAttack = [
  [81, spell('EzrealQ', { Damage: calc(num(50)) }, { CDRefund: 1.5 })],
  [21, spell('MissFortuneRicochetShot', { TotalDamageTooltip: calc(num(50)) })],
] as const

// wiki.leagueoflegends.com/en-us/Attack_effects: this Q is on-attack. It takes the bolt of Lethal Tempo at six
// stacks, and attack, Q, attack are three attacks for Hail of Blades and for the Phantom Hit.
describe.each(onAttack)('the on-attack Q of champion %d', (id, script) => {
  const conditions = { melee: false, adaptive: 'physical', sameTarget: true }

  it('counts for Lethal Tempo and Hail of Blades', () => {
    expect(hits(play({ conditions, runes: [{ id: 8008, stacks: 6 }] }, [q()], id, [script]), '8008')).toHaveLength(1)
    expect(hits(play({ conditions, runes: [{ id: 9923 }] }, [aa(), q(0.5), aa(0.5)], id, [script]), '9923')).toHaveLength(3)
  })

  it('counts for the Phantom Hit of Guinsoo', () => {
    const build = { conditions, items: [{ id: 3124, stacks: 4 }] }
    expect(hits(play(build, [aa(), q(0.5), aa(0.5)], id, [script]), '3124')).toEqual([0, 0.5, 1, 1.15])
  })
})

const card = () => [
  spell('PickACard', { GoldDamage: calc(num(88.94)) }),
  spell('CardmasterStack', { BonusDamage: calc(num(65)) }, { AttackSpeedBonus: 15 }),
]

// wiki.leagueoflegends.com/en-us/Guinsoo's_Rageblade#Notes: the repeated on-hit also advances Stacked Deck.
// Counting attacks alone, eleven of them give two E bonuses where the game gives three.
it('refuses the Phantom Hit on a champion whose kit counts contacts', () => {
  const { run } = play({ items: [{ id: 3124, stacks: 4 }] }, [aa(), aa(0.5), aa(0.5)], 4, card())
  expect(run().combo.reason).toBe('effect')
})

describe('triggers declared on the attacker', () => {
  // wiki.leagueoflegends.com/en-us/Sudden_Impact: one movement arms one proc, 20 + 60 x 10/17 = 55.3 at level 11.
  // Declared on the attacker it armed all three attacks: 165.9.
  it('asks for the Sudden Impact movement on the action', () => {
    const runes = [{ id: 8143 }]
    const whole = play({ runes, conditions: { ...melee, mobility: true } }, [aa(), aa(10), aa(10)])
    expect(whole.run().combo.reason).toContain('action that moves')
    const step = play({ runes }, [{ key: 'AA', conditions: { mobility: true } }, aa(10), aa(10)])
    expect(step.run().combo.total).toBeCloseTo(300 + 20 + 60 * 10 / 17)
  })

  // wiki.leagueoflegends.com/en-us/Aftershock needs an immobilization. Declared on the attacker, a plain attack
  // set it off: 25 + 95 x 10/17 = 80.9 at level 11 with no bonus health.
  it('asks for the Aftershock immobilize on the action', () => {
    const runes = [{ id: 8439, active: true }]
    const whole = play({ runes, conditions: { ...melee, immobilizes: true } }, [aa()])
    expect(whole.run().combo.reason).toContain('action that does it')
    const step = play({ runes }, [{ key: 'AA', conditions: { immobilizes: true } }])
    expect(step.run().combo.total).toBeCloseTo(100 + 25 + 95 * 10 / 17)
  })

  // wiki.leagueoflegends.com/en-us/Cheap_Shot: 10 + 35 x 10/17 = 30.6 at level 11, every 4 s. Control declared on
  // the attacker holds all fight: two procs, 61.2, where one stun at the start would give one.
  it('says that Cheap Shot takes the target as controlled all fight', () => {
    const premise = 'Cheap Shot: the target is under crowd control for the whole fight.'
    const build = { runes: [{ id: 8126 }], conditions: { ...melee, impaired: true } }
    const { combo } = play(build, [aa(), aa(5)]).run()
    expect(combo.total).toBeCloseTo(200 + 2 * (10 + 35 * 10 / 17))
    expect(combo.assumptions).toContain(premise)
    expect(play({ runes: [{ id: 8126 }] }, [aa()]).run().combo.assumptions).not.toContain(premise)
  })
})

// wiki.leagueoflegends.com/en-us/Template:Data_Caitlyn/Yordle_Snap_Trap: a caught target is immune for 3 s. A
// second catch inside them added another Headshot and trap bonus that the game does not deal.
it('refuses a second trap on Caitlyn\'s target within 3 s', () => {
  const scripts = [
    spell('CaitlynPassive', { HeadShotBonusDamage: calc(num(50)) }, { AttacksPerHeadshot: 5, BrushStackBonus: 1 }),
    spell('CaitlynW', { HeadShotBonusDamage: calc(num(125)) }),
  ]
  const w = (delay = 0): ComboStep => ({ key: 'W', delay, conditions: { trapped: true } })
  const { scenario, run } = play({}, [w(), aa(), w(1), aa()], 51, scripts)
  expect(run().combo.reason).toBe('trapImmune')
  scenario.combo = [w(), aa(), w(3), aa()]
  expect(run().combo.total).toBeCloseTo(2 * (100 + 50 + 125))
})

// wiki.leagueoflegends.com/en-us/Guinsoo's_Rageblade#Notes: an empowered attack is an attack, on any button.
describe('empowered attacks off the AA step', () => {
  const garenQ = () => [spell('GarenQ', { TotalDamage: calc(num(30), stat(1.5, 2)) })]

  it('counts Decisive Strike for the Phantom Hit', () => {
    // Garen at level 11: 108.4875 base AD + 30 = 138.4875. Two attacks, Decisive Strike at 30 + 1.5 AD = 237.73,
    // and four on-hits of 30: one per swing and the repeat on the third.
    const garen = play({ items: [{ id: 3124, stacks: 4 }] }, [aa(), aa(), q()], 86, garenQ())
    Object.assign(garen.stats, { attackdamage: 69, attackdamageperlevel: 4.5 })
    expect(garen.run().combo.total).toBeCloseTo(634.706, 2)
  })

  it('refuses on-attack items where nothing says how the attack counts', () => {
    expect(play({ items: [{ id: 3032, stacks: 0 }] }, [q()], 86, garenQ()).run().combo.reason).toBe('effect')
    expect(play({ items: [{ id: 3124, stacks: 4 }] }, [{ key: 'W' }], 4, card()).run().combo.reason).toBe('effect')
  })
})

// wiki.leagueoflegends.com/en-us/Damage, Unexpected effect tags: the card of Twisted Fate is not basic damage,
// so the 10% of Plated Steelcaps does not apply: 88.94 stays whole, not 80.04.
it('leaves the card of Twisted Fate whole against Plated Steelcaps', () => {
  const { scenario, run } = play({}, [{ key: 'W' }], 4, card())
  scenario.targets[0]!.items = [{ id: 3047 }]
  expect(run().combo.total).toBeCloseTo(88.94)
})
