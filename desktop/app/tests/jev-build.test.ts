import { describe, expect, it } from 'vitest'
import type { BuildOptions, ItemOption } from '~/utils/sources/model'
import type { JevOption } from '~/utils/jev-build'
import type { Answer, Needs } from '~/utils/jev-needs'
import { PLACE_SHARE, WORLD_ATLAS, closestCore, coreSlot, damageKind, firstSlots, itemEffect, laidBuild, laterSlot, measuredPool, placeShare, plainAbility, reliable, roomFor, situationalPool, standardCore, startingSets, statsPool } from '~/utils/jev-build'
import { answersDraft, fitOf } from '~/utils/jev-needs'
import { supportResists } from '~/utils/jev-rules'
import { withItemStats } from '~/utils/jev-item-stats'

const m = (games: number, itemIds: number[]): ItemOption => ({ games, winRate: 0.5, pickRate: 0.1, itemIds })
const names = { item: (id: number) => `#${id}`, perk: String, style: String, spell: String }
const optionsOf = (cores: ItemOption[], followUps: BuildOptions['followUps'] = () => []): BuildOptions =>
  ({ patch: null, games: 5000, pages: [], shares: null, spells: [], starters: [], boots: [], skills: [], cores, followUps })

describe('reliable', () => {
  it('leaves out what the sources barely saw, keeping two to compare', () => {
    const measure = (games: number) => ({ games, pickRate: 0, winRate: 0.5 })
    expect(reliable([measure(12), measure(400), measure(45)]).map(entry => entry.games)).toEqual([400, 45])
    expect(reliable([measure(16), measure(14), measure(12)]).map(entry => entry.games)).toEqual([16, 14])
    // A page in 40 of 130,000 games is no option (1 %, `PLACE_SHARE`).
    expect(reliable([measure(120000), measure(9960), measure(40)]).map(entry => entry.games)).toEqual([120000, 9960])
  })
})

describe('texts for Jev', () => {
  it('reads an item\'s stats and effects out of Data Dragon, without its markup', () => {
    const effect = itemEffect({
      description: '<mainText><stats><attention>350</attention> Health<br><attention>55</attention> Magic Resist</stats><br><br><passive>Steadfast</passive><br>Taking magic damage grants stacks.</mainText>',
      plaintext: 'Grants magic resist and health',
    })
    expect(effect).toBe('Stats: 350 Health, 55 Magic Resist. Steadfast, Taking magic damage grants stacks. Grants magic resist and health')
  })

  it('cuts a long ability to its limit', () => {
    expect(plainAbility('a'.repeat(50), 10)).toBe(`${'a'.repeat(9)}…`)
  })
})

