import { afterEach, describe, expect, it } from 'vitest'
import type { BuildEffects, Impact, ImpactOutcome } from '~/utils/damage'
import type { Kit } from '~/utils/damage/champions/rule'
import { kits } from '~/utils/damage/champions'
import { attack, hit, utility } from '~/utils/damage/champions/rule'
import { after, before } from '~/utils/damage/clock'
import { calc, setup, spell } from './motor-fixtures'

// The hooks of a kit, on a stand-in for Lux (99) with 100 AD against 3000 HP.
const original = kits[99]!
afterEach(() => { kits[99] = original })
// The engine reads the root of her Q whatever the kit does. Seconds from the 16.24 lux.bin.json.
const binding = spell('LuxLightBinding', {}, { RootDuration: 2 })

function play(kit: Kit, own: BuildEffects = {}, enemy: BuildEffects = {}) {
  kits[99] = { AA: attack, Q: utility, W: utility, E: utility, R: utility, ...kit }
  const input = setup(99, [binding])
  input.data.resolveBuild = ({ side }) => side === 'attacker' ? own : enemy
  return input
}

/** 100 physical after 3 s, plus 40% of the raw physical and magic damage dealt until then. */
const mark: Kit = {
  R: (c) => {
    c.counters.markUntil = after(c.time, 3)
    return [{ ...hit('physical', 100), delay: 3, charge: 'mark' }]
  },
  afterImpact: ({ type, raw, time, source, counters }) =>
    type !== 'true' && source !== 'R' && before(time, counters.markUntil ?? 0)
      ? { amend: [{ charge: 'mark', add: 0.4 * raw }] } : undefined,
}

/** A quarter of what attacks take past the shield, paid when Q is pressed or after 5 s. */
const spirit: Kit = {
  Q: (c) => {
    if (before(c.time, c.counters.spiritUntil ?? 0)) {
      c.counters.spiritUntil = c.time
      c.amend({ charge: 'spirit', delay: 0 })
      return []
    }
    c.counters.spiritUntil = after(c.time, 5)
    return [{ ...hit('true', 0), delay: 5, charge: 'spirit' }]
  },
  afterImpact: ({ damage, absorbed, time, source, counters }) =>
    source === 'AA' && before(time, counters.spiritUntil ?? 0)
      ? { amend: [{ charge: 'spirit', add: 0.25 * (damage - absorbed) }] } : undefined,
}

describe('a kit that repeats damage', () => {
  it('stores raw damage of every source and none of the true damage', () => {
    const input = play(mark, {
      onCast: c => c.key === 'AA'
        ? { hits: [{ type: 'magic', amount: 50, source: '1' }, { type: 'true', amount: 10, source: '2' }] } : {},
    })
    input.scenario.targets[0]!.armor = 100
    input.scenario.combo = [{ key: 'R' }, { key: 'AA', delay: 1 }]
    const { combo } = input.run()
    // 100 + 0.4 x (100 + 50) = 160 raw, halved by armor like the attack.
    expect(combo.events.at(-1)).toMatchObject({ source: 'R', time: 3, raw: 160 })
    expect(combo.total).toBeCloseTo(50 + 50 + 10 + 80)
  })

  it('leaves out what lands with the mark or later', () => {
    const input = play(mark)
    input.scenario.combo = [{ key: 'R' }, { key: 'AA', delay: 3 }, { key: 'AA', delay: 1 }]
    expect(input.run().combo.total).toBe(300)
  })

  it('stores damage past resistances and shield, and pays when told', () => {
    const input = play(spirit)
    Object.assign(input.scenario.targets[0]!, { armor: 100, shield: 20 })
    input.scenario.combo = [{ key: 'Q' }, { key: 'AA', delay: 1 }, { key: 'AA', delay: 1 }, { key: 'Q', delay: 0.5 }]
    // 25% of 50 - 20 and of 50.
    expect(input.run().combo.events.at(-1)).toMatchObject({ source: 'Q', time: 2.5, type: 'true', damage: 20 })
    input.scenario.combo.pop()
    expect(input.run().combo.events.at(-1)).toMatchObject({ source: 'Q', time: 5, damage: 20 })
  })

  it('repeats an average, unless a shield could have taken part of it', () => {
    const input = play(spirit, { bonus: { critChance: 0.5 } })
    input.scenario.crit = 'average'
    input.scenario.combo = [{ key: 'Q' }, { key: 'AA' }]
    // 100 x (1 + 0.5) and a quarter of it.
    expect(input.run().combo).toMatchObject({ total: 187.5, healthLost: null })
    input.scenario.targets[0]!.shield = 1
    expect(input.run().combo.reason).toBe('randomHealth')
  })

  it('counts the share the target puts off once, and never its later ticks', () => {
    const seen: [Impact['origin'], number, number][] = []
    const store = { source: '6333', fraction: 0.3, ticks: 3, every: 1 }
    const { run } = play({
      afterImpact: ({ origin, damage, dealt }) => {
        seen.push([origin, damage, dealt])
        return undefined
      },
    }, {}, { onImpact: () => ({ store }) })
    expect(run('AA').combo.events).toHaveLength(4)
    expect(seen.length).toBeGreaterThan(0)
    for (const entry of seen) expect(entry).toEqual(['cast', 100, 70])
  })
})

