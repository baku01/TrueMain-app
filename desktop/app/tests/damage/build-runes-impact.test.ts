import { describe, expect, it } from 'vitest'
import { runeAfterImpact, runeOnCast, runeOnImpact, runeStatsAt } from '~/utils/damage/build/rune-impact'
import type {
  BuildContext, ChampionNumbers, CombatStats, DamageHit, EffectContext, ImpactOutcome, Moment,
} from '~/utils/damage/types'

// Level 18, so every level scaling sits on the end value of perks.cdtb.bin.json 16.24.
const stats = (change: Partial<CombatStats> = {}): CombatStats => ({
  health: 2000, armor: 100, magicResist: 100, attackDamage: 100, abilityPower: 0, attackSpeed: 1,
  abilityHaste: 0, critChance: 0, critDamage: 2, armorPen: 0, armorPenPercent: 0,
  magicPen: 0, magicPenPercent: 0, bonusArmorPenPercent: 0, bonusMagicPenPercent: 0, ...change,
})
const owner = (rune: number, side: BuildContext['side'] = 'attacker', level = 18): BuildContext => ({
  side, patch: '16.24.1', championId: 24, level, base: stats(),
  build: { items: [], runes: [{ id: rune }], spells: [] },
})
const hit = (counters: Record<string, number>, change: Partial<ImpactOutcome> = {}): ImpactOutcome => ({
  origin: 'cast', time: 0, castTime: 0, step: 0, key: 'Q', source: 'Q', type: 'physical', raw: 100,
  attack: false, onHit: false, random: false, attacker: stats({ attackDamage: 150 }), target: stats(),
  targetBase: stats(), healthBefore: 2000, shieldBefore: 0, slowed: false, immobilized: false, impaired: false,
  controls: [], controlsKnown: true,
  counters, conditions: { melee: true }, damage: 100, dealt: 100,
  absorbed: 0, healthLost: 100, healthAfter: 1900, shieldAfter: 0, ...change,
})
const moment = (counters: Record<string, number>, change: Partial<Moment> = {}): Moment => ({
  phase: 'action', key: 'AA', time: 0, step: 0, attacker: stats({ attackDamage: 150 }),
  counters, conditions: { melee: true }, ...change,
})
const cast = (counters: Record<string, number>, attacker: CombatStats, time = 0, step = 0): EffectContext => ({
  key: 'AA', time, step, attacker, target: stats(), currentHealth: 2000, counters, conditions: { melee: true },
})

describe('Conqueror on the impact hooks', () => {
  it('gains two stacks from an ability and none from an effect\'s own damage', () => {
    const counters: Record<string, number> = {}
    // Electrocute and Luden's Echo are proc damage: no stack.
    for (const source of ['8112', '6655']) runeAfterImpact(owner(8010), hit(counters, { source }))
    expect(runeStatsAt(owner(8010), moment(counters))).toBeUndefined()
    runeAfterImpact(owner(8010), hit(counters))
    // 2 stacks x 4 adaptive force x 0.6 = 4.8 attack damage.
    expect(runeStatsAt(owner(8010), moment(counters, { time: 1 }))?.bonus?.attackDamage).toBeCloseTo(4.8)
    expect(runeStatsAt(owner(8010), moment(counters, { time: 5 }))).toBeUndefined()
  })

  it('gives a ranged basic attack one stack', () => {
    const counters: Record<string, number> = {}
    runeAfterImpact(owner(8010), hit(counters, { key: 'AA', source: 'AA', attack: true, conditions: { melee: false } }))
    expect(runeStatsAt(owner(8010), moment(counters))?.bonus?.attackDamage).toBeCloseTo(2.4)
  })
})

describe('attack speed keystones', () => {
  // Jax in jax.bin.json 16.24: attack speed and ratio 0.638, 3.4% per level.
  const jax: ChampionNumbers = {
    stats: {},
    bin: { 'Characters/Jax/CharacterRecords/Root': {
      attackSpeedModifiable: { baseValue: 0.638 }, attackSpeedRatioModifiable: { baseValue: 0.638 },
    } },
  }

  it('grows Lethal Tempo\'s bolt with level growth and its own stacks', () => {
    // Bonus attack speed: 17 x 3.4% = 0.578, plus 6 x 6% = 0.938. Bolt: 30 x 1.938 = 58.14.
    const added: DamageHit[] = []
    const attacker = stats({ attackDamage: 150, attackSpeed: 0.638 * 1.938 })
    runeOnCast(owner(8008), cast({ tempo: 6, tempoUntil: 6 }, attacker), added, jax)
    expect(added[0]?.amount).toBeCloseTo(58.14)
  })

  it('gives Hail of Blades three attacks and starts its 10 s when they end', () => {
    const counters: Record<string, number> = {}
    const added: DamageHit[] = []
    for (const [step, time] of [0, 1, 2].entries()) {
      expect(runeStatsAt(owner(9923), moment(counters, { time, step }))).toEqual({ attackSpeedRatio: 0.9, uncapped: true })
      runeOnCast(owner(9923), cast(counters, stats(), time, step), added)
    }
    expect(added.map(h => h.amount)).toEqual([20, 20, 20])
    expect(runeStatsAt(owner(9923), moment(counters, { time: 11.9, step: 3 }))).toBeUndefined()
    expect(runeStatsAt(owner(9923), moment(counters, { time: 12, step: 4 }))?.attackSpeedRatio).toBe(0.9)
  })
})

