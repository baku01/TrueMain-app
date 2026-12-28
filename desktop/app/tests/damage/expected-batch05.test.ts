import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ActionKey, ChampionNumbers, Conditions, CritMode, DamageData, DamageLine, DamageScenario, InitialEffect } from '~/utils/damage'
import { calculateDamage } from '~/utils/damage'
import { actionStats } from '~/utils/damage/action-stats'
import { attackSpeed } from '~/utils/damage/fight'
import { prepare } from '~/utils/damage/prepare'
import { combat } from '~/utils/damage/timeline'

// Expected values computed from the 16.24 game files, the client texts and the wiki pages alone,
// apart from the kits. The fixtures are those files, cut down to the nodes the engine reads. A
// difference here is settled against the source, never by copying what the engine says.
// Values that rest on a page only: Master Yi's seven attacks, Ragnarok, and LeBlanc's R copying Q.

const patch = '16.24.1'
const champions = {
  yi: [11, 'masteryi'], tryndamere: [23, 'tryndamere'], nocturne: [56, 'nocturne'], trundle: [48, 'trundle'],
  olaf: [2, 'olaf'], hecarim: [120, 'hecarim'], gwen: [887, 'gwen'], viego: [234, 'viego'],
  lissandra: [127, 'lissandra'], leblanc: [7, 'leblanc'], swain: [50, 'swain'], galio: [3, 'galio'],
  gragas: [79, 'gragas'], taliyah: [163, 'taliyah'], zyra: [143, 'zyra'], aurora: [893, 'aurora'],
} as const
type Name = keyof typeof champions

const file = (name: string) =>
  JSON.parse(readFileSync(resolve(__dirname, `../fixtures/damage-champions/${name}.json`), 'utf8')) as ChampionNumbers

/** At level 11 and at level 18. */
type Pair = [number, number]
interface Scene {
  conditions?: Conditions
  initial?: InitialEffect[]
  crit?: CritMode
  armor?: number
  currentHealth?: number
  /** Ranks as `QWER` at both levels, where a case leaves the usual ones. */
  ranks?: [string, string]
}

const fighters: Name[] = ['yi', 'tryndamere', 'nocturne', 'trundle', 'olaf', 'hecarim', 'viego']
const earlyW: Name[] = ['trundle', 'lissandra', 'leblanc', 'gragas']

function build(name: Name, level: 11 | 18, scene: Scene) {
  const [id, alias] = champions[name]
  const [q, w, e, r] = [...(scene.ranks?.[level === 11 ? 0 : 1]
    ?? (level === 18 ? '5553' : earlyW.includes(name) ? '5312' : '5132'))].map(Number) as [number, number, number, number]
  const bonus = fighters.includes(name) ? { attackDamage: 60 } : { abilityPower: 100 }
  const data: DamageData = {
    patch,
    champions: { [id]: file(alias) },
    resolveBuild: ({ side }) => side === 'attacker' ? { bonus } : {},
  }
  const scenario: DamageScenario = {
    patch, crit: scene.crit ?? 'never', duration: 6,
    attacker: {
      championId: id, level, ranks: { Q: q, W: w, E: e, R: r }, items: [], runes: [], spells: [],
      conditions: scene.conditions, initial: scene.initial,
    },
    targets: [{
      kind: 'dummy', health: 3000, armor: scene.armor ?? 0, magicResist: 0, currentHealth: scene.currentHealth,
    }],
    combo: [{ key: 'AA' }],
  }
  return { data, scenario }
}

/** `Q AA@1`: each step with its instant in the line. Without one, it shares the instant before. */
function steps(written: string, conditions: Conditions[] = []) {
  let previous = 0
  return written.split(' ').map((token, i) => {
    const [key, at] = token.split('@')
    const time = at == null ? previous : Number(at)
    const delay = time - previous
    previous = time
    return { key: key as ActionKey, delay, conditions: conditions[i] }
  })
}

/** One button reads its own line, as the list of buttons shows it. A sequence reads the combo. */
function play(name: Name, level: 11 | 18, written: string, scene: Scene = {}, perStep?: Conditions[]): DamageLine {
  const { data, scenario } = build(name, level, scene)
  const combo = steps(written, perStep)
  const result = calculateDamage({ ...scenario, combo }, data).targets[0]!
  const line = combo.length === 1 ? result.lines.find(row => row.key === combo[0]!.key)! : result.combo
  expect(line.reason, `${name} ${written} at ${level}`).toBeNull()
  return line
}

function near(actual: number, expected: number, label: string, tolerance = 0.01) {
  expect(Math.abs(actual - expected), `${label}: ${actual} instead of ${expected}`).toBeLessThanOrEqual(tolerance)
}

