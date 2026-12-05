import type { ChampionAnalytics, LaneRows, Objective, RuneStat, SkillPath, SummaryBuild, TrendSeries } from '~/utils/sources/analytics'
import type { LolalyticsSummary } from '~/utils/sources/lolalytics'
import { damageShares, emptyAnalytics, lettersOf, pointsOf } from '~/utils/sources/analytics'
import type { Measure } from '~/utils/sources/model'
import { measure } from '~/utils/sources/model'
import { bracketLift, lolalyticsLane, lolalyticsOptionsOf, lowered, readLolalyticsBuild, readLolalyticsMatchup, readLolalyticsTeam, recentred } from '~/utils/sources/lolalytics'
import { isQuestReward, rewardPlace } from '~/utils/support-quest'

/**
 * The core path: the API's (`core`, three items and their games), or — on a
 * matchup's page, which names it item by item — its three places' most bought,
 * measured as its third, the one the path is built by.
 */
function coreOf(items: LolalyticsSummary['items'], m: (entry: { n: number, wr: number } | undefined) => Measure): SummaryBuild['core'] {
  if (items?.core) return { ...m(items.core), itemIds: items.core.set }
  const places = [items?.item1, items?.item2, items?.item3]
  return places.every(entry => entry?.id) ? { ...m(items?.item3), itemIds: places.map(entry => entry!.id) } : null
}

/** One of lolalytics' two named builds — the most played (`pick`) or the one that wins most (`win`). */
function summaryBuild(summary: LolalyticsSummary | undefined): SummaryBuild | null {
  if (!summary) return null
  const m = (entry: { n: number, wr: number } | undefined) => measure(entry?.n ?? 0, rate(entry?.wr ?? 0), 0)
  const runes = summary.runes
  const [keystone = 0, perk1 = 0, perk2 = 0, perk3 = 0] = runes?.set.pri ?? []
  const [secondary1 = 0, secondary2 = 0] = runes?.set.sec ?? []
  const [offense = 0, flex = 0, defense = 0] = runes?.set.mod ?? []
  const items = summary.items
  return {
    skillPriority: summary.skillpriority ? { ...m(summary.skillpriority), order: summary.skillpriority.id.split('') } : null,
    skillOrder: summary.skillorder ? { ...m(summary.skillorder), points: pointsOf(summary.skillorder.id) } : null,
    spells: summary.sums ? { ...m(summary.sums), spellIds: summary.sums.ids } : null,
    runes: runes
      ? {
          ...m(runes),
          // lolalytics names the trees by keystone and by rune: the styles are filled from the tree where the page is drawn.
          page: { primaryStyleId: 0, primaryKeystoneId: keystone, primaryPerk1Id: perk1, primaryPerk2Id: perk2, primaryPerk3Id: perk3, secondaryStyleId: 0, secondaryPerk1Id: secondary1, secondaryPerk2Id: secondary2, statOffense: offense, statFlex: flex, statDefense: defense },
        }
      : null,
    starters: items?.start ? { ...m(items.start), itemIds: items.start.set } : null,
    core: coreOf(items, m),
    after: ([4, 5, 6] as const).flatMap((slot) => {
      const options = (items?.[`item${slot}`] ?? []).map(entry => ({ ...m(entry), itemId: entry.id }))
      return options.length ? [{ slot, options }] : []
    }),
  }
}

const paths = (rows: [number | string, number, number, number][] | undefined, letters = false): SkillPath[] =>
  (rows ?? []).map(([code, wr, pr, n]) => {
    const points = letters ? [] : pointsOf(code)
    return { ...measure(n, rate(wr), rate(pr)), points, order: letters ? String(code).split('') : lettersOf(points) }
  })

/**
 * lolalytics' analytics: every section, from the one `build-full` read the
 * build panel makes too — the header with its grade and rank, the lanes, items
 * slot by slot with the minute they are bought, the first six levels skill by
 * skill, every lane's matchups, objectives, game length, the trend by elo and
 * the top players.
 */
const POSITION: Record<string, string> = { top: 'TOP', jungle: 'JUNGLE', middle: 'MIDDLE', bottom: 'BOTTOM', support: 'UTILITY' }
const rate = (percent: number | string) => Number(percent) / 100

/** lolalytics' trend brackets, in the order its charts list them. */
const BRACKETS = ['all', 'diamond_plus', 'emerald', 'platinum', 'gold', 'silver', 'bronze', 'iron']

