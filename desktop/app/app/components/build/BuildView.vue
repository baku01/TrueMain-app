<script setup lang="ts">
import type { BuildOption, CompositionBuildRequest } from '~/types/build'
import type { DraftBuild } from '~/composables/useDraftBuild'
import type { Kit } from '#shared/types/kit'
import type { DraftItemPush } from '~/utils/draft-damage'
import type { ImportChoice } from '~/composables/useDraftAutoImport'
import type { ImportBuild } from '~/utils/recommended-item-set'
import type { ItemSetSubject } from '~/composables/useItemSetImport'
import type { Needs } from '~/utils/jev-recommend'
import type { DraftOptional } from '~/utils/jev-optionals'
import { situationalFromTree } from '~/utils/item-set'
import { formatPercentage } from '#shared/utils/ddragon'
import { formatCount } from '#shared/utils/counts'
import { winRateTone } from '#common/utils/rate-tone'
import { kitPaths } from '~/utils/kit-tree'
import { draftBlocks } from '~/utils/jev-optionals'
import { REMEMBER_BUILD, useBuildOptions, usePlaystylePreset } from '~/composables/useBuildOptions'
import { useJevRowFits } from '~/composables/useJevRowFits'

/**
 * A champion's build: options and true mains down the left, build core and
 * tree on the right (`BuildCore` + `BuildSourcePanel`). With a draft, its own
 * build opens first; kits and pro matches sit beside the lane builds.
 */
const props = defineProps<{
  championId: number
  position: string
  /** The build computed for the draft, when there is one. */
  draft?: { build: DraftBuild | null, pending: boolean, error: string | null, opponentId?: number | null, label?: string, request?: CompositionBuildRequest | null } | null
  /** The player's kits on this champion and lane, offered beside the builds. */
  kits?: Kit[]
  /** The items the draft moves the build toward (`useDraftItemAdvice`), marked in the Blitz panel. */
  itemAdvice?: DraftItemPush[]
  /** Champion select's layout: the build as Blitz lays it there, runes beside spells, path, situational and max order (`BuildCore`'s `compact`). */
  compact?: boolean
  /** The team's needs of Jev's answer for this champion, lane and draft: each row is marked by how its items answer them. */
  jevNeeds?: Needs | null
  /** The draft's needs and the champion's items that answer them, from the same answer (`useJevBuild`'s `optionals`): the situational items, and a block per need in the item sets. */
  draftOptionals?: DraftOptional[] | null
}>()

/** The kit picked in the list, shown instead of a build; `null` while a build or a main is. */
const kitId = defineModel<string | null>('kitId', { default: null })
const prosOpen = ref(false)
const stylesOpen = ref(false)
const kitShown = computed(() => props.kits?.find(kit => kit.id === kitId.value) ?? null)

const { t } = useT()
// The rows: the previous build, the draft's, the matchup's, the lane's, the one-tricks' (`useBuildOptions`).
const { options, pending: lanePending, versusOpponent, defaultKey, remember, thinLane } = useBuildOptions(toRef(props, 'championId'), toRef(props, 'position'), toRef(props, 'draft'))
const { items, summoners, runeTree, pending: staticPending, loadChampion, championStatic } = useStaticData()
// Once Jev answered for this draft: how each row's items answer it, and the one that fits best — no new call.
const jevRows = useJevRowFits(options, toRef(props, 'championId'), toRef(props, 'position'), toRef(props, 'jevNeeds'))
const { patch } = useChampionStatics()

// The champion's spells need the patch, which may land after the view does.
watch(() => `${props.championId}:${patch.value}`, () => loadChampion(props.championId), { immediate: true })

/** The row on screen: a build's key, or `pro` for the player picked in the list. */
const selected = ref<string | null>(null)

// A new champion puts the view back on its first row; a draft build arriving
// takes the first row too, unless a player's build is on screen.
watch(() => `${props.championId}:${props.position}`, () => {
  pro.value = null
  selected.value = defaultKey.value
})
watch(defaultKey, (first) => {
  if (selected.value !== 'pro') selected.value = first
}, { immediate: true })