describe('the starting sets and the boots', () => {
  const consumable = (id: number) => [2003, 2031, 2055].includes(id)
  const set = (itemIds: number[], games: number, winRate = 0.5) => ({ itemIds, games, winRate, pickRate: 0 })

  it('reads a support\'s set of consumables alone as its World Atlas, which Blitz records as nothing (Seraphine, Heal & Shield)', () => {
    const blitz = [set([2003], 28800, 0.58), set([2003, 3070], 206), set([1004, 2003], 194)]
    expect(startingSets(blitz, consumable).map(entry => entry.itemIds)).toEqual([[2003, 3070], [1004, 2003]])
    const support = startingSets(blitz, consumable, WORLD_ATLAS)
    expect(support.map(entry => [entry.itemIds, entry.games])).toEqual([[[WORLD_ATLAS, 2003], 28800]])
    expect(roomFor(support[0]!.itemIds)).toBe(5)
    // lolalytics records it: the two readings are one start.
    expect(startingSets([set([3865, 2003], 6066), set([2003], 9000)], consumable, WORLD_ATLAS).map(entry => [entry.itemIds, entry.games])).toEqual([[[3865, 2003], 15066]])
  })

  it('reads sets that differ only by potions as one start, the most played shown', () => {
    const sets = startingSets([set([1055, 2003], 14835, 0.525), set([1055], 2442, 0.57), set([1054, 2003], 9414)], consumable)
    expect(sets.map(entry => [entry.itemIds, entry.games])).toEqual([[[1055, 2003], 17277], [[1054, 2003], 9414]])
    expect(sets[0]!.winRate).toBeCloseTo((0.525 * 14835 + 0.57 * 2442) / 17277)
  })

  it('takes no set of potions alone for a start while another holds an item (Blitz leaves out a support\'s World Atlas)', () => {
    expect(startingSets([set([2003, 2003], 9000), set([3865, 2003, 2003], 6066)], consumable).map(entry => entry.itemIds)).toEqual([[3865, 2003, 2003]])
  })

  it('takes no start without the support item where the most played holds it (Blitz\'s Ruby Crystal on a support Tahm Kench)', () => {
    expect(startingSets([set([3865, 2003, 2003], 6066, 0.5), set([1028, 2003], 47, 0.6)], consumable).map(entry => entry.itemIds)).toEqual([[3865, 2003, 2003]])
    expect(startingSets([set([1055, 2003], 900), set([1028, 2003], 47)], consumable)).toHaveLength(2)
  })

  it('offers a support\'s quest rewards as a slot of their own, never one of the buying order (Lulu: Dream Maker)', () => {
    const lulu = { ...optionsOf([m(800, [3504, 3158])]), questRewards: [m(828, [3870]), m(79, [3869]), m(12, [3877])] }
    const quest = firstSlots(lulu, names, consumable).find(slot => slot.name === 'quest')!
    expect(quest.kind).toBe('quest')
    expect(quest.options.map(option => option.itemIds[0])).toEqual([3870, 3869])
    expect(firstSlots(optionsOf([m(800, [3504])]), names, consumable).map(slot => slot.name)).not.toContain('quest')
  })

  it('offers no boots to a champion that plays without, nor their timing', () => {
    const yuumi = { ...optionsOf([m(800, [3504])]), boots: [m(198, [3158])], games: 8774 }
    expect(firstSlots(yuumi, names, consumable).map(slot => slot.name)).not.toContain('boots')
    expect(firstSlots(yuumi, names, consumable).map(slot => slot.name)).not.toContain('bootsAfter')
  })

  it('leaves the support item a slot of the six, while jungle pets hatch and keep all six', () => {
    expect(roomFor([3865, 2003])).toBe(5)
    expect(roomFor([1101, 2003])).toBe(6)
    expect(roomFor([1055, 2003])).toBe(6)
  })
})

