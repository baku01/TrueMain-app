import { computed, effectScope, ref, shallowRef, watch } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useDamageAssets } from '~/composables/useDamageAssets'
import { communityDragonPrefix } from '~/utils/static-data'

const patch = '16.24.1'
const item = { name: 'Tome', image: { full: '1052.png' }, gold: { total: 400, purchasable: true }, inStore: true, tags: [], maps: {} }
let missingRunes = false
let requests: string[] = []

beforeEach(() => {
  missingRunes = false
  requests = []
  const mocks = {
    computed, ref, shallowRef, watch,
    useChampionStatics: () => ({
      failed: ref(false), retryChampions: vi.fn(), aliasOf: () => 'Lux', nameOf: () => 'Lux',
    }),
    $fetch: vi.fn(async (url: string) => {
      requests.push(url)
      if (url.includes('item.json')) return { data: { 1052: item, 1053: { ...item, gold: undefined } } }
      if (url.includes('summoner.json')) {
        return { data: { SummonerDot: { key: '14', name: 'Ignite', image: { full: 'SummonerDot.png' }, description: '', cooldown: [180], summonerLevel: 1 } } }
      }
      // A patch folder Community Dragon does not have: only `latest` answers.
      if (missingRunes && !url.includes('/latest/')) throw Object.assign(new Error('missing'), { status: 404 })
      if (url.includes('perkstyles')) return { styles: [{ id: 8100, name: 'Domination', iconPath: '', slots: [] }] }
      return [{ id: 8112, name: 'Electrocute', iconPath: '/lol-game-data/assets/v1/perk-images/x.png' }]
    }),
  }
  for (const [key, value] of Object.entries(mocks)) vi.stubGlobal(key, value)
})
afterEach(() => vi.unstubAllGlobals())

async function load(run: (assets: ReturnType<typeof useDamageAssets>) => void | Promise<void>) {
  const scope = effectScope()
  try {
    const assets = scope.run(() => useDamageAssets(ref(patch)))!
    await vi.waitFor(() => expect(assets.pending.value).toBe(false), { timeout: 4000 })
    await run(assets)
  }
  finally {
    scope.stop()
  }
}

it('reads every list from the chosen patch', async () => {
  await load((assets) => {
    expect(assets.unavailable.value).toBe(false)
    expect(Object.keys(assets.items.value)).toEqual(['1052', '1053'])
    expect(assets.items.value[1053]).toHaveProperty('priceMissing', true)
    expect(assets.summoners.value[14]?.name).toBe('Ignite')
    expect(assets.runeTree.value?.perks[8112]?.iconUrl.startsWith(communityDragonPrefix(patch))).toBe(true)
    expect(requests.every(url => url.includes(patch) || url.includes('/16.24/'))).toBe(true)
  })
})

it('refuses the newest rune tree in place of a missing one', async () => {
  missingRunes = true
  await load((assets) => {
    expect(assets.runeTree.value).toBeNull()
    expect(assets.unavailable.value).toBe(true)
    // The other lists still arrive.
    expect(assets.items.value[1052]?.name).toBe('Tome')
  })
})