/** A pro picked in the list (Blitz's pros, each with their last game): that game's build, and whose it is. */
const pro = ref<{ option: BuildOption, player: string } | null>(null)
function selectPro(option: BuildOption, player: string) {
  kitId.value = null
  pro.value = { option, player }
  selected.value = 'pro'
  remember(option)
}

/** A row picked by hand: on screen, and the previous build next time (`useBuildOptions`). */
function pick(key: string | null) {
  selected.value = key
  kitId.value = null
  remember(options.value.find(option => option.key === key))
}

const shown = computed(() => {
  if (selected.value === 'pro' && pro.value) return pro.value.option
  return options.value.find(option => option.key === (selected.value ?? defaultKey.value)) ?? options.value[0] ?? null
})
/** Blitz's playstyles and one-tricks sit inside the variations menu in champion select so the header stays focused on the core choices. */
const isVariation = (option: BuildOption) => option.key.startsWith('style-') || option.key.startsWith('otp-')
const styleOptions = computed(() => options.value.filter(isVariation))
const headerOptions = computed(() => options.value.filter(option => !isVariation(option)).slice(0, 3))
const styleShown = computed(() => (!kitShown.value && shown.value && isVariation(shown.value) ? shown.value : null))
// An import of the build on screen keeps it as the previous build; a kit is the player's own already.
provide(REMEMBER_BUILD, () => {
  if (!kitShown.value) remember(shown.value)
})
/** A row named after a Blitz playstyle opens the panel on that playstyle's options. */
const { preset: panelPreset, ready: panelReady } = usePlaystylePreset(toRef(props, 'championId'), toRef(props, 'position'), shown)
const panelShown = computed(() => !!shown.value && (shown.value.key.startsWith('lane-') || ((shown.value.key.startsWith('otp-') || shown.value.key.startsWith('style-')) && !!panelPreset.value)))
const { nameOf } = useChampionStatics()
/** What an import is named after: the champion, against the draft's lane opponent when there is one (`TrueMain Aatrox vs Akali`). */
const importName = computed(() => {
  const name = championStatic(props.championId)?.championName
  if (!name) return null
  return props.draft?.opponentId ? `${name} vs ${nameOf(props.draft.opponentId)}` : name
})
/** The items that answer the draft, a block per need, once Jev answered for it; and the same items as the situational ones, most needed first. */
const draftItemBlocks = computed(() => draftBlocks(props.draftOptionals ?? [], nameOf))
const draftSituational = computed(() => [...new Set(draftItemBlocks.value.flatMap(block => block.items))])
const itemSetSubject = computed((): ItemSetSubject | null =>
  shown.value && importName.value ? { championId: props.championId, champion: importName.value, position: props.position, build: shown.value, draft: draftItemBlocks.value } : null)
/**
 * What the draft's automatic import writes (`useDraftAutoImport`): the build
 * on screen — a row, a pro's, a kit — and every other row, each as an item
 * set. Told on every change, so another build picked is imported in turn.
 */