describe('the core item by item', () => {
  const options = optionsOf([m(600, [6692, 3142, 6694]), m(300, [6692, 6676, 3142]), m(200, [3142, 6692, 3814])])

  it('makes each place of the core a slot of the items measured there, games added up, and nothing else: the draft\'s answers come after it', () => {
    const first = coreSlot(options, 0, [], names)!
    expect([first.name, first.lane, first.place]).toEqual(['item1', true, 1])
    expect(first.options.map(option => [option.itemIds[0], option.games])).toEqual([[6692, 900], [3142, 200]])
    const second = coreSlot(options, 1, [], names)!
    expect([second.name, second.lane, second.place]).toEqual(['item2', false, 2])
    expect(second.options.map(option => [option.itemIds[0], !!option.situational])).toEqual([[3142, false], [6676, false], [6692, false]])
  })

  it('reads each place after the items chosen before it: in their order, else in any order, else every core where those are a rumour (Hexgate, LoLDraftAI)', () => {
    // After 6692: what 6692's players build second, its shares among them.
    expect(coreSlot(options, 1, [6692], names)!.options.map(option => [option.itemIds[0], option.games, option.pickRate])).toEqual([[3142, 600, 600 / 900], [6676, 300, 300 / 900]])
    expect(coreSlot(options, 1, [3142], names)!.options.map(option => option.itemIds[0])).toEqual([6692])
    expect(coreSlot(options, 2, [6692, 3142], names)!.options.map(option => option.itemIds[0])).toEqual([6694])
    // No core starts with 6676 then 6692: the one holding both first, in another order.
    expect(coreSlot(options, 2, [6676, 6692], names)!.options.map(option => option.itemIds[0])).toEqual([3142])
    // Under 30 games behind the items chosen: every core speaks.
    const thin = optionsOf([m(600, [6692, 3142, 6694]), m(20, [3071, 6676, 3142])])
    expect(coreSlot(thin, 1, [3071], names)!.options.map(option => option.itemIds[0])).toEqual([3142, 6676])
  })

  it('opens no place of the core a source did not measure: cores carrying the boots run two items, whatever answers the draft', () => {
    const withBoots = optionsOf([m(600, [6692, 3047, 6610]), m(300, [3047, 6692, 3161])])
    expect([0, 1, 2].map(index => coreSlot(withBoots, index, [], names)?.name ?? null)).toEqual(['item1', 'item2', null])
  })

  it('adds to a core place the champion\'s best answer to a resistance a rule makes due there, and only that (Zed\'s third item into five magic damage dealers)', () => {
    const zed = optionsOf([m(900, [6699, 2520, 3036]), m(300, [6699, 2520, 6696])])
    const due = (pool: ItemOption[], answers: Record<number, Answer[]> = {}) => ({
      pool,
      // Banshee's Veil is an ability power item: not on Zed.
      suits: (id: number) => id !== 3102,
      answersDraft: () => true,
      answers: (id: number) => answers[id] ?? ([3156, 3139, 3102].includes(id) ? [{ need: 'magic' as const, value: 1 }] : []),
      needs: ['magic' as const],
    })
    const pool = [m(3371, [3156]), m(187, [3139]), m(900, [3102])]
    // One answer: the most played of the equals that suit the build.
    const slot = coreSlot(zed, 2, [6699, 2520], names, due(pool))!
    expect(slot.options.map(option => [option.itemIds[0], !!option.situational])).toEqual([[3036, false], [6696, false], [3156, true]])
    // Nothing when a measured option already holds it, or nothing is due.
    expect(coreSlot(zed, 2, [6699, 2520], names, due(pool, { 3036: [{ need: 'magic', value: 1 }] }))!.options.map(option => option.itemIds[0])).toEqual([3036, 6696])
    expect(coreSlot(zed, 2, [6699, 2520], names)!.options.map(option => option.itemIds[0])).toEqual([3036, 6696])
  })

  it('answers an enchanter\'s due armor with a support\'s item: Locket of the Iron Solari, not the more played Zhonya\'s Hourglass (Seraphine)', () => {
    const seraphine = optionsOf([m(7664, [6620, 3158, 2526]), m(3814, [3158, 6620, 2526]), m(2670, [6620, 3158, 3116])])
    const RIOT: Record<number, string[]> = { 3157: ['Armor', 'SpellDamage', 'Active'], 3190: ['Health', 'SpellBlock', 'Armor', 'Aura', 'Active'], 3109: ['Health', 'Armor', 'Aura', 'Active'], 2524: ['Health', 'SpellBlock', 'Armor', 'AttackSpeed'] }
    const team: Needs = { physical: 0.484, magic: 0.467, cc: 0.51, heal: 0.5, burst: 0.43, autos: 0.04, tanks: 0 }
    const reads = new Map([[3157, { antiHeal: 0, tenacity: 0, antiBurst: 0.9, vsAutos: 0, vsTanks: 0, kit: 0.6 }]])
    const due = (tags: (id: number) => string[]) => ({ pool: [m(868, [3157]), m(765, [3190]), m(573, [3109]), m(170, [2524])], answersDraft: (id: number) => answersDraft(id, team, reads, tags, ['physical']), answers: (id: number) => fitOf([id], team, reads, tags, { due: ['physical'] }).answers, needs: ['physical' as const] })
    const riot = (id: number) => RIOT[id] ?? []
    expect(coreSlot(seraphine, 1, [6620], names, due(riot))!.options.map(option => option.itemIds[0])).toEqual([2526, 3116, 3157])
    expect(coreSlot(seraphine, 1, [6620], names, due(supportResists(riot)))!.options.map(option => [option.itemIds[0], !!option.situational])).toEqual([[2526, false], [3116, false], [3190, true]])
  })

  it('follows the measured core closest to the one chosen, and knows the most played', () => {
    expect(closestCore(options.cores, [6692, 6676, 3071])?.games).toBe(300)
    expect(standardCore(options.cores)).toEqual([6692, 3142, 6694])
  })
})

