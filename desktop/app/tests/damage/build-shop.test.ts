import { describe, expect, it } from 'vitest'
import type { BuildContext, CombatStats, DamageBuild } from '~/utils/damage/types'
import { buildCost, createDamageShop, createResolveBuild, readItemStats, validRuneSelection } from '~/utils/damage/build'
import { item, RUNE_TREE } from '../kit-fixtures'

const base: CombatStats = {
  health: 1000, armor: 30, magicResist: 40, attackDamage: 60, abilityPower: 0,
  attackSpeed: 0.8, abilityHaste: 0, critChance: 0, critDamage: 2,
  armorPen: 0, armorPenPercent: 0, magicPen: 0, magicPenPercent: 0,
  bonusArmorPenPercent: 0, bonusMagicPenPercent: 0,
}
const patch = '16.24.1'
const ids = (...list: number[]) => list.map(id => ({ id }))
const stats = (lines: string) => '<mainText><stats>' + lines + '</stats></mainText>'
const items = {
  1036: item(1036, { totalGold: 350, description: stats('10 Attack Damage') }),
  1038: item(1038, { from: [1036], description: stats('40 Attack Damage') }),
  3006: item(3006, { tags: ['Boots'], from: [1001], description: stats('30% Attack Speed<br>45 Move Speed') }),
  1001: item(1001, { tags: ['Boots'], totalGold: 300, description: stats('25 Move Speed') }),
  3009: item(3009, { tags: ['Boots'], from: [1001], description: stats('55 Move Speed') }),
  3071: item(3071), 3036: item(3036), 3302: item(3302), 3135: item(3135),
  3100: item(3100), 3057: item(3057),
  3147: item(3147), 6653: item(6653, { from: [3147] }),
  3031: item(3031, { from: [1038], description: stats('75 Attack Damage<br>25% Critical Strike Chance<br>30% Critical Strike Damage') }),
  4633: item(4633, { description: stats('70 Ability Power<br>350 Health<br>15 Ability Haste') }),
  3004: item(3004, { description: stats('35 Attack Damage<br>500 Mana<br>15 Ability Haste') }),
  1058: item(1058, { description: stats('65 Ability Power') }),
  3089: item(3089, { description: stats('130 Ability Power') }),
  1082: item(1082, { description: stats('15 Ability Power<br>50 Health') }),
  3119: item(3119, { description: stats('500 Mana<br>550 Health<br>15 Ability Haste') }),
  3003: item(3003, { description: stats('600 Mana<br>70 Ability Power<br>25 Ability Haste') }),
  6697: item(6697, { description: stats('55 Attack Damage<br>18 Lethality<br>10 Ability Haste') }),
  999: item(999, { maps: [12] }),
  998: item(998, { inStore: false }),
  997: item(997, { description: stats('5 Armor') + '<passive>Unknown</passive>' }),
  996: item(996, { description: stats('10% Magic Penetration<br>10 Magic Penetration') }),
  995: item(995, { description: stats('30% Magic Penetration<br>12 Lethality') }),
}
const shop = createDamageShop(items)
const tree = {
  ...RUNE_TREE,
  styles: [...RUNE_TREE.styles, { styleId: 8400, name: '', iconUrl: '', keystones: [8437], subRows: [[], [8429], [8451]] }],
}
const roster = { 1: { stats: { attackspeedratio: 0.625 } } }
const resolve = createResolveBuild(patch, items, tree, roster, 'en')
function equip(part: Partial<DamageBuild>, side: BuildContext['side'] = 'attacker') {
  return resolve({ patch, level: 10, base, side, championId: 1, build: { items: [], spells: [], runes: [], ...part } })
}

describe('Rift purchases and patch data', () => {
  it('reads only stat rows and separates percent from flat penetration', () => {
    const lines = '<attention>55</attention> Attack Damage<br>10 Ability Haste<br/>25% Critical Strike Chance<br>30% Critical Strike Damage'
    expect(readItemStats(stats(lines) + '<passive>90 Armor</passive>')).toEqual({
      attackDamage: 55, abilityHaste: 10, critChance: 0.25, critDamage: 0.3,
    })
    // 1 - (1 - .10) * (1 - .30) = .37
    const effect = equip({ items: ids(996, 995) })
    expect(effect.bonus?.magicPenPercent).toBeCloseTo(0.37)
    expect(effect.bonus).toMatchObject({ magicPen: 10, armorPen: 12 })
  })

  it('rejects unknown units, localized labels, duplicate rows and unreviewed passives', () => {
    expect(readItemStats(stats('50% Armor'))).toBeNull()
    expect(readItemStats(stats('15 Poder de Habilidade'))).toBeNull()
    expect(readItemStats(stats('20 Health<br>30 Health'))).toBeNull()
    expect(equip({ items: ids(997) }).reason).toContain('997')
    expect(equip({ items: ids(997) }, 'target').reason).toContain('997')
    expect(resolve({ patch: '16.25.1', base, level: 1, championId: 1, side: 'attacker',
      build: { items: [], runes: [], spells: [] } }).reason).toBe('patch')
  })

  it('accepts a later patch of the reviewed season, never an older one or a new season', () => {
    const at = (version: string) => createResolveBuild(version, items, tree, roster, 'en')({
      patch: version, base, level: 1, championId: 1, side: 'attacker', build: { items: [], runes: [], spells: [] },
    }).reason
    expect(at('16.25.1')).toBeUndefined()
    expect(at('16.23.1')).toBe('patch')
    expect(at('17.1.1')).toBe('patch')
  })

  it('counts components, unique items, six slots, boots and both Terminus groups', () => {
    expect(buildCost(shop, ids(1036, 1036, 1001))).toBe(1000) // 350 + 350 + 300
    expect(buildCost(shop, ids(...Array(6).fill(1036)))).toBe(2100)
    expect(buildCost(shop, ids(...Array(7).fill(1036)))).toBeNull()
    // B. F. Sword builds into other items and has no group limit in the patch.
    expect(buildCost(shop, ids(1038, 1038))).toBe(6000)
    // Infinity Edge is finished. Haunting Guise is a component limited to one.
    for (const pair of [[999], [998], [3031, 3031], [3147, 3147], [1001, 3006], [3006, 3009], [3071, 3036], [3302, 3135], [3302, 3071], [3057, 3100]])
      expect(buildCost(shop, ids(...pair))).toBeNull()
  })
})