const emit = defineEmits<{ selection: [value: { championId: number, selected: ImportChoice | null, others: ImportBuild[] }] }>()
function choiceOf(option: BuildOption, title: string): ImportChoice {
  const path = option.core.itemPath?.itemIds ?? []
  const spells = option.core.summonerSpells
  return {
    key: option.key,
    title,
    runePage: option.core.runePage,
    spells: spells ? [spells.spell1Id, spells.spell2Id] : null,
    starter: option.core.starterItems?.itemIds ?? [],
    path,
    boots: option.core.boots?.itemIds ?? [],
    situational: situationalFromTree(option.buildTree, path),
    draft: draftItemBlocks.value,
    questReward: option.core.questReward?.itemIds,
    // A playstyle's own place blocks; the lane's measures stand in for any other build (`withMeasuredPlaces`).
    places: option.places,
  }
}
function titleOf(option: BuildOption): string {
  const champion = nameOf(props.championId)
  if (option.key === 'draft') return props.draft?.opponentId ? `${champion} vs ${nameOf(props.draft.opponentId)}` : champion
  const first = option.core.itemPath?.itemIds[0]
  const name = option.key.startsWith('versus-') && versusOpponent.value ? `${champion} vs ${nameOf(versusOpponent.value)}` : champion
  return first && items.value[first] ? `${name} · ${items.value[first]!.name}` : name
}
const selection = computed(() => {
  const kit = kitShown.value
  let chosen: ImportChoice | null = null
  if (kit) {
    const paths = kitPaths(kit.tree)
    const path = paths[0] ?? []
    // A kit's set is its author's: no place blocks from the lane's measures (`places: []`).
    chosen = { key: `kit-${kit.id}`, title: kit.name, runePage: kit.runes, spells: kit.spells, starter: kit.starter, path, boots: kit.boots, situational: [...new Set(paths.slice(1).flat())].filter(id => !path.includes(id)), draft: draftItemBlocks.value, places: [] }
  }
  else if (shown.value) {
    chosen = choiceOf(shown.value, selected.value === 'pro' && pro.value ? `${pro.value.player} ${nameOf(props.championId)}` : titleOf(shown.value))
  }
  return { championId: props.championId, selected: chosen, others: options.value.filter(option => option.key !== 'previous').map(option => choiceOf(option, titleOf(option))) }
})
watch(() => JSON.stringify(selection.value), () => emit('selection', selection.value), { immediate: true })

const waiting = computed(() => !shown.value && (lanePending.value || props.draft?.pending))
const emptyMessage = computed(() => t('build.view.none'))
</script>