describe('situational answers', () => {
  // What each item answers, need by need, as `fitOf` gives it.
  const answering = (table: Record<number, Partial<Record<keyof Needs, number>>>) => (id: number): Answer[] =>
    Object.entries(table[id] ?? {}).map(([need, value]) => ({ need: need as keyof Needs, value: value! }))

  it('adds to a later slot the champion\'s measured items that answer the draft, none already held', () => {
    const core = m(900, [3142, 6691])
    const options = optionsOf([core], () => [{ slot: 4, options: [m(300, [6694]), m(200, [3814])] }, { slot: 5, options: [m(150, [3071])] }])
    const answers = answering({ 3071: { tanks: 0.6 }, 3142: { tanks: 0.4 } })
    const slot = laterSlot(options, core, 4, [3142, 6691], names, { pool: measuredPool(options), answersDraft: id => id === 3071 || id === 3142, answers, needs: ['tanks'] })!
    expect(slot.options.map(option => [option.itemIds[0], !!option.situational])).toEqual([[6694, false], [3814, false], [3071, true]])
  })

  it('offers again what a slot before gave up, until the build holds it: Infinity Edge after Lord Dominik\'s Regards', () => {
    // Jinx: Hexoptics C44 and Runaan's Hurricane, then Infinity Edge most played third — Lord Dominik's Regards taken there against tanks.
    const core = m(140000, [3115, 3085])
    const options = optionsOf([core], () => [{ slot: 5, options: [m(9189, [3026]), m(5087, [3072])] }])
    const infinity = m(38359, [3031])
    expect(laterSlot(options, core, 5, [3115, 3085, 3036], names, undefined, [infinity])!.options.map(option => option.itemIds[0])).toEqual([3031, 3026, 3072])
    expect(laterSlot(options, core, 5, [3115, 3085, 3036, 3031], names, undefined, [infinity])!.options.map(option => option.itemIds[0])).toEqual([3026, 3072])
    // An owed item's huge earlier-slot game count must not evict the later slot's own reliable options.
    const thinLater = optionsOf([core], () => [{ slot: 5, options: [m(600, [3026]), m(250, [3072]), m(150, [3156])] }])
    const slot = laterSlot(thinLater, core, 5, [3115, 3085, 3036], names, undefined, [infinity], 4)!
    expect(slot.place).toBe(4)
    expect(slot.options.map(option => option.itemIds[0])).toEqual([3031, 3026, 3072, 3156])
  })

  it('offers no answer of the other kind of damage than the core\'s: no Zhonya\'s Hourglass on a build of attack damage', () => {
    const core = m(900, [3153, 6672])
    const options = optionsOf([core], () => [{ slot: 4, options: [m(300, [3031])] }])
    const tags: Record<number, string[]> = { 3157: ['Armor', 'SpellDamage'], 3026: ['Armor', 'Damage'], 3091: ['SpellBlock', 'AttackSpeed'] }
    const suits = (id: number) => damageKind(tags[id] ?? []) !== 'ap'
    const answers = answering({ 3157: { physical: 1 }, 3026: { physical: 1 }, 3091: { magic: 1 } })
    const slot = laterSlot(options, core, 4, [3153, 6672], names, { pool: [m(900, [3157]), m(800, [3026]), m(700, [3091])], answersDraft: id => id !== 3031, suits, answers, needs: ['physical', 'magic'] })!
    expect(slot.options.map(option => option.itemIds[0])).toEqual([3031, 3026, 3091])
    expect([damageKind(['Damage', 'AttackSpeed', 'SpellDamage']), damageKind(['Health', 'Armor']), damageKind(['SpellDamage'])]).toEqual([null, null, 'ap'])
  })

  it('offers nothing the inventory cannot hold beside the build: a second Lifeline or Last Whisper item', () => {
    const core = m(900, [3142, 3053])
    const options = optionsOf([core], () => [{ slot: 4, options: [m(300, [3156]), m(250, [3031]), m(200, [3036])] }])
    const slot = laterSlot(options, core, 4, [3142, 3053, 6694], names, { pool: [m(500, [3071])], answersDraft: () => true, answers: answering({ 3071: { tanks: 1 } }), needs: ['tanks'] })!
    expect(slot.options.map(option => option.itemIds[0])).toEqual([3031])
  })

  // Zed into five magic damage dealers: Edge of Night measured at the slot, its spell shield read as an answer to burst.
  const zed = answering({ 3814: { burst: 0.44 }, 6692: { burst: 0.29 }, 3156: { magic: 1, burst: 0.44 }, 3139: { magic: 1, cc: 0.49 } })
  const zedPool = [m(15656, [6692]), m(3371, [3156]), m(187, [3139])]
  const core = m(900, [6699, 2520, 3036])

  it('adds an answer to each need no measured option answers, the most answering first — a shield does not close the slot to magic resist (Zed: Maw of Malmortius, not Eclipse)', () => {
    const options = optionsOf([core], () => [{ slot: 4, options: [m(7779, [3814])] }])
    const slot = laterSlot(options, core, 4, [6699, 2520, 3036], names, { pool: zedPool, answersDraft: () => true, answers: zed, needs: ['magic', 'burst', 'cc'] })!
    // Magic's best answers, a tie read by games, then crowd control's; burst is Edge of Night's already.
    expect(slot.options.map(option => [option.itemIds[0], !!option.situational])).toEqual([[3814, false], [3156, true], [3139, true]])
  })

  it('adds no answer bought in under one game in two hundred: Ashe\'s Death\'s Dance (84 games) and Randuin\'s Omen (418)', () => {
    const options = optionsOf([core], () => [{ slot: 4, options: [m(7779, [3814])] }])
    const share = (games: number, id: number, pickRate: number) => ({ ...m(games, [id]), pickRate })
    const pool = [share(84, 6333, 0.001), share(418, 3143, 0.003), share(11600, 3026, 0.086)]
    const answers = (id: number): Answer[] => (id === 3814 ? [] : [{ need: 'physical', value: 1 }])
    const slot = laterSlot(options, core, 4, [6699, 2520, 3036], names, { pool, answersDraft: () => true, answers, needs: ['physical'] })!
    expect(slot.options.map(option => option.itemIds[0])).toEqual([3814, 3026])
  })

  it('adds one item, the one answering the draft most, where the slot answers every need already', () => {
    const options = optionsOf([core], () => [{ slot: 4, options: [m(7779, [3814]), m(900, [3065])] }])
    const answers = answering({ 3814: { burst: 0.44 }, 3065: { magic: 1 }, 6692: { burst: 0.29 }, 3156: { magic: 1, burst: 0.44 } })
    const slot = laterSlot(options, core, 4, [6699, 2520, 3036], names, { pool: zedPool.slice(0, 2), answersDraft: () => true, answers, needs: ['magic', 'burst'] })!
    expect(slot.options.map(option => option.itemIds[0])).toEqual([3814, 3065, 3156])
  })
})

