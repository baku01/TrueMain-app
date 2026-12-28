import { describe, expect, it } from 'vitest'
import { shieldsSelf, unmarkedDash } from '~/utils/damage/build/rune-coverage'
import { runeEffects } from '~/utils/damage/build/rune-effects'
import { runeOnCast, runeStatsAt } from '~/utils/damage/build/rune-impact'
import type { BuildContext, ChampionNumbers, DamageHit, EffectContext, Moment } from '~/utils/damage/types'
import { champion } from './motor-fixtures'

// Corrections of the fighters' review that live in the rune rules.
// Yasuo's attack speed record, 16.24.
const numbers = champion({ attackspeed: 0.697, attackspeedratio: 0.67 }) as unknown as ChampionNumbers

function owner(championId: number, id: number, stacks?: number) {
  return {
    side: 'attacker', patch: '16.24.1', championId, level: 11, base: { attackDamage: 100 },
    // No bonus attack damage or ability power: the adaptive bolt takes the declared choice.
    build: { items: [], spells: [], runes: [{ id, stacks }], conditions: { adaptive: 'physical' } },
  } as unknown as BuildContext
}

/** Level 11 Yasuo with no bonus attack damage, at the attack speed his levels and six stacks give. */
function cast(key: string, counters: Record<string, number> = {}, attackDamage = 100) {
  return {
    key, counters, time: 0, step: 0, conditions: { melee: true, adaptive: 'physical' }, currentHealth: 3000,
    attacker: { attackDamage, abilityPower: 0, attackSpeed: 0.697 + 0.67 * (0.035 * 8.775 + 0.36) },
    target: { health: 3000 },
  } as unknown as EffectContext
}

describe('a Q that is also an attack', () => {
  it('fires the bolt of Lethal Tempo and gains its stack', () => {
    for (const id of [157, 777, 81, 21]) {
      const added: DamageHit[] = []
      runeOnCast(owner(id, 8008, 6), cast('Q'), added, numbers)
      expect(added, String(id)).toHaveLength(1)
      expect(added[0]!.amount).toBeCloseTo(35.59, 1)
    }
    const counters: Record<string, number> = {}
    runeOnCast(owner(157, 8008), cast('Q', counters), [], numbers)
    expect(counters.tempo).toBe(1)
    const none: DamageHit[] = []
    runeOnCast(owner(99, 8008, 6), cast('Q'), none, numbers)
    expect(none).toEqual([])
  })

  it('starts Hail of Blades', () => {
    const counters: Record<string, number> = {}
    const moment = { ...cast('Q', counters), phase: 'action' } as unknown as Moment
    runeStatsAt(owner(157, 9923), moment)
    const added: DamageHit[] = []
    runeOnCast(owner(157, 9923), cast('Q', counters), added, numbers)
    expect(added.map(hit => hit.source)).toEqual(['9923'])
  })

  it('lets Yone\'s Q spend Hail of Blades without starting it, and refuses Ezreal and Miss Fortune', () => {
    const press = (id: number, key: string, counters: Record<string, number>) =>
      runeStatsAt(owner(id, 9923), { ...cast(key, counters), phase: 'action' } as unknown as Moment)
    const idle: Record<string, number> = {}
    press(777, 'Q', idle)
    expect(idle.hailLeft).toBeUndefined()
    const running: Record<string, number> = {}
    press(777, 'AA', running)
    const left = running.hailLeft!
    press(777, 'Q', running)
    expect(running.hailLeft).toBe(left - 1)
    for (const id of [81, 21]) expect(press(id, 'Q', {}), String(id)).toMatchObject({ reason: expect.any(String) })
  })
})

describe('Electrocute on each hit of Renekton\'s W', () => {
  const strike: DamageHit = { type: 'physical', amount: 50, attack: true, onHit: true }
  function proc(championId: number, ...steps: [string, DamageHit[]][]) {
    const counters: Record<string, number> = {}
    const added: DamageHit[] = []
    for (const [key, hits] of steps) runeEffects(owner(championId, 8112), cast(key, counters, 150), hits, added, numbers)
    return added
  }

  it('fires on two strikes and an attack, and on the empowered three alone', () => {
    // Level 11: 70 + 10 * 10 + 10% of 50 bonus AD.
    expect(proc(58, ['W', [strike, strike]], ['AA', [strike]])).toMatchObject([{ source: '8112', amount: 175 }])
    expect(proc(58, ['W', [strike, strike, strike]])).toHaveLength(1)
    expect(proc(24, ['W', [strike, strike]], ['AA', [strike]])).toEqual([])
  })
})

describe('movement and shields of the fighters', () => {
  const who = (championId: number) => ({ championId }) as BuildContext
  const press = (key: string) => ({ key, conditions: {} }) as EffectContext

  it('asks Sudden Impact about every dash of the group', () => {
    for (const id of ['157E', '157R', '777Q', '777E', '777R', '24Q', '39Q', '64Q', '64W', '254Q', '254R', '58E', '875R'])
      expect(() => unmarkedDash(who(Number(id.slice(0, -1))), press(id.slice(-1))), id).toThrow()
  })

  it('knows their self shields', () => {
    for (const id of ['64W', '777W', '875W', '254Q', '254E', '254R'])
      expect(shieldsSelf(who(Number(id.slice(0, -1))), press(id.slice(-1))), id).toBe(true)
  })
})

describe('movement and shields of the tanks', () => {
  const who = (championId: number) => ({ championId }) as BuildContext
  const press = (key: string) => ({ key, conditions: {} }) as EffectContext

  it('asks Sudden Impact about their dashes and lunges', () => {
    for (const id of ['106Q', '106R', '516E', '516R', '14R', '516W'])
      expect(() => unmarkedDash(who(Number(id.slice(0, -1))), press(id.slice(-1))), id).toThrow()
  })

  it('knows their self shields', () => {
    for (const id of ['14W', '82W', '106E'])
      expect(shieldsSelf(who(Number(id.slice(0, -1))), press(id.slice(-1))), id).toBe(true)
  })
})