<template>
  <!-- Champion select's card, as Blitz lays a build there: one header — whose build, which build, how it does — over the runes beside spells and build. Never shorter than its cards: whatever follows it in the pane (a jungler's paths) starts below them, not over them. -->
  <div v-if="compact" class="flex flex-col gap-3">
    <header class="flex items-start gap-4 border-b border-default pb-3">
      <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
      <div class="mr-1"><slot name="header" /></div><div class="flex flex-wrap gap-1.5">
        <button
          v-for="option in headerOptions"
          :key="option.key"
          type="button"
          class="flex h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold tabular-nums ring-1 ring-inset transition-colors"
          :class="!kitShown && shown?.key === option.key ? 'bg-accented/70 text-highlighted ring-primary/50' : 'text-muted ring-default hover:text-highlighted'"
          :title="option.key === 'draft' ? t('build.list.thisDraft') : option.key === 'previous' ? t('buildx.previous') : option.name ?? undefined"
          @click="pick(option.key)"
        >
          <UIcon v-if="option.key === 'previous'" name="i-lucide-history" class="size-4 text-primary" />
          <GameTooltipPerkIcon v-if="option.keystoneId && runeTree" :perk="runeTree.perks[option.keystoneId] ?? null" :width="20" :height="20" class="size-5 rounded-full bg-black/30" />
          <GameTooltipItemIcon :item="items[option.firstItemId] ?? null" :width="20" :height="20" class="rounded" />
          <span v-if="option.key === 'draft'">{{ t('build.compact.thisDraft') }}</span>
          <span v-else-if="option.name" class="max-w-24 truncate">{{ option.name }}</span>
          <span v-else-if="option.winRate !== null">{{ formatPercentage(option.winRate, 1) }}</span>
          <JevFitMark v-if="jevRows.fits.get(option.key)" :fit="jevRows.fits.get(option.key)!" :best="jevRows.best === option.key" compact />
        </button>
        <button
          v-for="kit in kits ?? []"
          :key="kit.id"
          type="button"
          class="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ring-1 ring-inset transition-colors"
          :class="kitShown?.id === kit.id ? 'bg-accented/70 text-highlighted ring-primary/50' : 'text-muted ring-default hover:text-highlighted'"
          @click="kitId = kit.id"
        >
          <UIcon name="i-lucide-package" class="size-4" />{{ kit.name }}
        </button>
      </div>
      <!-- Blitz's playstyles of the lane, whatever the source: the one picked takes the card, and the item set its import writes. -->
      <UPopover v-if="styleOptions.length" v-model:open="stylesOpen" :content="{ align: 'start' }">
        <button
          type="button"
          class="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ring-1 ring-inset transition-colors"
          :class="styleShown ? 'bg-accented/70 text-highlighted ring-primary/50' : 'text-muted ring-default hover:text-highlighted'"
          :title="t('buildx.stylesHint')"
        >
          <UIcon name="i-lucide-shapes" class="size-4 text-primary" />
          <span class="max-w-28 truncate">{{ styleShown?.name ?? t('buildx.styles') }}</span>
          <UIcon name="i-lucide-chevron-down" class="size-3.5" />
        </button>
        <template #content>
          <div class="flex w-72 flex-col gap-0.5 p-2">
            <p class="stat-label px-1 pb-1">{{ t('buildx.styles') }}</p>
            <button
              v-for="option in styleOptions"
              :key="option.key"
              type="button"
              class="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accented/60"
              :class="styleShown?.key === option.key ? 'bg-accented/70 text-highlighted' : 'text-default'"
              @click="pick(option.key); stylesOpen = false"
            >
              <GameTooltipPerkIcon v-if="option.keystoneId && runeTree" :perk="runeTree.perks[option.keystoneId] ?? null" :width="20" :height="20" class="size-5 rounded-full bg-black/30" />
              <GameTooltipItemIcon :item="items[option.firstItemId] ?? null" :width="20" :height="20" class="rounded" />
              <span class="min-w-0 flex-1 truncate font-semibold">{{ option.name }}</span>
              <span v-if="option.key.startsWith('otp-')" class="rounded bg-primary/10 px-1 py-px text-3xs font-semibold text-primary">OTP</span>
              <span v-if="option.lowSample" class="rounded bg-accented/70 px-1 py-px text-3xs font-medium text-muted">{{ t('build.lowSample') }}</span>
              <span class="tabular-nums text-muted">{{ formatCount(option.games) }}</span>
              <span v-if="option.winRate !== null" class="w-12 text-right font-semibold tabular-nums" :class="option.lowSample ? 'text-muted' : winRateTone(option.winRate)">
                <span v-if="option.lowSample" class="mr-0.5 font-normal text-dimmed">~</span>{{ formatPercentage(option.winRate, 1) }}
              </span>
            </button>
          </div>
        </template>
      </UPopover>
      <!-- The pros' builds: a list a click away, the one picked shown in this card. -->
      <UPopover v-model:open="prosOpen" :content="{ align: 'start' }">
        <button
          type="button"
          class="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ring-1 ring-inset transition-colors"
          :class="selected === 'pro' && pro && !kitShown ? 'bg-accented/70 text-highlighted ring-primary/50' : 'text-muted ring-default hover:text-highlighted'"
        >
          <UIcon name="i-lucide-trophy" class="size-4 text-primary" />{{ selected === 'pro' && pro && !kitShown ? pro.player : t('build.compact.pros') }}
          <UIcon name="i-lucide-chevron-down" class="size-3.5" />
        </button>
        <template #content>
          <div class="max-h-[28rem] w-80 overflow-y-auto p-2">
            <BuildPros :champion-id="championId" :position="position" :selected-key="selected === 'pro' && !kitShown ? pro?.option.key : null" @select="(...args) => { selectPro(...args); prosOpen = false }" />
          </div>
        </template>
      </UPopover>
      </div>
      <div v-if="shown && !kitShown" class="flex shrink-0 items-start gap-5 text-right">
        <div v-if="shown.winRate !== null" :title="shown.lowSample ? t('build.lowSampleHint') : undefined">
          <p class="text-lg font-bold leading-tight tabular-nums" :class="shown.lowSample ? 'text-muted' : winRateTone(shown.winRate)">
            <span v-if="shown.lowSample" class="mr-0.5 text-xs font-normal text-dimmed">~</span>{{ formatPercentage(shown.winRate, 1) }}
          </p>
          <p class="text-mini text-muted">
            {{ t('build.compact.gameWinRate') }}
            <span v-if="shown.lowSample" class="ml-1 rounded bg-accented/70 px-1 py-px text-3xs font-medium text-muted">{{ t('build.lowSample') }}</span>
          </p>
          <p v-if="shown.games > 0" class="text-3xs tabular-nums text-dimmed">{{ t('build.compact.games', { count: formatCount(shown.games) }) }}</p>
        </div>
        <!-- Lanes won at 15 minutes over the draft's sampled games: a lane state, not a game's result. -->
        <div v-if="draft?.build?.lane?.winRate != null" :title="t('build.compact.laneWinRateHint')">
          <p class="text-lg font-bold leading-tight tabular-nums" :class="winRateTone(draft.build.lane.winRate)">{{ formatPercentage(draft.build.lane.winRate, 1) }}</p>
          <p class="text-mini text-muted">{{ t('build.compact.laneWinRate') }}</p>
          <p v-if="draft.build.lane.decidedGames > 0" class="text-3xs tabular-nums text-dimmed">{{ t('build.compact.games', { count: formatCount(draft.build.lane.decidedGames) }) }}</p>
        </div>
      </div>
    </header>

    <p v-if="selected === 'pro' && pro && !kitShown" class="flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-xs text-default">
      <UIcon name="i-lucide-trophy" class="size-4 shrink-0 text-primary" />
      {{ t('pro.banner', { player: pro.player, result: pro.option.winRate ? t('pro.win') : t('pro.loss') }) }}
    </p>
    <slot name="advice" />
    <KitBuild v-if="kitShown" :kit="kitShown" />
    <BuildCore
      v-else-if="shown"
      compact
      :summoner-spells="shown.core.summonerSpells"
      :starter-items="shown.core.starterItems"
      :quest-reward="shown.core.questReward ?? null"
      :skill-order="shown.core.skillOrder"
      :boots="shown.core.boots"
      :rune-page="shown.core.runePage"
      :champion-static="championStatic(championId)"
      :items-map="items"
      :summoners-map="summoners"
      :summoners-pending="staticPending"
      :rune-tree="runeTree"
      :no-runes-message="shown.key === 'draft' ? t('build.view.noRunes') : null"
      :champion-name="importName"
      :champion-id="championId"
      :item-path="shown.core.itemPath"
      :situational="draftSituational.length ? draftSituational : situationalFromTree(shown.buildTree, shown.core.itemPath?.itemIds ?? [])"
    >
      <template #itemImport>
        <BuildItemSetImport v-if="itemSetSubject" :subject="itemSetSubject" :closed-hint="t('app.status.clientOff')" labeled />
      </template>
    </BuildCore>
    <div v-else class="flex min-h-40 flex-col items-center justify-center gap-2 text-center">
      <UIcon :name="waiting ? 'i-lucide-loader-circle' : 'i-lucide-scroll-text'" class="size-6 text-dimmed" :class="waiting && 'animate-spin'" />
      <p class="text-sm text-muted">{{ waiting ? t('build.view.reading') : emptyMessage }}</p>
    </div>
  </div>

  <div v-else class="surface relative grid h-full min-h-0 grid-cols-1 overflow-hidden rounded-xl md:grid-cols-[16rem_minmax(0,1fr)] xl:grid-cols-[18rem_minmax(0,1fr)]">
    <!-- The thin bar that says a newer draft is being asked for, without hiding the answer on screen. -->
    <div v-if="draft?.pending && shown" class="absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden">
      <div class="h-full w-1/3 animate-[tm-scan_1.1s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-primary to-transparent" />
    </div>

    <aside class="flex min-h-0 flex-col border-default bg-muted/50 max-md:max-h-52 max-md:border-b md:border-r">
      <div class="border-b border-default px-3 py-2.5">
        <slot name="header" />
      </div>
      <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden p-2">
        <BuildList
          :model-value="kitShown ? null : selected"
          :options="options"
          :pending="lanePending || !!draft?.pending"
          :draft-label="draft?.label"
          :draft-opponent="draft?.opponentId ?? null"
          :versus-opponent="versusOpponent"
          :fits="jevRows.fits"
          :jev-pick="jevRows.best"
          :thin-lane="thinLane"
          @update:model-value="pick"
        />
        <section v-if="kits?.length">
          <h3 class="px-2 pb-1 stat-label">{{ t('kit.list.label') }}</h3>
          <KitList v-model="kitId" :kits="kits" />
        </section>
        <!-- Blitz's pros, each with their last game's build. -->
        <BuildPros :champion-id="championId" :position="position" :selected-key="selected === 'pro' && !kitShown ? pro?.option.key : null" @select="selectPro" />
      </div>
    </aside>

    <div v-if="kitShown" class="min-h-0 space-y-4 overflow-y-auto p-3">
      <slot name="advice" />
      <KitBuild :kit="kitShown" />
    </div>

    <div v-else-if="shown" class="min-h-0 space-y-4 overflow-y-auto p-3">
      <p v-if="selected === 'pro' && pro" class="flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-xs text-default">
        <UIcon name="i-lucide-trophy" class="size-4 shrink-0 text-primary" />
        {{ t('pro.banner', { player: pro.player, result: pro.option.winRate ? t('pro.win') : t('pro.loss') }) }}
      </p>

      <!-- What the page around the view adds above the build: the draft's item advice (#1907). -->
      <slot name="advice" />

      <!-- Settings reads from another source: a lane build shows every option it measured, each with its win rate. -->
      <USkeleton v-if="panelShown && !panelReady" class="h-96 w-full rounded-xl" />
      <BuildSourcePanel
        v-else-if="panelShown"
        :champion-id="championId"
        :position="position"
        :initial-core="shown.core.itemPath?.itemIds ?? null"
        :champion-static="championStatic(championId)"
        :champion-name="importName"
        :items="items"
        :summoners="summoners"
        :rune-tree="runeTree"
        :advice="itemAdvice ?? []"
        :preset="panelPreset"
      />
      <BuildCore
        v-else
        :summoner-spells="shown.core.summonerSpells"
        :starter-items="shown.core.starterItems"
        :quest-reward="shown.core.questReward ?? null"
        :skill-order="shown.core.skillOrder"
        :boots="shown.core.boots"
        :rune-page="shown.core.runePage"
        :champion-static="championStatic(championId)"
        :items-map="items"
        :summoners-map="summoners"
        :summoners-pending="staticPending"
        :rune-tree="runeTree"
        :no-runes-message="shown.key === 'draft' ? t('build.view.noRunes') : null"
        :champion-name="importName"
        :champion-id="championId"
      >
        <template #tree>
          <BuildTreeBlock :build="shown" :items="items" :item-set-subject="itemSetSubject" />
        </template>
      </BuildCore>
    </div>

    <div v-else class="flex flex-col items-center justify-center gap-2 p-8 text-center">
      <UIcon :name="waiting ? 'i-lucide-loader-circle' : 'i-lucide-scroll-text'" class="size-6 text-dimmed" :class="waiting && 'animate-spin'" />
      <p class="text-sm text-muted">{{ waiting ? t('build.view.reading') : emptyMessage }}</p>
      <p v-if="draft?.error && !waiting" class="max-w-xs text-xs text-dimmed">{{ draft.error }}</p>
    </div>
  </div>
</template>
