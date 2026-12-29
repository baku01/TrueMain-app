import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ActionKey, ChampionNumbers, ComboStep, Conditions, DamageData, DamageLine, DamageScenario } from '~/utils/damage'
import { calculateDamage } from '~/utils/damage'

// Independent totals from the 16.24 game files, client descriptions and ability pages.
// The three columns are level 11, level 11 with 60 bonus AD and 100 AP, and level 18.
// A fourth and fifth value repeat the level 11 cases with R3 instead of R2.
const patch = '16.24.1'
const names = { 126: 'jayce', 60: 'elise', 150: 'gnar', 76: 'nidalee' }
type Champion = keyof typeof names
type Form = 'cannon' | 'hammer' | 'human' | 'spider' | 'mini' | 'mega' | 'cougar'
type Values = [number, number, number, number?, number?]
type Measure = (line: DamageLine) => number
interface Options {
  half?: boolean
  resist?: boolean
  conditions?: Conditions
  measure?: Measure
}
type Case = [label: string, form: Form, sequence: string, values: Values, options?: Options]

function numbers(id: Champion): ChampionNumbers {
  return JSON.parse(readFileSync(resolve(__dirname, `../fixtures/damage-champions/${names[id]}.json`), 'utf8'))
}

// @ gives the absolute cast time. An untimed opening lets each cast finish.
// The W marked with * is where Gnar reaches full Fury.
function steps(sequence: string): ComboStep[] {
  let previous = 0
  return sequence.split(' ').map((token) => {
    const [button, at] = token.split('@')
    const step: ComboStep = { key: button!.replace('*', '') as ActionKey }
    if (button!.endsWith('*')) step.conditions = { form: 'mega' }
    if (at != null) {
      step.delay = Number(at) - previous
      previous = Number(at)
    }
    return step
  })
}

const total: Measure = line => line.total!
const part = (from: number, to = from): Measure => line => line.events
  .filter(event => event.step >= from && event.step <= to)
  .reduce((sum, event) => sum + event.damage, 0)
const magic: Measure = line => line.events.filter(event => event.type === 'magic')
  .reduce((sum, event) => sum + event.damage, 0)

function check(id: Champion, cases: Case[]) {
  const file = numbers(id)
  describe(names[id], () => {
    for (const [label, form, sequence, values, options = {}] of cases) {
      values.forEach((expected, column) => {
        if (expected == null) return
        const level = column === 2 ? 18 : 11
        const boosted = column === 1 || column === 4
        const health = boosted || level === 18 ? 3000 : 1000
        const resist = options.resist ? 100 : 0
        const lateRank = id === 150 ? 3 : 4
        const earlyRank = column >= 3 ? 3 : 2
        const R = id === 126 ? 1 : level === 18 ? lateRank : earlyRank
        const max = id === 126 ? 6 : 5
        const ranks = level === 18 ? { Q: max, W: max, E: max, R } : { Q: 3, W: 1, E: 5, R }
        it(`${label} (${form}, level ${level}, R${R}${boosted ? ', AD and AP' : ''})`, () => {
          const data: DamageData = {
            patch, champions: { [id]: file },
            resolveBuild: ({ side }) => boosted && side === 'attacker'
              ? { bonus: { attackDamage: 60, abilityPower: 100 } } : {},
          }
          const scenario: DamageScenario = {
            patch, crit: 'never',
            attacker: {
              championId: id, level, ranks, items: [], runes: [], spells: [],
              conditions: { form, ...options.conditions },
            },
            targets: [{
              kind: 'dummy', health, currentHealth: options.half ? health / 2 : health,
              armor: resist, magicResist: resist,
            }],
            combo: steps(sequence),
          }
          const line = calculateDamage(scenario, data).targets[0]!.combo
          expect(line.reason, sequence).toBeNull()
          const actual = (options.measure ?? total)(line)
          expect(Math.abs(actual - expected), `${sequence}: ${actual} instead of ${expected}`).toBeLessThanOrEqual(0.01)
        })
      })
    }
  })
}

const opening = 'Q E R'
const toHammer = 'E@0 Q@0 R@0.25 Q@0.25 E@1 AA@1.5'
const toCannon = 'Q@0 E@0.6 R@1 AA@1 Q@1.8'
check(126, [
  ['Q outside the gate', 'cannon', opening, [162, 240, 285], { conditions: { gate: false } }],
  ['Q through the gate', 'cannon', opening, [226.8, 336, 399], { conditions: { gate: true } }],
  ['hammer opening', 'hammer', opening, [352, 877, 970]],
  ['maximum health damage', 'hammer', 'E', [192, 636, 660]],
  ['four pulses', 'hammer', 'W', [140, 240, 440]],
  ['three quick attacks', 'cannon', 'W@0 AA@0 AA@0.4 AA@0.8', [202.217, 328.217, 433.125]],
  ['gate then hammer', 'cannon', toHammer, [770.094, 1482.294, 1630.25]],
  ['first hammer attack', 'cannon', toHammer, [191.294, 269.294, 261.25], { measure: part(5) }],
  ['hammer then cannon', 'hammer', toCannon, [610.294, 1273.294, 1386.25]],
  ['Q after the shred', 'hammer', toCannon, [95.294, 141.176, 172.727], { resist: true, measure: part(4) }],
  ['Q after the shred expires', 'hammer', 'R@1 AA@1 Q@7', [81, 120, 142.5], { resist: true, measure: part(2) }],
])