type Measure = (line: DamageLine) => number
const total: Measure = line => line.total!
/** The total, which must all be of one type. */
const all = (type: keyof NonNullable<DamageLine['byType']>): Measure => (line) => {
  near(line.byType![type], line.total!, `the ${type} part`)
  return line.total!
}
const physical = all('physical')
const magic = all('magic')
const pure = all('true')
const magicShare: Measure = line => line.byType!.magic
const trueShare: Measure = line => line.byType!.true
const sum = (events: DamageLine['events']) => events.reduce((all, event) => all + event.damage, 0)
const ofStep = (step: number): Measure => line => sum(line.events.filter(event => event.step === step))
const first: Measure = line => line.events[0]!.damage
const last: Measure = line => line.events.at(-1)!.damage
const fromPlants: Measure = line => sum(line.events.filter(event => event.source === 'P'))

type Case = [label: string, name: Name, written: string, expected: Pair, measure?: Measure, scene?: Scene, perStep?: Conditions[]]

const health = (attackerHealthFraction: number): Scene => ({ conditions: { attackerHealthFraction } })
const told = (conditions: Conditions): Scene => ({ conditions })
const noQ: [string, string] = ['0132', '0553']

const cases: Case[] = [
  // Master Yi
  ['one attack', 'yi', 'AA', [146.938, 167.5], physical],
  ['the fourth attack strikes twice', 'yi', 'AA AA@1.25 AA@2.5 AA@3.75', [661.219, 753.75], physical],
  ['and the seventh', 'yi', 'AA AA@1.25 AA@2.5 AA@3.75 AA@5 AA@6.25 AA@7.5', [1175.5, 1340], physical],
  ['Alpha Strike', 'yi', 'Q', [329.284, 350.875], physical],
  ['Wuju on one attack', 'yi', 'E AA', [51, 61], trueShare],
  ['Wuju on four attacks', 'yi', 'E AA AA@1.25 AA@2.5 AA@3.75', [916.219, 1058.75], total],
  ['Wuju on Alpha Strike', 'yi', 'E Q', [396.222, 430.938], total],
  // Tryndamere, without Fury
  ['attack at full health', 'tryndamere', 'AA', [165.488, 202.5], physical],
  ['attack at 55% health', 'tryndamere', 'AA', [205.488, 242.5], physical, health(0.55)],
  ['attack at 10% health', 'tryndamere', 'AA', [245.488, 282.5], physical, health(0.1)],
  ['E at full health', 'tryndamere', 'E', [220, 300], physical],
  ['E at 55% health', 'tryndamere', 'E', [260, 340], physical, health(0.55)],
  // Nocturne
  ['Umbra Blades', 'nocturne', 'AA', [177.99, 207.6], physical, told({ passiveReady: true })],
  ['a critical Umbra Blades', 'nocturne', 'AA', [326.315, 380.6], physical, { conditions: { passiveReady: true }, crit: 'always' }],
  ['Q', 'nocturne', 'Q', [276, 276], physical],
  ['an attack on the trail', 'nocturne', 'Q AA@1', [479.325, 504], physical],
  ['the whole tether', 'nocturne', 'E', [170, 260], magic],
  ['the dash of R', 'nocturne', 'R', [347, 472], physical],
  ['the dash on the trail', 'nocturne', 'Q R@0.5 R@1', [689, 814], physical],
  // Trundle
  ['the bite of Q', 'trundle', 'Q', [349.606, 406.975], physical],
  ['the bite and an attack', 'trundle', 'Q AA AA@1', [557.093, 651.475], physical],
  ['the first half of R', 'trundle', 'R', [375, 450], first],
  ['each part of R after it', 'trundle', 'R', [93.75, 112.5], last],
  ['the whole of R', 'trundle', 'R', [750, 900], magic],
  ['an attack early in R', 'trundle', 'R AA@0.5', [93.049, 113.611], ofStep(1), { armor: 100 }],
  ['an attack after the drain', 'trundle', 'R AA@4.5', [104.68, 127.812], ofStep(1), { armor: 100 }],
  // Olaf
  ['Q', 'olaf', 'Q', [330, 330], physical],
  ['E', 'olaf', 'E', [244.621, 353.95], pure],
  ['an attack into the armor Q took', 'olaf', 'Q AA@1', [94.024, 115.5], ofStep(1), { armor: 100 }],
  ['an attack in Ragnarok', 'olaf', 'R AA@1', [236.553, 297.375], physical],
  ['E in Ragnarok', 'olaf', 'R E@1', [278.277, 398.688], pure],
  // Hecarim
  ['Q without stacks', 'hecarim', 'Q', [234, 234], physical],
  ['Q with three stacks', 'hecarim', 'Q', [267.696, 267.696], physical, { initial: [{ key: 'rampage', stacks: 3, remaining: 8 }] }],
  ['four Q in a row', 'hecarim', 'Q Q@4 Q@8 Q@12', [1003.392, 1003.392], physical],
  ['the whole of W', 'hecarim', 'W', [80, 240], magic],
  ['the shortest charge', 'hecarim', 'E AA', [248.468, 308.9], physical],
  ['the full charge', 'hecarim', 'E AA@3.5', [338.467, 428.9], physical, {}, [{ charged: true }, { charged: true }]],
  ['R', 'hecarim', 'R', [250, 350], magic],
  ['an attack with bonus move speed', 'hecarim', 'AA', [166.567, 199.7], physical, told({ bonusMoveSpeed: 45 })],
  // Gwen
  ['an attack', 'gwen', 'AA', [137.325, 162], total],
  ['its magic share', 'gwen', 'AA', [48, 48], magicShare],
  ['an attack after E', 'gwen', 'E AA@0.5', [172.325, 197], total],
  ['its magic share after E', 'gwen', 'E AA@0.5', [83, 83], magicShare],
  ['Q on the centre', 'gwen', 'Q', [322, 322], total],
  ['its true share', 'gwen', 'Q', [113, 113], trueShare],
  ['Q with four stacks', 'gwen', 'Q', [638, 638], total, { initial: [{ key: 'snippy', stacks: 4, remaining: 6 }] }],
  ['the true share with four stacks', 'gwen', 'Q', [175, 175], trueShare, { initial: [{ key: 'snippy', stacks: 4, remaining: 6 }] }],
  ['Q off centre', 'gwen', 'Q', [226, 226], magic, told({ center: false })],
  ['the first cast of R', 'gwen', 'R', [108, 128], magic],
  ['the three casts of R', 'gwen', 'R R@2 R@4', [972, 1152], magic],
  // Viego
  ['Q', 'viego', 'Q', [191.47, 214.5], physical],
  ['W', 'viego', 'W', [80, 300], magic],
  ['R without the Q passive', 'viego', 'R', [182.52, 222], physical, { ranks: noQ }],
  ['R on a hurt target', 'viego', 'R', [467.52, 567], physical, { ranks: noQ, currentHealth: 1500 }],
  // Lissandra
  ['Q', 'lissandra', 'Q', [295, 295], magic],
  ['W', 'lissandra', 'W', [210, 280], magic],
  ['E', 'lissandra', 'E', [130, 270], magic],
  ['R', 'lissandra', 'R', [325, 425], magic],
  // LeBlanc
  ['Q', 'leblanc', 'Q', [200, 200], magic],
  ['W', 'leblanc', 'W', [245, 325], magic],
  ['the whole chain', 'leblanc', 'E', [255, 495], magic],
  ['W sets off the sigil', 'leblanc', 'Q W@0.5', [645, 725], magic],
  ['E sets off the sigil', 'leblanc', 'Q E@0.5', [655, 895], magic],
  ['R copies W', 'leblanc', 'W R@1', [650, 895], magic],
  ['R copies E', 'leblanc', 'E R@0.5', [830, 1310], magic],
  ['R copies Q', 'leblanc', 'Q R@0.5', [590, 670], magic],
  ['and W sets off its sigil', 'leblanc', 'Q R@0.5 W@1', [1215, 1535], magic],
  // Swain
  ['one bolt of Q', 'swain', 'Q', [225, 225], magic, told({ bolts: 1 })],
  ['five bolts of Q', 'swain', 'Q', [450, 450], magic, told({ bolts: 5 })],
  ['W', 'swain', 'W', [130, 310], magic],
  ['E', 'swain', 'E', [240, 320], magic],
  ['one part of the drain', 'swain', 'R', [14.5, 19.5], first],
  ['the last part of the drain', 'swain', 'R', [14.5, 19.5], last],
  ['Demonflare', 'swain', 'R R@3', [290, 390], ofStep(1)],
  // Galio, without bonus magic resist
  ['Colossal Smash', 'galio', 'AA', [203.536, 273.5], magic, told({ passiveReady: true })],
  ['the blast of Q', 'galio', 'Q', [280, 280], first],
  ['Q and its tornado', 'galio', 'Q', [640, 640], magic],
  ['W without charge', 'galio', 'W', [50, 90], magic],
  ['W fully charged', 'galio', 'W', [150, 270], magic, told({ charged: true })],
  ['E', 'galio', 'E', [270, 340], magic],
  ['R', 'galio', 'R', [320, 420], magic],
  // Gragas
  ['Q burst on landing', 'gragas', 'Q', [320, 320], magic],
  ['Q fully fermented', 'gragas', 'Q', [480, 480], magic, told({ charged: true })],
  ['the attack with W', 'gragas', 'W AA@0.75', [454.712, 543.5], total],
  ['the bonus of W alone', 'gragas', 'W AA@0.75', [360, 420], magicShare],
  ['E', 'gragas', 'E', [140, 320], magic],
  ['R', 'gragas', 'R', [380, 480], magic],
  // Taliyah
  ['Q with one stone on the target', 'taliyah', 'Q', [175, 175], magic, told({ rocks: 1 })],
  ['Q with five stones on the target', 'taliyah', 'Q', [455, 455], magic, told({ rocks: 5 })],
  ['Q on Worked Ground', 'taliyah', 'Q', [315, 315], magic, told({ workedGround: true })],
  ['E left on the ground', 'taliyah', 'E', [230, 320], magic],
  ['one stone set off', 'taliyah', 'E W@0.5', [320, 440], magic, told({ stones: 1 })],
  ['four stones set off', 'taliyah', 'E W@0.5', [455, 620], magic, told({ stones: 4 })],
  // Zyra
  ['Q without plants', 'zyra', 'Q', [285, 285], magic],
  ['E without plants', 'zyra', 'E', [190, 260], magic],
  ['R without plants', 'zyra', 'R', [370, 470], magic],
  ['one plant attack', 'zyra', 'Q', [70.294, 95], fromPlants, told({ plantHits: 1 })],
  ['one enraged plant attack', 'zyra', 'Q', [105.441, 142.5], fromPlants, told({ plantHits: 1, enragedPlants: true })],
  // Aurora
  ['the way out of Q', 'aurora', 'Q', [185, 185], first],
  ['Q and its return', 'aurora', 'Q Q@0.5', [375.704, 375.704], magic],
  // 1685 before Q: the target has 1500 left when the return lands.
  ['the return on a hurt target', 'aurora', 'Q Q@0.5', [231.25, 231.25], last, { currentHealth: 1685 }],
  ['E', 'aurora', 'E', [230, 310], magic],
  ['R', 'aurora', 'R', [345, 445], magic],
  ['the third attack exorcises', 'aurora', 'AA AA@1.5 AA@3', [348.975, 423], total],
  ['its magic share', 'aurora', 'AA AA@1.5 AA@3', [111, 111], magicShare],
  ['E exorcises after Q', 'aurora', 'Q Q@0.5 E@1', [716.704, 796.704], magic],
]

