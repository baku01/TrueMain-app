import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { tr } from '#common/utils/i18n'
import CatalogItemRecipe from '~/components/catalog/CatalogItemRecipe.vue'
import type { StaticItemData } from '#shared/types/static-data'
import { buildCatalog, searchCatalog } from '~/utils/item-catalog'

function item(id: number, name: string, totalGold: number, extra: Partial<StaticItemData> = {}): StaticItemData {
  return { id, name, iconUrl: '', totalGold, maps: [11], ...extra }
}

const items: Record<number, StaticItemData> = Object.fromEntries([
  item(1001, 'Boots', 300, { tags: ['Boots'] }),
  item(1036, 'Long Sword', 350),
  item(1037, 'Pickaxe', 875),
  item(1038, 'B. F. Sword', 1300),
  item(3031, 'Infinity Edge', 3450, { from: [1038, 1037, 1036], plaintext: 'Massive critical damage' }),
  item(2003, 'Health Potion', 50, { tags: ['Consumable'] }),
  item(223031, 'Infinity Edge', 3450, { maps: [30] }),
  item(1500, 'Hidden Quest', 0, { inStore: false }),
  item(220000, 'Arena Prism', 1000, { maps: [30] }),
].map(entry => [entry.id, entry]))

describe('buildCatalog', () => {
  it('keeps the Rift shop only, one item a name', () => {
    expect(buildCatalog(items).map(entry => entry.item.id)).toEqual([1001, 1036, 1037, 1038, 2003, 3031])
  })

  it('lists every item of every mode on request', () => {
    expect(buildCatalog(items, true)).toHaveLength(Object.keys(items).length)
  })

  it('gives the recipe, what it builds into, and the cost of combining', () => {
    const edge = buildCatalog(items).find(entry => entry.item.id === 3031)!
    expect(edge.from).toEqual([1038, 1037, 1036])
    expect(edge.combineCost).toBe(3450 - (1300 + 875 + 350))
    const sword = buildCatalog(items).find(entry => entry.item.id === 1036)!
    expect(sword.into).toEqual([3031])
    expect(sword.combineCost).toBeNull()
  })

  it('has no combine cost when a component is unknown', () => {
    const broken = { 1: item(1, 'Orphan', 900, { from: [999] }) }
    expect(buildCatalog(broken)[0]!.combineCost).toBeNull()
  })

  it('omits the combination for a missing price but counts a free component', () => {
    const base = item(1, 'Free', 0)
    const final = item(2, 'Finished', 900, { from: [1] })
    const missing = { ...base, priceMissing: true }
    const unknown = { ...final, totalGold: 0, priceMissing: true }
    expect(buildCatalog({ 1: missing, 2: final })[1]!.combineCost).toBeNull()
    expect(buildCatalog({ 1: base, 2: unknown })[1]!.combineCost).toBeNull()
    expect(buildCatalog({ 1: base, 2: final })[1]!.combineCost).toBe(900)
  })

  it('labels absent and unpriced components and the missing total separately from zero', () => {
    const data = {
      1: item(1, 'Free', 0),
      2: { ...item(2, 'Missing', 0), priceMissing: true },
      3: { ...item(3, 'Final', 0, { from: [1, 2, 999] }), priceMissing: true },
    }
    const wrapper = mount(CatalogItemRecipe, {
      props: { items: data, entry: buildCatalog(data)[2]! },
      global: { stubs: { UIcon: true, SkeletonImage: true, GameTooltipItemIcon: true } },
    })
    const missing = tr('items.recipe.unpriced')
    expect(wrapper.findAll('li button span:last-child').map(node => node.text())).toEqual(['0', missing, missing])
    expect(wrapper.findAll('dd').map(node => node.text())).toEqual([missing])
    wrapper.unmount()
  })
})

describe('searchCatalog', () => {
  const entries = buildCatalog(items)

  it('ignores case and accents and also reads the one-liner', () => {
    expect(searchCatalog(entries, 'CRÍTICAL', null).flatMap(s => s.entries.map(e => e.item.id))).toEqual([3031])
  })

  it('narrows to one group, cheapest first', () => {
    const ids = searchCatalog(entries, '', 'component')[0]!.entries.map(e => e.item.id)
    expect(ids).toEqual([1036, 1037, 1038])
  })
})