describe('rune rows and conversion order', () => {
  it('finds a legal placement of repeated shards without accepting extra keystones or rows', () => {
    expect(validRuneSelection(ids(8112, 8126, 8210, 8237, 5008, 5008, 5001), tree)).toBe(true)
    for (const page of [[5008, 5008, 5008], [5007, 5005], [8210, 8233], [8112, 8005], [8112, 8210, 9104]])
      expect(validRuneSelection(ids(...page), tree)).toBe(false)
  })

  it('uses the attack speed ratio, not the current speed, and refuses an unresolved adaptive tie', () => {
    expect(equip({ items: ids(3006), runes: ids(5005) }).bonus?.attackSpeed).toBeCloseTo(0.625 * 0.4)
    expect(equip({ runes: ids(5008) }).reason).toBe('variant')
    expect(equip({ runes: ids(5008), conditions: { adaptive: 'physical' } }).bonus?.attackDamage).toBeCloseTo(5.4)
    expect(equip({ runes: ids(5007, 5001, 5011, 8210) }).bonus).toMatchObject({ health: 165, abilityHaste: 18 })
  })

  it('applies Glory and adaptive force before multiplying AP, independent of item order', () => {
    const inventory = [{ id: 1082, stacks: 4 }, { id: 3089 }]
    for (const order of [inventory, [...inventory].reverse()]) {
      const result = equip({ items: order, runes: ids(5008, 5008) })
      expect(result.bonus?.abilityPower).toBeCloseTo((130 + 15 + 4 * 4 + 2 * 9) * 1.3)
    }
    expect(equip({ items: ids(1082) }).reason).toBe('stacks')
    expect(equip({ items: [{ id: 1082, stacks: 11 }] }).reason).toBe('stacks')
  })

  it('excludes Riftmaker and Awe conversions only from the adaptive choice', () => {
    const runes = ids(5008)
    const rift = equip({ items: ids(4633, 3031), runes })
    // 75 > 70. The 350 * .02 = 7 converted AP cannot redirect the shard.
    expect(rift.bonus?.attackDamage).toBeCloseTo(75 + 9 * 0.6)
    expect(rift.bonus?.abilityPower).toBe(77)
    const staff = equip({ items: [{ id: 3003, stacks: 100 }, { id: 3031 }], runes })
    expect(staff.bonus?.attackDamage).toBeCloseTo(80.4)
    expect(staff.bonus?.abilityPower).toBe(70 + (600 + 100) * 0.01)
    const blade = equip({ items: [{ id: 3004, stacks: 100 }, { id: 1058 }], conditions: { baseMana: 1000 }, runes })
    // 35 < 65 even though 35 + .02 * 1600 = 67.
    expect(blade.bonus?.attackDamage).toBe(67)
    expect(blade.bonus?.abilityPower).toBe(65 + 9)
    // 75 + 40 + 40 = 155 AD loses to 130 * 1.3 = 169 AP.
    const cap = equip({ items: ids(3031, 1038, 1038, 3089), runes })
    expect(cap.bonus?.abilityPower).toBeCloseTo((130 + 9) * 1.3)
  })

  it('scales Hubris statues by the ranged multiplier of the patch file', () => {
    const hubris = { items: [{ id: 6697, stacks: 2, active: true }] }
    // 55 from stats, plus 15 + 2 * 3 from Eminence.
    expect(equip({ ...hubris, conditions: { melee: true } }).bonus?.attackDamage).toBeCloseTo(55 + 21)
    expect(equip({ ...hubris, conditions: { melee: false } }).bonus?.attackDamage).toBeCloseTo(55 + 21 * 0.667)
  })

  it('returns the same flat mana used by Awe without folding in base mana or conversions', () => {
    expect(equip({}).bonusMana).toBe(0)
    expect(equip({ items: ids(1036) }).bonusMana).toBe(0)
    const runes = [{ id: 8226, stacks: 9 }]
    expect(equip({ runes }).bonusMana).toBe(9 * 25)
    const staff = equip({ runes, items: [{ id: 3003, stacks: 100 }] })
    expect(staff.bonusMana).toBe(600 + 100 + 225)
    expect(staff.bonus?.abilityPower).toBeCloseTo(70 + 925 * 0.01)
    const blade = equip({ runes, items: [{ id: 3004, stacks: 100 }], conditions: { baseMana: 1000 } })
    expect(blade.bonusMana).toBe(825)
    expect(blade.bonus?.attackDamage).toBeCloseTo(35 + 1825 * 0.02)
  })

  it('converts earned mana before increasing total health and total resistances on the target', () => {
    const result = equip({
      items: [{ id: 3119, stacks: 100 }],
      runes: [{ id: 8451, stacks: 15 }, { id: 8429, active: true }],
    }, 'target')
    expect(result.bonusMana).toBe(600)
    expect(result.bonus?.health).toBeCloseTo((1000 + 550 + 600 * 0.15 + 15 * 3) * 1.035 - 1000)
    expect(result.bonus?.armor).toBeCloseTo(38 * 1.03 - 30)
    expect(result.bonus?.magicResist).toBeCloseTo(48 * 1.03 - 40)
  })
})
