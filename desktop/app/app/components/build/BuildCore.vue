<script setup lang="ts">
import type { BuildItemPath, BuildItemSet, BuildRunePage, BuildSkillOrder, BuildSummonerSpells } from '#shared/types/champions'
import { formatCount } from '#shared/utils/counts'
import { formatPercentage } from '#shared/utils/ddragon'
import type { ChampionStaticData, RuneTreeResponse, StaticItemData, StaticSummonerSpellData } from '#shared/types/static-data'

/**
 * The core of a build, from the site's own blocks (`Champion/Core/*`), laid out
 * in cards for the app's pane rather than spread by flex as the site's
 * `Champion/BuildPanel/Core` does. From a 48rem container, two columns: on the
 * left the runes, large, with the small pieces — summoners, starter, boots —
 * in a card under them; on the right the build's item tree (the `tree` slot),
 * its tree from the top of a card as tall as the left column; the skill order,
 * with its level-by-level grid, across the bottom (`BuildSkillGrid`). Narrower, the same cards stack, the tree first. There is no
 * build path line: the tree draws it, item by item.
 *
 * The runes carry the import button in their corner (#1678).
 */
const { t } = useT()

/** The compact layout's runes grow with their card, never past the width where the two trees still sit side by side. */
const runesBox = ref<HTMLElement | null>(null)
const runesWidth = ref(0)
let observer: ResizeObserver | null = null
watch(runesBox, (box) => {
  observer?.disconnect()
  if (!box || typeof ResizeObserver === 'undefined') return
  observer = new ResizeObserver(([entry]) => (runesWidth.value = entry?.contentRect.width ?? 0))
  observer.observe(box)
}, { immediate: true })
onBeforeUnmount(() => observer?.disconnect())
// The two trees side by side take about 7.6 rune widths (four keystones at 1.3× beside three runes) and their gaps.
const runeSize = computed(() => Math.floor(Math.min(80, Math.max(30, (runesWidth.value - 40) / 7.6))))

withDefaults(defineProps<{
  summonerSpells: BuildSummonerSpells | null
  starterItems: BuildItemSet | null
  skillOrder: BuildSkillOrder | null
  boots: BuildItemSet | null
  runePage: BuildRunePage | null
  /** Null while the champion's spells are loading; the skill order waits for them, as on the site. */
  championStatic: ChampionStaticData | null
  itemsMap: Record<number, StaticItemData>
  summonersMap: Record<number, StaticSummonerSpellData>
  summonersPending?: boolean
  runeTree: RuneTreeResponse | null
  /** Said in the runes column when the sample carried no rune page. */
  noRunesMessage?: string | null
  /** Names the page the import button pushes into the client; no button without it. */
  championName?: string | null
  /** The champion, for the abilities' clips under the pointer (`AbilityHover`). */
  championId?: number | null
  /**
   * Champion select's layout, as Blitz lays a build there: the runes on the
   * left; on the right the spells and starter side by side, the core build
   * path as one row, the boots and the situational items, the max order — the
   * item set import in that column's header (`itemImport` slot). No tree.
   */
  compact?: boolean
  /** The core build path, for the compact layout. */
  itemPath?: BuildItemPath | null
  /** The situational items, for the compact layout. */
  situational?: number[]
  /** A support's quest reward, beside the starting items: picked, never bought (`BuildQuestReward`). */
  questReward?: BuildItemSet | null
}>(), { summonersPending: false, noRunesMessage: null, championName: null, championId: null, compact: false, itemPath: null, situational: () => [], questReward: null })
</script>