describe('a kit that changes an impact', () => {
  it('adds to the damage dealt and multiplies the damage received', () => {
    const { run } = play(
      { onImpact: () => ({ amplify: 0.1, multiplier: 1.1 }) },
      { onImpact: () => ({ amplify: 0.2 }) }, { onImpact: () => ({ multiplier: 0.9 }) },
    )
    expect(run('AA').combo.total).toBeCloseTo(100 * 1.3 * 1.1 * 0.9)
  })

  it('reads the health its own hit left and tags what follows', () => {
    const tags: unknown[] = []
    const burst = ({ source, step, target, healthAfter }: ImpactOutcome) => source === 'AA' && step === 1
      ? { hits: [{ ...hit('magic', 0.15 * (target.health - healthAfter), 'P'), tag: 'ability' as const }] } : undefined
    const { run } = play({ afterImpact: burst }, {
      onImpact: ({ source, tag, origin }) => {
        if (source === 'P') tags.push([tag, origin])
        return { multiplier: 1 }
      },
    })
    // Two attacks of 100 leave 200 missing.
    expect(run('AA', 'AA').combo.total).toBeCloseTo(200 + 30)
    expect(tags).toContainEqual(['ability', 'impact'])
  })

  it('refuses what only a build may answer', () => {
    expect(play({ onImpact: () => ({ penetration: { armorPen: 5 } }) }).run('AA').combo.reason).toBe('effect')
  })
})

it('follows the stat curve when a level range asks for it', () => {
  const range = { __type: 'ByCharLevelInterpolationCalculationPart', mStartValue: 5, mEndValue: 64.5 }
  const at = (level: number, extra: Record<string, unknown>) => {
    kits[99] = { ...original, Q: c => [hit('magic', c.spell('Range', 'Total'))] }
    const { scenario, run } = setup(99, [binding, spell('Range', { Total: calc({ ...range, ...extra }) })])
    scenario.attacker.level = level
    scenario.attacker.ranks = { Q: 1, W: 0, E: 0, R: 0 }
    return run().line('Q')
  }
  // 59.5 / 17 = 3.5 a level gained: 10 linear ones at 11, 8.775 on the curve.
  expect(at(11, {}).total).toBeCloseTo(5 + 3.5 * 10)
  expect(at(11, { mScaleByStatProgressionMultiplier: true }).total).toBeCloseTo(5 + 3.5 * 8.775)
  expect(at(18, { mScaleByStatProgressionMultiplier: true }).total).toBeCloseTo(64.5)
  // Ornn's file states the default of another flag. Turned on, its curve is not known.
  expect(at(11, { mScalePastDefaultMaxLevel: false }).total).toBeCloseTo(40)
  expect(at(11, { mScalePastDefaultMaxLevel: true }).reason).toBe('formula')
})