describe('win probability added', () => {
  const stat = (wpa: number, games = 200) => ({ games, winRate: 0.5, wpa })

  it('annotates each item option with its lane and matchup WPA', () => {
    const slot = { name: 'item4', kind: 'item' as const, lane: false, options: [
      { key: 'o0', itemIds: [6694], label: 'Serylda', games: 400, pickRate: 0.3, winRate: 0.5 },
      { key: 'o1', itemIds: [3071], label: 'Black Cleaver', games: 400, pickRate: 0.2, winRate: 0.5 },
    ] }
    const [annotated] = withItemStats([slot], new Map([[6694, stat(-0.01)], [3071, stat(0.02)]]), new Map([[3071, stat(0.05, 90)]]))
    expect(annotated!.options.map(option => [option.wpa, option.wpaGames, option.vsWpa, option.vsGames])).toEqual([[-0.01, 200, null, 0], [0.02, 200, 0.05, 90]])
    expect(annotated!.options[0]).toMatchObject({ slotWpa: null, slotGames: 0, pathWpa: null, pathGames: 0 })
  })

  it('annotates them with what Blitz measured at the slot\'s place of the build and after the items held before it', () => {
    const slot = { name: 'item2', kind: 'item' as const, lane: false, options: [{ key: 'o0', itemIds: [3031], label: 'Infinity Edge', games: 400, pickRate: 0.3, winRate: 0.5 }] }
    const [annotated] = withItemStats([slot], new Map([[3031, stat(0.014, 36000)]]), new Map(), { slot: new Map([[3031, stat(0.002, 31897)]]), path: new Map([[3031, stat(0.001, 18758)]]) })
    expect(annotated!.options[0]).toMatchObject({ wpa: 0.014, wpaGames: 36000, slotWpa: 0.002, slotGames: 31897, pathWpa: 0.001, pathGames: 18758 })
  })

  it('looks for the draft\'s answers among every item bought on the lane, completed ones only, boots apart; else among what the cores and the slots after them measured', () => {
    const completed = (id: number) => id !== 1036
    const options = { ...optionsOf([m(900, [3142, 6691])]), situational: [m(74, [3156]), m(500, [3158]), m(900, [1036])] }
    expect(situationalPool(options, completed).map(option => option.itemIds[0])).toEqual([3156])
    expect(situationalPool(optionsOf([m(900, [3142, 6691])]), completed).map(option => option.itemIds[0])).toEqual([3142, 6691])
  })

  it('joins the item stats to the measured pool, completed items only, with pickRate computed from lane games', () => {
    const pool = statsPool(new Map([[3071, stat(0.02, 108)], [1036, stat(0.1, 500)]]), [m(300, [6694])], id => id !== 1036, 10000)
    expect(pool.map(option => option.itemIds[0])).toEqual([6694, 3071])
    expect(pool.find(option => option.itemIds[0] === 3071)!.pickRate).toBeCloseTo(108 / 10000)
  })

  it('pools an item both measured: the larger sample\'s games, the win rates by weight, the lane\'s pick rate', () => {
    const luden = { ...m(171051, [6655]), winRate: 0.5131, pickRate: 0.6 }
    const [pooled] = statsPool(new Map([[6655, { games: 152972, winRate: 0.5138, wpa: 0.01 }]]), [luden], () => true)
    expect(pooled).toMatchObject({ itemIds: [6655], games: 171051, pickRate: 0.6 })
    expect(pooled!.winRate).toBeGreaterThan(0.5131)
    expect(pooled!.winRate).toBeLessThan(0.5138)
  })
})