describe.each([11, 18] as const)('at level %i', (level) => {
  const column = level === 11 ? 0 : 1
  it.each(cases)('%s (%s: %s)', (label, name, written, expected, measure = total, scene = {}, perStep = undefined) => {
    near(measure(play(name, level, written, scene, perStep)), expected[column], `${name}, ${label}`)
  })
})

// Attacks a second right after the button, or from the start of the line without one.
const speeds: [label: string, name: Name, button: ActionKey | null, expected: Pair, scene?: Scene][] = [
  ['Highlander', 'yi', 'R', [1.134, 1.409]],
  ['the passive of W', 'nocturne', null, [1.108, 1.412]],
  ['inside the frozen domain', 'trundle', 'W', [1.309, 1.737]],
  ['at full health', 'olaf', null, [0.884, 1.039]],
  ['at 65% health', 'olaf', null, [1.147, 1.386], health(0.65)],
  ['at 30% health', 'olaf', null, [1.411, 1.733], health(0.3)],
  ['with W', 'olaf', 'W', [1.162, 1.594]],
  ['with E', 'gwen', 'E', [1.206, 1.506]],
  ['inside the Mist', 'viego', 'E', [1.08, 1.295]],
]

describe.each([11, 18] as const)('attack speed at level %i', (level) => {
  it.each(speeds)('%s (%s)', (label, name, button, expected, scene = {}) => {
    const { data, scenario } = build(name, level, scene)
    const input = prepare(scenario, scenario.targets[0]!, data)
    const line = combat(input, 'combo')
    if (button) line.act({ key: button }, 0, 0, wait => wait ?? 0)
    const now = actionStats(input, line.counters, 0, { key: 'AA' }, 1, { ...input.initial.conditions })
    near(attackSpeed(now), expected[level === 11 ? 0 : 1], `${name}, ${label}`, 0.001)
  })
})
