import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ActionKey, ChampionNumbers, CombatStats, Conditions, DamageData, DamageLine, DamageScenario, InitialEffect } from '~/utils/damage'
import { calculateDamage } from '~/utils/damage'

// The opening combo, Q E R with no delay between them, computed from the 16.24 game files, the client
// texts and the wiki pages alone, apart from the kits. The fixtures are those files, cut down to the
// nodes the engine reads. A difference here is settled against the source, never by copying what the
// engine says. Ranks are Q3 W1 E5 R2, with no items, no runes and no critical strikes.
//
// Where the sources leave a choice: Brand burns 2% of max health over 4 s per stack, Vel'Koz's passive
// goes off once during R, and Corki's E takes no resistance below 0.

const patch = '16.24.1'
const folder = resolve(__dirname, '../fixtures/damage-champions')
const files = new Map(readdirSync(folder).map((name) => {
  const file = JSON.parse(readFileSync(resolve(folder, name), 'utf8')) as ChampionNumbers & { id: number }
  return [file.id, file]
}))

interface Scene {
  level?: number
  health?: number
  currentHealth?: number
  /** Armor and magic resistance alike. */
  resist?: number
  bonus?: Partial<CombatStats>
  conditions?: Conditions
  marks?: InitialEffect[]
}

/** `Q R@2`: each step with its instant in the line. Without one, it shares the instant before. */
function steps(written: string) {
  let previous = 0
  return written.split(' ').map((token) => {
    const [key, at] = token.split('@')
    const time = at == null ? previous : Number(at)
    const delay = time - previous
    previous = time
    return { key: key as ActionKey, delay }
  })
}

function play(id: number, written: string, scene: Scene): DamageLine {
  const data: DamageData = {
    patch,
    champions: { [id]: files.get(id)! },
    resolveBuild: ({ side }) => side === 'attacker' && scene.bonus ? { bonus: scene.bonus } : {},
  }
  const scenario: DamageScenario = {
    patch, crit: 'never', duration: 6,
    attacker: {
      championId: id, level: scene.level ?? 11, ranks: { Q: 3, W: 1, E: 5, R: 2 }, items: [], runes: [], spells: [],
      conditions: scene.conditions,
    },
    targets: [{
      kind: 'dummy', health: scene.health ?? 1000, currentHealth: scene.currentHealth,
      armor: scene.resist ?? 0, magicResist: scene.resist ?? 0, marks: scene.marks,
    }],
    combo: steps(written),
  }
  const line = calculateDamage(scenario, data).targets[0]!.combo
  expect(line.reason, `${id} ${written}`).toBeNull()
  return line
}

type Measure = (line: DamageLine) => number
const total: Measure = line => line.total!
const sum = (events: DamageLine['events']) => events.reduce((all, event) => all + event.damage, 0)
/** What the buttons themselves hit for, without what a passive or a second mark adds. */
const blows: Measure = line => sum(line.events.filter(event => event.source === event.key))
const passive: Measure = line => sum(line.events.filter(event => event.source === 'P'))
/** The burst of a passive, apart from the small ticks of its burn. */
const burst: Measure = line => Math.max(...line.events.filter(event => event.source === 'P').map(event => event.damage))
/** Malzahar's R without its Null Zone: ten pools of one size, the last of which ends the line. */
const withoutZone: Measure = line => line.total! - 10 * line.events.at(-1)!.damage

type Case = [label: string, id: number, written: string, expected: number, scene?: Scene, measure?: Measure]

const both = { attackDamage: 60, abilityPower: 100 }
const more: Scene = { bonus: both, health: 3000 }
const ap: Scene = { bonus: { abilityPower: 100 }, health: 3000 }
const late: Scene = { level: 18, health: 3000 }
const armored: Scene = { resist: 100 }
const given = (scene: Scene, conditions: Conditions): Scene => ({ ...scene, conditions })
const frozen = (scene: Scene): Scene => ({ ...scene, marks: [{ key: 'freeze', stacks: 4, remaining: 5 }] })

const bladed = { blade: true }
const unstacked = { nasusStacks: 0 }
const human = { form: 'human', distance: 'min' }
const thrown = { form: 'human', distance: 'max' }
const primed = { staticReady: true }
const far = { maxRange: true }
const fullQ = { charged: true }
const crowded = { multipleTargets: true }
const returning = { returnAfter: 1.75 }
const combo = 'Q E R'