describe('laidBuild', () => {
  it('lays the boots where their timing falls, the later items after the core', () => {
    const option = (fields: Partial<JevOption>): JevOption => ({ key: 'o0', label: '', itemIds: [], games: 100, pickRate: 0.1, winRate: 0.5, ...fields })
    const picks: Record<string, JevOption> = { boots: option({ itemIds: [3047] }), bootsAfter: option({ after: 1 }), spells: option({ spellIds: [4, 12] }) }
    const build = laidBuild(slot => picks[slot] ?? null, [6692, 3142, 6694], [3071])
    expect(build.order).toEqual([6692, 3047, 3142, 6694, 3071])
    expect(build.summonerSpells).toMatchObject({ spell1Id: 4, spell2Id: 12 })
    expect(build.runePage).toBeNull()
    expect(build.questReward).toBeNull()
    // A support's reward is named apart, never in the order.
    const support = laidBuild(slot => ({ ...picks, quest: option({ itemIds: [3870] }) })[slot] ?? null, [3504], [6617])
    expect(support.questReward!.itemIds).toEqual([3870])
    expect(support.order).not.toContain(3870)
  })
})

describe('placeShare', () => {
  // Ashe's fourth item (lolalytics 67,838 games): Lord Dominik's 13.5 %, Guardian Angel 1.2 %, Death's Dance not bought.
  const fourth = [m(9158, [3036]), m(822, [3026]), m(58086, [3031])]
  const blitz = new Map([[3036, { games: 900, winRate: 0.52, wpa: 0 }], [3026, { games: 60, winRate: 0.5, wpa: 0 }], [6333, { games: 6, winRate: 0.4, wpa: 0 }]])

  it('reads lolalytics\' games at the place, never added to Blitz\'s — they count the same games', () => {
    const share = placeShare(fourth, blitz)!
    const total = 9158 + 822 + 58086
    expect(share(3036)).toBeCloseTo(9158 / total)
    expect(share(3026)).toBeGreaterThanOrEqual(PLACE_SHARE)
    expect(share(6333)).toBe(0)
    expect(share(3143)).toBe(0)
  })

  it('pools Blitz\'s slot when it counts the place\'s games: each item\'s larger count, one only Blitz saw joining', () => {
    const same = new Map([[3036, { games: 8400, winRate: 0.52, wpa: 0 }], [3031, { games: 52000, winRate: 0.5, wpa: 0 }], [6333, { games: 700, winRate: 0.4, wpa: 0 }]])
    const share = placeShare(fourth, same)!
    const total = 9158 + 822 + 58086 + 700
    expect(share(3036)).toBeCloseTo(9158 / total)
    expect(share(6333)).toBeCloseTo(700 / total)
  })

  it('reads Blitz\'s item slot where lolalytics measured the place not at all', () => {
    expect(placeShare(undefined, blitz)!(3036)).toBeCloseTo(900 / 966)
  })

  it('sets no bar where neither source measured the place', () => {
    expect(placeShare(undefined, undefined)).toBeNull()
    expect(placeShare([], new Map())).toBeNull()
  })
})