describe('runes that react to an impact', () => {
  it('sends First Strike\'s 7% as true damage for 3 s', () => {
    const counters: Record<string, number> = {}
    const first = runeAfterImpact(owner(8369), hit(counters))?.hits?.[0]
    expect([first?.type, first?.delay]).toEqual(['true', 0.4])
    expect(first?.amount).toBeCloseTo(7)
    expect(runeAfterImpact(owner(8369), hit(counters, { time: 3, step: 1 }))).toBeUndefined()
  })

  it('answers a factor of one for damage born from another hit', () => {
    expect(runeOnImpact(owner(8010), hit({}, { origin: 'impact' }))).toEqual({ multiplier: 1 })
  })

  it('blocks three later hits with Bone Plating, not the one that triggers it', () => {
    const counters: Record<string, number> = {}
    const plated = owner(8473, 'target')
    const blocked = [0, 1, 2, 3, 4].map((step) => {
      const impact = hit(counters, { step, time: step * 0.2 })
      const flat = runeOnImpact(plated, impact)?.flat ?? 0
      runeAfterImpact(plated, impact)
      return flat
    })
    expect(blocked).toEqual([0, 60, 60, 60, 0])
  })

  it('adds Unflinching\'s resistances under any control and for 2 s after', () => {
    const resolute = owner(8242, 'target')
    const resist = { armor: 10, magicResist: 10 }
    expect(runeOnImpact(resolute, hit({}, { controls: ['silence'] }))).toEqual(resist)
    // A stun that ended at 1 s: still up at 2.9 s, gone at 3 s.
    expect(runeOnImpact(resolute, hit({ 'cc:stun': 1 }, { time: 2.9 }))).toEqual(resist)
    expect(runeOnImpact(resolute, hit({ 'cc:stun': 1 }, { time: 3 }))).toBeUndefined()
    expect(runeOnImpact(resolute, hit({}, { controlsKnown: false, impaired: undefined }))?.reason).toBeTruthy()
  })

  it('takes Cheap Shot from the controls on the target', () => {
    // 10 to 45 by level: 30.6 at level 11, as on the hit after Garen's Q silence.
    const shot = (change: Partial<ImpactOutcome>) => runeAfterImpact(owner(8126, 'attacker', 11), hit({}, change))
    for (const kind of ['silence', 'disarm', 'polymorph', 'slow', 'stun'] as const)
      expect(shot({ controls: [kind] })?.hits?.[0]?.amount).toBeCloseTo(10 + 35 * 10 / 17)
    expect(shot({ controls: ['cripple'] })).toBeUndefined()
    for (const kind of ['blind', 'ground', 'nearsight', 'drowsy'] as const)
      expect(shot({ controls: [kind] })?.reason).toBeTruthy()
    // The silencing hit itself sees no control yet.
    expect(shot({})).toBeUndefined()
    expect(shot({ controlsKnown: false, impaired: undefined })?.reason).toBeTruthy()
    // An inactive rune does not turn an unknown state into a free target. A step declared free does.
    const inactive = owner(8126)
    inactive.build.runes[0]!.active = false
    const unknown = { controlsKnown: false, impaired: undefined }
    expect(runeAfterImpact(inactive, hit({}, unknown))?.reason).toBeTruthy()
    expect(runeAfterImpact(inactive, hit({}, { ...unknown, conditions: { melee: true, impaired: false } }))).toBeUndefined()
  })

  it('reads Coup de Grace, Cut Down and Last Stand as each hit lands', () => {
    const amplify = (rune: number, change: Partial<ImpactOutcome>) => runeOnImpact(owner(rune), hit({}, change))?.amplify
    expect(amplify(8014, { healthBefore: 700 })).toBeCloseTo(0.08) // 35%
    expect(amplify(8014, { healthBefore: 800 })).toBeUndefined() // 40%
    expect(amplify(8017, { healthBefore: 1300 })).toBeCloseTo(0.08) // 65%
    expect(amplify(8017, { healthBefore: 1200 })).toBeUndefined() // 60%
    expect(amplify(8299, { conditions: { melee: true, attackerHealthFraction: 0.5 } })).toBeCloseTo(0.07)
  })

  it('gives Press the Attack\'s 8% to hits after the triggering one', () => {
    const counters = { pressUntil: 5, pressStep: 1, pressAt: 0 }
    expect(runeOnImpact(owner(8005), hit(counters))?.amplify).toBeUndefined()
    expect(runeOnImpact(owner(8005), hit(counters, { step: 1, time: 1 }))?.amplify).toBe(0.08)
    expect(runeOnImpact(owner(8005), hit(counters, { step: 2, time: 5 }))?.amplify).toBeUndefined()
  })

  it('refuses First Strike\'s true damage beside an amplifier', () => {
    // No source says whether it is amplified.
    const both = owner(8369)
    both.build.runes.push({ id: 8017 })
    const strike = hit({}, { origin: 'impact', source: '8369', type: 'true' })
    expect(runeOnImpact(both, strike)?.reason).toBeTruthy()
    expect(runeOnImpact(owner(8369), strike)).toEqual({ multiplier: 1 })
  })
})