const cases: Case[] = [
  // Annie: nobody attacks the shield of E, and R is its impact alone.
  ['Annie', 1, combo, 445],
  ['Annie with AD and AP', 1, combo, 600, more],
  ['Annie against resistances', 1, combo, 240.541, armored],
  // Brand: R hits once. Three stacks explode 2 s later, and the explosion leaves one burning.
  ['Brand, the three blows', 63, combo, 460, {}, blows],
  ['Brand, the explosion', 63, combo, 95.294, {}, burst],
  ['Brand with the burn', 63, combo, 605.294],
  ['Brand with AD and AP, the three blows', 63, combo, 615, more, blows],
  ['Brand with AD and AP, the explosion', 63, combo, 345.882, more, burst],
  ['Brand with AD and AP and the burn', 63, combo, 1110.882, more],
  ['Brand at 18, the explosion', 63, combo, 120, { level: 18 }, burst],
  ['Brand at 18 with the burn', 63, combo, 630, { level: 18 }],
  // Darius: R reads the stack from the blade of Q, then adds a second for all four bleed ticks.
  ['Darius, direct hits', 122, combo, 539.45, { conditions: bladed }, blows],
  ['Darius with the full bleed', 122, combo, 585.45, { conditions: bladed }],
  ['Darius with AD and AP', 122, combo, 741.45, given(more, bladed)],
  ['Darius at 18', 122, combo, 648.8, { level: 18, conditions: bladed }],
  ['Darius against resistances', 122, combo, 478.406, given(armored, bladed)],
  // Nasus: 5 s in E and 30 half-second ticks in the aura of R.
  ['Nasus', 75, combo, 512.1 + 1800, given({ health: 3000 }, unstacked)],
  ['Nasus on the dummy, Q and E', 75, 'Q E', 512.1, { conditions: unstacked }],
  ['Nasus with AD and AP', 75, combo, 692.1 + 2250, given(more, unstacked)],
  ['Nasus at 18', 75, combo, 545 + 1800, given(late, unstacked)],
  ['Nasus, one second in R', 75, 'R', 2 * 60, given({ health: 3000 }, { rSeconds: 1 })],
  ['Nasus, capped R', 75, 'R', 30 * 120, { health: 8000 }],
  // Nidalee: only the javelin deals damage.
  ['Nidalee up close', 76, combo, 110, { conditions: human }],
  ['Nidalee at full range', 76, combo, 357.5, { conditions: thrown }],
  ['Nidalee with AD and AP up close', 76, combo, 160, given(more, human)],
  ['Nidalee with AD and AP at full range', 76, combo, 520, given(more, thrown)],
  // Teemo: the target steps on the mushroom, and E adds nothing as a step.
  ['Teemo', 17, combo, 495],
  ['Teemo with AD and AP', 17, combo, 615, more],
  // Veigar: Q and the cage of E each give one AP before R, which reads the health Q left.
  ['Veigar', 45, combo, 471.736],
  ['Veigar with AD and AP', 45, combo, 576.754, more],
  ['Veigar, R on 30% health', 45, 'R', 500, { currentHealth: 300 }],
  ['Veigar, R on 50% health', 45, 'R', 437.5, { currentHealth: 500 }],
  // Amumu: no curse on the target before R.
  ['Amumu', 32, combo, 605],
  ['Amumu with AD and AP', 32, combo, 820, more],
  // Blitzcrank: E is the empowered attack, which also draws one shock of the passive of R.
  ['Blitzcrank, the three blows', 53, combo, 795.425, { conditions: primed }, blows],
  ['Blitzcrank with the shock', 53, combo, 907.785, { conditions: primed }],
  ['Blitzcrank with AD and AP, the three blows', 53, combo, 1160.425, given(more, primed), blows],
  ['Blitzcrank with AD and AP and the shock', 53, combo, 1312.785, given(more, primed)],
  ['Blitzcrank at 18, the three blows', 53, combo, 853, given(late, primed), blows],
  ['Blitzcrank at 18 with the shock', 53, combo, 971.94, given(late, primed)],
  // Jinx: Q is one rocket attack, one chomper, R by the distance it flew.
  ['Jinx, R point blank', 222, combo, 534.015],
  ['Jinx, R from afar', 222, combo, 849.015, { conditions: far }],
  ['Jinx with AD and AP, R point blank', 222, combo, 757.015, more],
  ['Jinx with AD and AP, R from afar', 222, combo, 1136.815, given(more, far)],
  ['Jinx at 18, R point blank', 222, combo, 569.3, late],
  ['Jinx at 18, R from afar', 222, combo, 884.3, given(late, far)],
  // Varus: no Blight on the target.
  ['Varus', 110, combo, 580],
  ['Varus with a full Q', 110, combo, 685, { conditions: fullQ }],
  ['Varus with AD and AP', 110, combo, 782, more],
  ['Varus with AD and AP and a full Q', 110, combo, 920.6, given(more, fullQ)],
  // Nami: E on herself, spent once by R.
  ['Nami', 267, combo, 530],
  ['Nami with AD and AP', 267, combo, 660, more],
  // Corki: the target takes the whole E.
  ['Corki', 42, combo, 620],
  ['Corki with AD and AP', 42, combo, 993, more],
  ['Corki against resistances', 42, combo, 323.061, armored],
  ['Corki, R after the reduction of E', 42, 'Q E R@2', 333.617, armored],
  // Twisted Fate: one card of Q.
  ['Twisted Fate', 4, combo, 150],
  ['Twisted Fate with AD and AP', 4, combo, 265, more],
  // Vel'Koz: the whole beam on the target.
  ['Vel\'Koz, the blows', 161, combo, 1050, { health: 3000 }, blows],
  ['Vel\'Koz, the passive', 161, combo, 135, { health: 3000 }, passive],
  ['Vel\'Koz with AP, the blows', 161, combo, 1295, ap, blows],
  ['Vel\'Koz with AP, the passive', 161, combo, 200, ap, passive],
  ['Vel\'Koz at 18, the blows', 161, combo, 1050, late, blows],
  ['Vel\'Koz at 18, the passive', 161, combo, 205, late, passive],
  // Zoe: nothing wakes the target after E.
  ['Zoe up close', 142, combo, 364],
  ['Zoe at full range', 142, combo, 565, { conditions: far }],
  ['Zoe with AD and AP up close', 142, combo, 469, more],
  ['Zoe with AD and AP at full range', 142, combo, 760, given(more, far)],
  ['Zoe at 18 up close', 142, combo, 390, { level: 18 }],
  ['Zoe at 18 at full range', 142, combo, 630, { level: 18, conditions: far }],
  // Sejuani: E needs four Frost stacks, and without them it is not pressed.
  ['Sejuani', 113, combo, 695, frozen({})],
  ['Sejuani without Frost', 113, 'Q R', 340],
  ['Sejuani, long R', 113, combo, 845, frozen({ conditions: far })],
  ['Sejuani without Frost, long R', 113, 'Q R', 490, { conditions: far }],
  ['Sejuani with AD and AP', 113, combo, 1080, frozen(more)],
  ['Sejuani with AD and AP without Frost', 113, 'Q R', 455, more],
  ['Sejuani with AD and AP, long R', 113, combo, 1270, frozen(given(more, far))],
  ['Sejuani with AD and AP without Frost, long R', 113, 'Q R', 645, given(more, far)],
  // Ekko: both passes of Q and one Resonance. The attack of E comes once Q is back.
  ['Ekko without the attack of E', 245, combo, 655, { conditions: returning }],
  ['Ekko with the attack of E', 245, 'Q E R AA@2', 889.325, { conditions: returning }],
  ['Ekko with AD and AP without the attack', 245, combo, 1010, given(more, returning)],
  ['Ekko with AD and AP with the attack', 245, 'Q E R AA@2', 1344.325, given(more, returning)],
  ['Ekko at 18 without the attack', 245, combo, 690, given(late, returning)],
  ['Ekko at 18 with the attack', 245, 'Q E R AA@2', 949, given(late, returning)],
  // Malzahar: how long E lasts into R is not known, so only the parts are stated.
  ['Malzahar, Q and the beam of R', 90, 'Q R', 340, {}, withoutZone],
  ['Malzahar, R and its whole zone', 90, 'R', 350],
  ['Malzahar, E alone', 90, 'E', 220],
  ['Malzahar with AD and AP, Q and the beam of R', 90, 'Q R', 475, more, withoutZone],
  ['Malzahar with AD and AP, R and its whole zone', 90, 'R', 805, more],
  ['Malzahar with AD and AP, E alone', 90, 'E', 300, more],
  // Mordekaiser: R deals no damage.
  ['Mordekaiser, Q on one', 82, combo, 369.6],
  ['Mordekaiser, Q on more', 82, combo, 304, { conditions: crowded }],
  ['Mordekaiser with AD and AP, Q on one', 82, combo, 613.4, more],
  ['Mordekaiser with AD and AP, Q on more', 82, combo, 491, given(more, crowded)],
  ['Mordekaiser at 18, Q on one', 82, combo, 438.2, { level: 18 }],
  ['Mordekaiser at 18, Q on more', 82, combo, 353, { level: 18, conditions: crowded }],
  ['Mordekaiser against resistances', 82, combo, 199.784, armored],
]

describe('opening combos against the game files', () => {
  it('keeps the target in the aura of Nasus for 15 seconds by default', () => {
    const aura = play(75, 'R', { health: 3000 })
    expect(aura.events).toHaveLength(30)
    for (const event of aura.events) expect(event.damage).toBeCloseTo(60)
  })

  it.each(cases)('%s', (label, id, written, expected, scene = {}, measure = total) => {
    const actual = measure(play(id, written, scene))
    expect(Math.abs(actual - expected), `${label}: ${actual} instead of ${expected}`).toBeLessThanOrEqual(0.01)
  })
})