<template>
  <div v-if="compact" class="@container flex flex-1 flex-col">
    <div class="surface grid flex-1 divide-y divide-default overflow-hidden rounded-xl @xl:grid-cols-2 @xl:divide-x @xl:divide-y-0">
      <!-- The runes, whole. -->
      <div class="flex flex-col p-4">
        <div class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 class="whitespace-nowrap text-sm font-semibold text-highlighted">{{ t('build.compact.runes') }}</h3>
          <span v-if="runePage && runePage.games > 0" class="whitespace-nowrap text-xs tabular-nums text-muted">{{ formatPercentage(runePage.winRate, 1) }} · {{ t('build.skillGrid.games', { games: formatCount(runePage.games) }) }}</span>
          <BuildRuneImport v-if="runePage && runeTree && championName !== null" :page="runePage" :champion="championName" :closed-hint="t('app.status.clientOff')" labeled class="ml-auto shrink-0" />
        </div>
        <div ref="runesBox" class="flex w-full flex-1 items-start justify-center overflow-hidden pt-2">
          <ChampionCoreRunes v-if="runePage && runeTree" :page="runePage" :tree="runeTree" :size="runeSize" :keystone-size="Math.round(runeSize * 1.3)" />
          <p v-else-if="!runePage && noRunesMessage" class="text-sm text-muted">{{ noRunesMessage }}</p>
        </div>
      </div>

      <!-- Spells and the build, top to bottom, each one row. -->
      <div class="flex flex-col gap-4 p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="whitespace-nowrap text-sm font-semibold text-highlighted">{{ t('build.compact.spellsBuilds') }}</h3>
          <span class="ml-auto shrink-0"><slot name="itemImport" /></span>
        </div>
        <div class="grid gap-4" :class="questReward ? 'grid-cols-3' : 'grid-cols-2'">
          <ChampionCoreSpells :summoners="summonerSpells" :summoners-map="summonersMap" :summoners-pending="summonersPending" />
          <ChampionCoreStarterItems :starter="starterItems" :items-map="itemsMap" />
          <BuildQuestReward v-if="questReward" :reward="questReward" :items-map="itemsMap" />
        </div>
        <ChampionCoreBuildPath :path="itemPath" :items-map="itemsMap" class="items-start! [&>div]:justify-start!" />
        <div class="grid grid-cols-2 gap-4">
          <ChampionCoreBoots :boots="boots" :items-map="itemsMap" />
          <div v-if="situational.length" class="flex flex-col gap-2">
            <h2 class="text-sm font-medium text-muted">{{ t('build.compact.situational') }}</h2>
            <div class="flex flex-wrap gap-1">
              <GameTooltipItemIcon v-for="id in situational.slice(0, 6)" :key="id" :item="itemsMap[id] ?? null" :width="32" :height="32" class="rounded-md" />
            </div>
          </div>
        </div>
        <BuildSkillGrid v-if="championStatic" :skill-order="skillOrder" :champion-static="championStatic" :champion-id="championId ?? null" priority-only />
      </div>
    </div>
  </div>

  <div v-else class="@container">
    <div class="grid gap-4 @3xl:grid-cols-[20rem_minmax(0,1fr)] @5xl:grid-cols-[24rem_minmax(0,1fr)]">
      <!-- The runes, large — the part of a build most worth reading at a glance — and under them the small pieces. -->
      <div class="flex flex-col gap-4">
        <div class="relative surface rounded-xl p-4">
          <div class="mx-auto w-full max-w-[22rem] overflow-hidden">
            <ChampionCoreRunes v-if="runePage && runeTree" :page="runePage" :tree="runeTree" :size="40" :keystone-size="48" />
            <p v-else-if="!runePage && noRunesMessage" class="text-sm text-muted">{{ noRunesMessage }}</p>
          </div>
          <BuildRuneImport v-if="runePage && runeTree && championName !== null" :page="runePage" :champion="championName" :closed-hint="t('app.status.clientOff')" class="absolute right-3 top-3" />
        </div>

        <div class="grid flex-1 content-start gap-x-6 gap-y-5 surface rounded-xl p-4 sm:grid-cols-2">
          <div class="relative">
            <ChampionCoreSpells :summoners="summonerSpells" :summoners-map="summonersMap" :summoners-pending="summonersPending" />
            <!-- A kit's spell import (#2185), in the summoners' corner without overlapping Boots. -->
            <div v-if="$slots.spells" class="absolute right-0 top-0"><slot name="spells" /></div>
          </div>
          <ChampionCoreBoots :boots="boots" :items-map="itemsMap" />
          <div :class="questReward ? '' : 'sm:col-span-2'">
            <ChampionCoreStarterItems :starter="starterItems" :items-map="itemsMap" />
          </div>
          <BuildQuestReward v-if="questReward" :reward="questReward" :items-map="itemsMap" />
        </div>
      </div>

      <!-- The build's item tree: the sequence the items are bought in, centred in a card as tall as the column beside it. -->
      <div v-if="$slots.tree" class="order-first flex flex-col surface rounded-xl p-4 @3xl:order-none">
        <h3 class="stat-label mb-3">{{ t('build.tree.title') }}</h3>
        <div class="flex flex-1 items-start justify-center">
          <div class="w-full"><slot name="tree" /></div>
        </div>
      </div>
    </div>

    <!-- The skill order across the bottom: the priority and, beside it, the level-by-level grid. -->
    <div v-if="championStatic" class="mt-4 surface rounded-xl p-4">
      <BuildSkillGrid :skill-order="skillOrder" :champion-static="championStatic" :champion-id="championId ?? null" />
    </div>
  </div>
</template>