type Row = [number | string, number, number, number, number?]
/** A row of item ids (`1056_2003_2003` or one id) as the panel's option, rates as fractions, with the minute it is bought when given. */
const itemRow = ([ids, wr, pr, games, minute]: Row) => ({
  itemIds: String(ids).split('_').map(Number).filter(Boolean),
  winRate: rate(wr),
  pickRate: rate(pr),
  games,
  ...(minute !== undefined ? { minute } : {}),
})

export async function lolalyticsAnalytics(championId: number, position: string, eloBracket: unknown, region = 'all', opponentId: number | null = null): Promise<ChampionAnalytics> {
  // Against one opponent: its `/vs/` page, the same document over that matchup's games only.
  const build = opponentId
    ? await readLolalyticsMatchup(championId, position, opponentId, eloBracket).catch(() => null)
    : await readLolalyticsBuild(championId, position, eloBracket, region)
  const analytics = emptyAnalytics()
  if (!build) return analytics
  analytics.versus = opponentId
  const header = build.header

  analytics.patch = header.patch
  analytics.header = {
    games: header.n,
    winRate: rate(header.wr),
    pickRate: rate(header.pr),
    banRate: rate(header.br),
    tier: header.tier,
    rank: header.rank,
    rankTotal: header.rankTotal,
    // Against an opponent, the champion's own win rate is what the matchup's is read against.
    averageWinRate: rate(opponentId ? header.usualWinRate ?? header.avgWr : header.avgWr),
    previous: null,
  }
  analytics.lanes = Object.entries(build.nav?.lanes ?? {})
    .map(([lane, share]) => ({ position: POSITION[lane] ?? lane.toUpperCase(), share: rate(share) }))
    .filter(lane => lane.share > 0)
    .sort((a, b) => b.share - a.share)
  analytics.options = await lolalyticsOptionsOf(build)
  analytics.summary = { common: summaryBuild(build.summary?.pick), winning: summaryBuild(build.summary?.win) }
  analytics.skillPaths = {
    priority: paths(build.skillOrder, true),
    level6: paths(build.skill6),
    level10: paths(build.skill10),
    level15: paths(build.skill15),
  }
  for (const [key, entries] of Object.entries(build.runes?.stats ?? {})) {
    const [first, second] = entries
    const stat: RuneStat = {
      primary: first ? measure(first[2], rate(first[1]), rate(first[0])) : null,
      secondary: second ? measure(second[2], rate(second[1]), rate(second[0])) : null,
    }
    // A flex shard carries an `f`: kept under its own key, so the offense row's 5008 and the flex row's are told apart.
    analytics.runeStats.set(key.endsWith('f') ? -Number.parseInt(key, 10) : Number(key), stat)
  }

  // Filter out lolalytics' sentinel `9999` (no boots) and shift past a support's quest-reward first place.
  const toSlotOptions = (rows: Row[] | undefined, isBootsSlot = false) => (rows ?? [])
    .filter(row => Number(row[0]) > 0 && (!isBootsSlot || Number(row[0]) !== 9999) && (isBootsSlot || !isQuestReward(Number(row[0]))))
    .slice(0, 12)
    .map(row => ({ ...measure(row[3], rate(row[1]), rate(row[2])), itemIds: [Number(row[0])], minute: row[4] }))
  const rawItem1 = (build.item1 ?? []).filter(row => Number(row[0]) > 0).map(row => ({ ...measure(row[3], rate(row[1]), rate(row[2])), itemIds: [Number(row[0])] }))
  const itemRows = rewardPlace(rawItem1) ? [build.item2, build.item3, build.item4, build.item5] : [build.item1, build.item2, build.item3, build.item4, build.item5]
  const slotRows = [build.boots, ...itemRows]
  analytics.itemSlots = slotRows.flatMap((rows, slot) => {
    const options = toSlotOptions(rows, slot === 0)
    return options.length ? [{ slot, options }] : []
  })

  analytics.skillLevels = (build.skillEarly ?? []).map((skills, index) => ({
    level: index + 1,
    skills: skills.map(entry => (entry[2] > 0 ? measure(entry[2], rate(entry[0]), rate(entry[1])) : null)),
  }))

  const own = lolalyticsLane(position)
  analytics.matchups = Object.entries(build.enemy ?? {})
    .sort(([a], [b]) => Number(b === own) - Number(a === own))
    .map(([lane, rows]): LaneRows => ({
      position: POSITION[lane] ?? lane.toUpperCase(),
      rows: rows.map(([id, wr, delta1, delta2, pr, n]) => ({ championId: id, winRate: rate(wr), pickRate: rate(pr), games: n, delta1, delta2 })),
    }))

  analytics.objectives = Object.entries(build.sidebar?.objective ?? {}).map(([key, values]): Objective => {
    const [secureShare = 0, secureWin = 0, concededShare, concededWin] = values
    return {
      key,
      secure: measure(0, rate(secureWin), rate(secureShare)),
      conceded: concededShare === undefined ? null : measure(0, rate(concededWin ?? 0), rate(concededShare)),
    }
  })

  // lolalytics' bands: 1 is under 15 minutes, then five minutes each, 7 is 40 and over.
  const LENGTH_MINUTES: Record<string, [number, number | null]> = { 1: [0, 15], 2: [15, 20], 3: [20, 25], 4: [25, 30], 5: [30, 35], 6: [35, 40], 7: [40, null] }
  const time = build.sidebar?.time
  if (time) {
    const total = Object.values(time.time).reduce((sum, games) => sum + games, 0)
    analytics.gameLength = Object.keys(time.time).sort((a, b) => Number(a) - Number(b)).map((bucket) => {
      const games = time.time[bucket] ?? 0
      return { ...measure(games, games > 0 ? (time.timeWin[bucket] ?? 0) / games : 0, total > 0 ? games / total : 0), minutes: LENGTH_MINUTES[bucket] }
    })
  }

  const graph = build.graph
  if (graph) {
    const series = (values: Record<string, number[]>, scale: (value: number) => number): TrendSeries[] =>
      BRACKETS.filter(bracket => values[bracket]?.length).map(bracket => ({
        label: bracket,
        points: graph.dates.map((date, index) => ({ label: date, value: scale(values[bracket]![index] ?? 0) })),
      }))
    analytics.trend = { winRate: series(graph.wr, rate), pickRate: series(graph.pr, rate), banRate: series(graph.br, rate), games: series(graph.n, value => value) }
  }

  // lolalytics names its players only: each avatar reads its account icon through Blitz (`PlayerAvatar`).
  analytics.topPlayers = (build.sidebar?.topList ?? []).map(([, name, region, wr, games, elo]) => ({
    name,
    region: region ? region.toUpperCase() : null,
    winRate: rate(wr),
    games: Number(games),
    rank: elo || null,
  }))

  const depth = build.sidebar?.depth
  if (depth) analytics.playerBase = { players: depth[1], breadth: Number(depth[2]), depth: Number(depth[3]), label: depth[4] }
  analytics.stats = (build.sidebar?.stats?.stats ?? []).map(([key, , value, , rank]) => ({ key, value, rank: rank || null }))

  const team = await readLolalyticsTeam(championId, position, eloBracket, region).catch(() => null)
  analytics.synergies = Object.entries(team?.team ?? {}).map(([lane, rows]): LaneRows => ({
    position: POSITION[lane] ?? lane.toUpperCase(),
    rows: rows.map(([id, wr, delta1, delta2, pr, n]) => ({ championId: id, winRate: rate(wr), pickRate: rate(pr), games: n, delta1, delta2 })),
  })).filter(lane => lane.rows.length > 0)

  const damage = header.damage
  analytics.damage = damage ? damageShares(damage.physical ?? 0, damage.magic ?? 0, damage.true ?? 0) : null
  analytics.spellTable = (build.spells ?? []).map(([ids, wr, pr, games]) => ({ spellIds: ids.split('_').map(Number), winRate: rate(wr), pickRate: rate(pr), games }))
  analytics.startingSets = (build.startSet ?? []).map(row => itemRow(row as Row))
  analytics.startingItems = (build.startItem ?? []).map(itemRow)
  analytics.earlyItems = (build.earlyItem ?? []).map(itemRow)
  const total = header.n || 1
  analytics.itemSets = Object.entries(build.itemSets ?? {})
    .map(([key, sets]) => ({
      size: Number(/(\d+)$/.exec(key)?.[1] ?? 0),
      options: Object.entries(sets)
        .map(([ids, [games, wins]]) => ({ itemIds: ids.split('_').map(Number).filter(Boolean), games, winRate: games ? wins / games : 0, pickRate: games / total }))
        .sort((a, b) => b.games - a.games),
    }))
    .filter(group => group.size > 0 && group.options.length > 0)
    .sort((a, b) => a.size - b.size)
  analytics.itemLists = {
    popular: (build.popularItem ?? []).map(itemRow),
    winning: (build.winningItem ?? []).map(itemRow),
    all: (build.item ?? []).map(itemRow),
  }
  analytics.counters = header.counters ? { strong: header.counters.strong, weak: header.counters.weak } : null
  const top = build.sidebar?.topStats
  analytics.best = top ? { winRate: rate(top.topwin), games: top.toppick, players: top.topcount, elo: top.topelo, expertRank: top.toprank } : null
  const curves = [...new Set(analytics.trend.winRate.map(series => series.label))]
  const lifts = new Map(await Promise.all(curves.map(async label => [label, await bracketLift(label.toUpperCase(), opponentId ? 'all' : region)] as const)))
  return recentredAnalytics(analytics, build.lift ?? 0, lifts)
}