const jayce = numbers(126)
it.each([[5, 97.132], [10, 151.895], [15, 210.376], [16, 250.519]] as const)('hammer bonus at level %i', (level, expected) => {
  const scenario: DamageScenario = {
    patch, crit: 'never', combo: steps('R AA'),
    attacker: {
      championId: 126, level, ranks: { Q: 1, W: 1, E: 1, R: 1 }, items: [], runes: [], spells: [],
      conditions: { form: 'cannon' },
    },
    targets: [{ kind: 'dummy', health: 1000, armor: 0, magicResist: 0 }],
  }
  const data: DamageData = { patch, champions: { 126: jayce }, resolveBuild: () => ({}) }
  const line = calculateDamage(scenario, data).targets[0]!.combo
  expect(line.reason).toBeNull()
  expect(Math.abs(line.total! - expected)).toBeLessThanOrEqual(0.01)
})

const toSpider = 'Q@0 W@0.25 R@2 Q@2'
check(60, [
  ['human opening', 'human', opening, [140, 310, 280]],
  ['spider Q without the passive attack bonus', 'spider', opening, [110, 110, 170, 110, 110]],
  ['Q on missing health', 'spider', 'Q', [150, 275, 290], { half: true }],
  ['Q on current health', 'human', 'Q', [120, 205, 220], { half: true }],
  ['bite after Q and W', 'human', toSpider, [126, 158.95, 210], { measure: part(3) }],
  ['human then spider', 'human', toSpider, [326, 603.95, 710]],
  ['spider then human', 'spider', 'Q@0 R@0.25 Q@0.25', [245.6, 412.3, 443.2]],
  ['attack without spiderlings', 'spider', 'AA', [105.325, 180.325, 150, 115.325, 190.325]],
  ['attack after Rappel', 'spider', 'E@0 AA@3', [129.325, 219.325, 194, 149.325, 239.325]],
  ['human attack', 'human', 'AA', [81.325, 141.325, 106, 81.325, 141.325]],
])

const hop = { conditions: { bounce: true } }
const third = 'AA@0 Q@0.7 E@1.2'
const toMega = 'Q@0 AA@0.5 W*@1 E@2 R@3'
check(150, [
  ['hop onto the target, R deals zero', 'mini', opening, [467.901, 548.901, 622.42], hop],
  ['hop away from the target', 'mini', opening, [203.908, 284.908, 319.44], { conditions: { bounce: false } }],
  ['third hit', 'mini', third, [615.981, 976.981, 1196.82], hop],
  ['Hyper alone', 'mini', third, [60, 280, 460], { ...hop, measure: magic }],
  ['R without a wall', 'mega', opening, [931.659, 1151.659, 1252.19]],
  ['R into a wall', 'mega', opening, [1081.659, 1366.659, 1452.19], { conditions: { wall: true } }],
  ['Mega W', 'mega', 'W', [161.017, 221.017, 327.9]],
  ['Mega attack', 'mega', 'AA', [116.017, 176.017, 162.9]],
  ['transform on W', 'mini', toMega, [1075.639, 1406.639, 1544.58]],
  ['Mega hits without Hyper', 'mini', toMega, [783.65, 973.65, 1110.74], { measure: part(2, 4) }],
])

const near = 'Q@0 R@0.5 W@0.5 Q@1 E@1.5'
const far = 'Q@0 R@1.5 W@1.5 Q@2 E@2.5'
const close = { conditions: { distance: 'min' } }
const distant = { conditions: { distance: 'max' } }
check(76, [
  ['cougar opening', 'cougar', opening, [226.534, 408.534, 418.125, 311.534, 493.534]],
  ['bite at half health', 'cougar', 'Q', [156.868, 294.993, 315.234, 212.685, 361.435], { half: true }],
  ['pounce then bite', 'cougar', 'W@0 Q@0.5 E@1', [327.394, 569.88, 604.797, 465.234, 703.155]],
  ['near spear then cougar', 'human', near, [486.868, 803.477, 829.361, 644.873, 952.481], close],
  ['bite after near spear', 'human', near, [156.868, 266.477, 259.361, 214.873, 315.481], { ...close, measure: part(3) }],
  ['far spear then cougar', 'human', far, [773.193, 1198.877, 1209.89, 951.028, 1360.81], distant],
  ['bite after far spear', 'human', far, [195.693, 301.877, 302.39, 273.528, 363.81], { ...distant, measure: part(3) }],
])