/**
 * `analytics` with every win rate of the bracket `lift` lower (`bracketLift`):
 * lolalytics' figures as the other sources count the same games, so they pool
 * with theirs (`utils/sources/analytics-combined`) — the line the champion is
 * read against (`averageWinRate`) too, its gap to it kept. The trend's curves
 * are each their own bracket's (`lifts`, by label); the players' own win
 * rates (`topPlayers`, `best`) are theirs, not the bracket's.
 */
function recentredAnalytics(analytics: ChampionAnalytics, lift: number, lifts: Map<string, number>): ChampionAnalytics {
  const win = (winRate: number) => lowered(winRate, lift)
  const one = <T extends Measure>(entry: T | null): T | null => entry && { ...entry, winRate: win(entry.winRate) }
  const all = <T extends Measure>(list: T[]): T[] => list.map(entry => ({ ...entry, winRate: win(entry.winRate) }))
  const build = (summary: SummaryBuild | null): SummaryBuild | null => summary && {
    skillPriority: one(summary.skillPriority),
    skillOrder: one(summary.skillOrder),
    spells: one(summary.spells),
    runes: one(summary.runes),
    starters: one(summary.starters),
    core: one(summary.core),
    after: summary.after.map(group => ({ ...group, options: all(group.options) })),
  }
  const rows = (lanes: LaneRows[]) => lanes.map(lane => ({ ...lane, rows: lane.rows.map(row => ({ ...row, winRate: win(row.winRate) })) }))
  const header = analytics.header
  return {
    ...analytics,
    header: header && {
      ...header,
      winRate: win(header.winRate),
      averageWinRate: header.averageWinRate === null ? null : win(header.averageWinRate),
      previous: header.previous && { ...header.previous, winRate: win(header.previous.winRate) },
    },
    options: analytics.options && recentred(analytics.options, lift),
    summary: { common: build(analytics.summary.common), winning: build(analytics.summary.winning) },
    skillPaths: {
      priority: all(analytics.skillPaths.priority),
      level6: all(analytics.skillPaths.level6),
      level10: all(analytics.skillPaths.level10),
      level15: all(analytics.skillPaths.level15),
    },
    runeStats: new Map([...analytics.runeStats].map(([id, stat]) => [id, { primary: one(stat.primary), secondary: one(stat.secondary) }])),
    itemSlots: analytics.itemSlots.map(slot => ({ ...slot, options: all(slot.options) })),
    skillLevels: analytics.skillLevels.map(level => ({ ...level, skills: level.skills.map(one) })),
    matchups: rows(analytics.matchups),
    synergies: rows(analytics.synergies),
    objectives: analytics.objectives.map(objective => ({ ...objective, secure: one(objective.secure), conceded: one(objective.conceded) })),
    gameLength: all(analytics.gameLength),
    trend: {
      ...analytics.trend,
      winRate: analytics.trend.winRate.map(series => ({ ...series, points: series.points.map(point => ({ ...point, value: lowered(point.value, lifts.get(series.label) ?? 0) })) })),
    },
    spellTable: all(analytics.spellTable),
    startingSets: all(analytics.startingSets),
    startingItems: all(analytics.startingItems),
    earlyItems: all(analytics.earlyItems),
    itemSets: analytics.itemSets.map(set => ({ ...set, options: all(set.options) })),
    itemLists: { popular: all(analytics.itemLists.popular), winning: all(analytics.itemLists.winning), all: all(analytics.itemLists.all) },
  }
}
