<script setup lang="ts">
import type { DraftSelection } from '~/composables/useDraftAutoImport'
import type { DraftState } from '~/types/lcu'
import type { DraftCandidate } from '~/types/draft'
import type { ViewedPick } from '~/composables/useDraftSubject'
import type { PickSubject } from '~/composables/useJevPick'
import type { EnemyCounter } from '~/utils/draft-counters'
import { useSubjectMatchups } from '~/composables/useSubjectMatchups'

/**
 * Champion select on one screen, no page scroll: each side's bans and the
 * clock over three columns — our team and its damage split, a tabbed card,
 * theirs with who counters each. The card, as Blitz tabs it: — Suggestions while our pick or ban is
 * open (the side lists beside the grid of suggestions), Builds once there is
 * a build to show — whose header (`DraftCardHeader`) holds who ranks (the source or Jev), our
 * lane's duel and the lock; only its body scrolls when it outgrows the
 * window. Jev reorders the same suggestions and lays the build in the
 * same card, on the player's click.
 */
/** One empty list for every render without a recommendation: a fresh `[]` would re-render the suggestions on each push. */
const NO_CANDIDATES: DraftCandidate[] = []

const props = defineProps<{
  draft: DraftState
  /** What the strip says the draft is waiting for. */
  label?: string
}>()

const draft = toRef(props, 'draft')
const { t } = useT()

// Hover, lock and ban, on the player's click (#1909): one instance for every control under this screen.
const { turnLabel } = provideChampSelectActions(draft)

// ─── The pool, and the answer for it ────────────────────────────────────────

const { myPool, hasPool, lanePool, candidates } = useDraftCandidates(draft)

const pinnedLanes = ref<Record<number, string>>({})
// The player's record (standing, latest games) feeds the bracket and the comfort lines; held
// for the session, read again only when stale.
const { refresh: readRecord } = usePlayerRecord()
onMounted(() => void readRecord())
const eloBracket = useDraftEloBracket()
const { recommendation, pending: ranking, error: rankError } = useDraftRecommendation(draft, pinnedLanes, candidates, eloBracket)

/**
 * Bans are the question on our ban turn, and in the planning phase once the
 * player has declared a pick — the one the bans then protect (#1906).
 */
const banTime = computed(() => {
  const action = props.draft.myAction
  if (action?.kind === 'ban' && action.inProgress) return true
  return props.draft.timerPhase === 'PLANNING' && props.draft.myChampion !== null && !props.draft.myChampionLocked
})
const { bans, pending: banPending, error: banError } = useDraftBans(draft, lanePool, banTime, eloBracket)

const enemyLanes = computed(() => recommendation.value?.enemyLanes ?? [])
const { slots, pinned, hasCorrections, swap, reset } = useLaneAssignment(enemyLanes)
/**
 * Our lane opponent by hand (the card's header): the guess stands until the
 * player picks another enemy, which is moved onto our lane — the same pinned
 * swap as the enemy column's, so the other lanes re-solve around it.
 */
function chooseOpponent(championId: number) {
  const from = slots.value.find(slot => slot.championId === championId)?.lane
  const to = props.draft.myPosition
  if (from && to) swap(from, to as typeof from)
}
watch(pinned, value => (pinnedLanes.value = value), { deep: true })

// ─── The two teams ──────────────────────────────────────────────────────────

const { byLane, allyRows, enemyRows } = useDraftTeamRows(draft, recommendation, slots)

// ─── Whose build, and which half of the screen ──────────────────────────────

const viewed = ref<ViewedPick | null>(null)
const previewed = ref<number | null>(null)
const { subject, shownView, duel, lockedWithoutLane } = useDraftSubject(draft, enemyLanes, viewed, previewed)
const { build, pending: buildPending, error: buildError } = useDraftBuild(subject)
// The build selected for our locked pick written into the client on its own, when Settings say so (`useAutoImport`).
const importSelection = shallowRef<DraftSelection | null>(null)
const autoImport = useDraftAutoImport(draft, importSelection)
// The items this draft moves the build toward: shown over the build, and marked inside the Blitz build panel.
const { pushes: itemAdvice, build: draftBuild, buildPending: draftBuildPending } = useDraftItemAdvice(subject)

// ─── The player's own kits (#2185, #2205) ───────────────────────────────────

/** Our pick and lane, while our own build is the one on screen. */
const ownPick = computed(() => {
  const current = subject.value
  if (!current || shownView.value !== null || current.championId !== props.draft.myChampion) return null
  return { championId: current.championId, position: current.request.position }
})
const { kits, kitId, pickKit } = useDraftKits(ownPick)

/** A click reads that champion's build; a second click on it goes back. */
function view(team: 'ally' | 'enemy', championId: number) {
  const isMe = team === 'ally' && championId === props.draft.myChampion
  if (isMe) {
    // Our own card toggles our build while the pick is open; once it is
    // locked the build is already the default, and the click only comes back to it.
    const onMine = mode.value === 'build' && shownView.value === null && previewed.value === null
    viewed.value = null
    previewed.value = null
    showBuild.value = !props.draft.myChampionLocked && !onMine
    return
  }
  viewed.value = shownView.value?.championId === championId ? null : { team, championId }
}

/** Our own build, opened by hand while the pick is still open. */
const showBuild = ref(false)
// A lock, or a new hover, is a new moment in the draft: back to what it calls for.
watch(() => [props.draft.myChampion, props.draft.myChampionLocked].join(':'), () => {
  showBuild.value = false
  previewed.value = null
})

/** Bans on our ban turn, picks while ours is open, with a lane to rank for; the build otherwise. */
const mode = computed<'pick' | 'ban' | 'build'>(() => {
  if (shownView.value || previewed.value !== null || showBuild.value) return 'build'
  if (!byLane.value) return 'build'
  if (banTime.value) return 'ban'
  return !props.draft.myChampionLocked ? 'pick' : 'build'
})

const canGoBack = computed(() => shownView.value !== null || previewed.value !== null || showBuild.value)

/**
 * The one card ringed: the champion whose build and lane are on screen. It is
 * ours by default — our slot, even empty, since the picks ranked are for it —
 * and the clicked champion while its build is shown.
 */
const selectedCell = computed(() => {
  const shown = shownView.value
  if (!shown) return { ally: allyRows.value.findIndex(row => row.me), enemy: -1 }
  const rows = shown.team === 'ally' ? allyRows.value : enemyRows.value
  const index = rows.findIndex(row => row.championId === shown.championId)
  return shown.team === 'ally' ? { ally: index, enemy: -1 } : { ally: -1, enemy: index }
})

/** Its lane opponent, marked on the other side so the duel reads across the board. */
const opponentCell = computed(() => {
  const id = duel.value.opponentId
  if (id === null) return { ally: -1, enemy: -1 }
  const onAllies = shownView.value?.team === 'enemy'
  const index = (onAllies ? allyRows.value : enemyRows.value).findIndex(row => row.championId === id)
  return onAllies ? { ally: index, enemy: -1 } : { ally: -1, enemy: index }
})
function back() {
  viewed.value = null
  previewed.value = null
  showBuild.value = false
}

// ─── The damage mix (#1907) ─────────────────────────────────────────────────

// Who beats each enemy on its lane, under its card.
const enemyCounters = useEnemyCounters(draft, enemyRows, eloBracket)

// The side lists' fixed props, built once: an inline array is a new prop on every render, and the
// draft re-renders this screen on every client push.
const ALL_SIDE_GROUPS: ('favorites' | 'counters' | 'tiers' | 'jev')[] = ['favorites', 'counters', 'tiers', 'jev']
const NO_COUNTERS: EnemyCounter[] = []
const opponentCounters = computed(() => (duel.value.opponentId !== null ? enemyCounters.value.get(duel.value.opponentId) ?? NO_COUNTERS : NO_COUNTERS))

const { allyDamagePicks, enemyDamagePicks, lockedAllies } = useDraftDamagePicks(draft, allyRows, enemyRows, previewed)

// ─── Jev, in the same screen ────────────────────────────────────────────────

/** The source or Jev ranks the picks and lays the build; kept for the session. Jev only answers a click — its calls are paid. */
const withJev = useState('draft-with-jev', () => false)

/** What a pick with Jev is chosen for: our lane, its opponent — ours, not that of the build on screen —, the teams so far, the source's measured candidates. */
const jevPick = computed<PickSubject | null>(() => {
  const candidates = (recommendation.value?.candidates ?? []).filter(candidate => !candidate.thinSample).map(candidate => ({ championId: candidate.championId, score: candidate.score }))
  const position = props.draft.myPosition
  if (!candidates.length || !position) return null
  const enemies = props.draft.enemyChampions.map(championId => ({ championId, position: enemyLanes.value.find(lane => lane.championId === championId)?.position ?? null }))
  return { position, opponentId: enemies.find(enemy => enemy.position === position)?.championId ?? null, allies: lockedAllies.value.map(ally => ally.championId), enemies, candidates }
})
const jevPicks = useJevPick(jevPick)
const jevBuildSubject = computed(() => (subject.value ? { championId: subject.value.championId, request: subject.value.request } : null))
// The family Jev ranks within (the lane, the matchup, a playstyle, the one-tricks), read while Jev is on.
const jevBases = useJevBases(jevBuildSubject, withJev)
const jevBuild = useJevBuild(jevBuildSubject, jevBases.chosen)
const jevScores = computed(() => (withJev.value && jevPicks.status.value === 'ready' ? new Map(jevPicks.ranked.value.map(pick => [pick.championId, pick])) : null))

// ─── The tabs ───────────────────────────────────────────────────────────────

/** Suggestions while our pick or ban is open, Builds once there is a build to show — as Blitz tabs its card. */
const tab = ref<'suggestions' | 'builds'>('suggestions')
watch(mode, next => (tab.value = next === 'build' ? 'builds' : 'suggestions'), { immediate: true })
function openTab(next: 'suggestions' | 'builds') {
  if (next === 'builds' && mode.value !== 'build') showBuild.value = true
  if (next === 'suggestions') back()
  tab.value = next
}

const buildSubjectId = computed(() => subject.value?.championId ?? null)
const buildSubjectPos = computed(() => subject.value?.request.position ?? props.draft.myPosition ?? null)
const enemyIdsRef = computed(() => props.draft.enemyChampions)
const { winsAgainst: subjectWins, counters: subjectCounters, pending: subjectMatchupsPending } = useSubjectMatchups(
  buildSubjectId, buildSubjectPos, eloBracket, enemyIdsRef, computed(() => tab.value === 'builds'),
)

const suggestionKind = computed<'pick' | 'ban'>(() => (banTime.value ? 'ban' : 'pick'))
/** What the bans protect, on our ban turn. */
const banTarget = computed(() => (suggestionKind.value === 'ban' && bans.value ? { kind: bans.value.target, championIds: bans.value.targetChampionIds } : null))

/** The cards in the grid: the bans, Jev's picks once it answered, else the source's re-ranked by the player's weights. */
const { shownPicks, weighted } = useDraftSuggestionItems(draft, recommendation, bans, suggestionKind, { scores: jevScores, ranked: jevPicks.ranked })
const jevStatus = computed(() => (tab.value === 'builds' ? jevBuild.status.value : jevPicks.status.value))
const askJev = () => (tab.value === 'builds' ? jevBuild.ask() : jevPicks.ask())
const jevReadings = computed(() => (!withJev.value ? null : tab.value === 'builds' ? (jevBuild.enemies.value.length ? jevBuild.enemies.value : null) : jevPicks.assessment.value?.readings ?? null))
const subtitle = computed(() => {
  if (!withJev.value) return t('draft.weights.subtitle')
  if (jevPick.value && !jevPicks.canAsk.value) return t('jev.pick.nothing')
  if (jevPicks.previous.value) return t('jev.pick.previous')
  return jevStatus.value !== 'ready' ? t(jevText('draft.sugg.askJev')) : t(jevPicks.stale.value ? 'jev.card.stale' : 'draft.sugg.fromJev')
})

const suggested = computed(() => (recommendation.value?.candidates ?? []).filter(candidate => !candidate.thinSample).map(candidate => candidate.championId))

/** The draft's own build as the build view reads it: one object, rebuilt only when one of its parts changes. */
const buildDraft = computed(() => ({ build: build.value, pending: buildPending.value, error: buildError.value, opponentId: duel.value.opponentId, label: t('draft.screen.thisDraft'), request: subject.value?.request ?? null }))
/** How often our lane is won, from the build on screen when it is the duel's. */
const laneWinRate = computed(() => (build.value && build.value.championId === duel.value.championId ? build.value.lane?.winRate ?? null : null))
</script>

<template>
  <!-- Two-zone draft layout: 5v5 teams & clock along the top, full-width suggestions/builds below. -->
  <div class="relative isolate flex h-full flex-col gap-2 overflow-y-auto px-3 py-2 lg:overflow-hidden">
    <div class="pointer-events-none absolute inset-0 -z-10" aria-hidden="true">
      <ChampionArt v-if="duel.championId" :key="duel.championId" :champion-id="duel.championId" kind="splash" fade="none" position="50% 25%" :skeleton="false" class="absolute inset-0 opacity-[0.04] blur-xl transition-opacity duration-700" />
      <div class="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_35%,var(--ui-bg)_100%)]" />
    </div>

    <DraftTopStage
      :ally-rows="allyRows"
      :enemy-rows="enemyRows"
      :ally-bans="draft.allyBans"
      :enemy-bans="draft.enemyBans"
      :clock="draft"
      :label="turnLabel ?? label ?? t('draft.screen.title')"
      :selected-cell="selectedCell"
      :opponent-cell="opponentCell"
      :suggested="suggested"
      :correctable="recommendation !== null"
      :has-corrections="hasCorrections"
      :enemy-counters="enemyCounters"
      :ally-damage-picks="allyDamagePicks"
      :enemy-damage-picks="enemyDamagePicks"
      @view="view"
      @preview="previewed = $event"
      @swap="swap"
      @reset="reset"
    />

    <!-- Full-width workspace card: Suggestions 2-column inspector or full-width Builds + Matchups. -->
    <section class="surface flex min-h-0 flex-1 flex-col rounded-xl">
      <DraftCardHeader
        v-model:with-jev="withJev"
        :draft="draft"
        :tab="tab"
        :by-lane="byLane"
        :has-subject="!!subject"
        :suggestion-kind="suggestionKind"
        :jev-status="jevStatus"
        :jev-reading="tab === 'builds' ? null : jevPicks.reading.value"
        @stop="jevPicks.stop()"
        @resume="jevPicks.resume()"
        :ask-disabled="tab === 'builds' ? !jevBuildSubject : !jevPicks.canAsk.value"
        :duel="duel"
        :correctable="recommendation !== null"
        :lane-win-rate="laneWinRate"
        :auto-import="autoImport"
        @open-tab="openTab"
        @ask="askJev()"
        @choose-opponent="chooseOpponent"
      >
        <template #panels>
          <UPopover :content="{ align: 'end', sideOffset: 6 }">
            <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-panel-right" :aria-label="t('draft.panels.button')" :title="t('draft.panels.button')">
              <span class="hidden xl:inline">{{ t('draft.panels.button') }}</span>
            </UButton>
            <template #content>
              <div class="w-80 max-h-[26rem] overflow-y-auto p-3">
                <DraftSideLists
                  :groups="ALL_SIDE_GROUPS"
                  :default-open="true"
                  :position="draft.myPosition"
                  :opponent-id="duel.opponentId"
                  :opponent-counters="opponentCounters"
                  :jev-readings="jevReadings"
                  @preview="previewed = $event"
                />
              </div>
            </template>
          </UPopover>
        </template>
      </DraftCardHeader>

      <!-- Suggestions: the ranked list on the left, the highlighted pick's inspector on the right, each scrolling on its own. -->
      <div v-if="tab === 'suggestions'" class="@container flex min-h-0 flex-1 flex-col overflow-hidden p-3">
        <JevStatusAlert v-if="withJev && suggestionKind === 'pick'" class="mb-2 shrink-0" :status="jevPicks.status.value" :failure="jevPicks.failure.value" :partial="jevPicks.partial.value" @retry="jevPicks.ask()" />
        <DraftSuggestions
          v-model:my-pool="myPool"
          :mode="suggestionKind"
          :has-pool="hasPool"
          :suggestions="shownPicks"
          :target="banTarget"
          :pending="suggestionKind === 'ban' ? banPending : ranking"
          :error="suggestionKind === 'ban' ? banError : rankError"
          :position="draft.myPosition"
          :allies="lockedAllies"
          :enemies="draft.enemyChampions"
          :candidates="recommendation?.candidates ?? NO_CANDIDATES"
          :lane-opponent-confidence="recommendation?.laneOpponentConfidence ?? 1"
          :elo-bracket="eloBracket"
          :jev-scores="suggestionKind === 'pick' ? jevScores : null"
          :weighted="weighted"
          :subtitle="suggestionKind === 'pick' ? subtitle : null"
          class="min-h-0 flex-1"
          @preview="previewed = $event"
        />
      </div>

      <!-- Builds: full-width runes, spells & items, plus Wins Against / Counters for the selected champion. -->
      <div v-else class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <DraftJevBuild v-if="withJev && !lockedWithoutLane" :subject="subject" :jev="jevBuild" :bases="jevBases" @selection="importSelection = shownView === null && previewed === null ? $event : importSelection" />

        <BuildView
          v-else-if="subject"
          :kit-id="kitId"
          :champion-id="subject.championId"
          :position="subject.request.position"
          :draft="buildDraft"
          :kits="kits"
          :item-advice="itemAdvice"
          :jev-needs="jevBuild.status.value === 'ready' ? jevBuild.needs.value?.team ?? null : null"
          :draft-optionals="jevBuild.status.value === 'ready' ? jevBuild.optionals.value : null"
          compact
          class="flex-1"
          @update:kit-id="pickKit"
          @selection="importSelection = shownView === null && previewed === null ? $event : importSelection"
        >
          <template #advice>
            <DraftItemAdvice :pushes="itemAdvice" :build="draftBuild" :pending="draftBuildPending" />
          </template>
          <template #header>
            <DraftBuildHeader
              :champion-id="subject.championId"
              :position="subject.request.position"
              :can-go-back="canGoBack"
              @back="back"
            />
          </template>
        </BuildView>

        <div v-else class="flex min-h-48 flex-col items-center justify-center gap-2 text-center">
          <UIcon name="i-lucide-scroll-text" class="size-6 text-dimmed" />
          <p class="text-sm text-muted">{{ lockedWithoutLane ? t('draft.screen.noPosition') : t('draft.screen.buildEmpty') }}</p>
        </div>

        <DraftMatchupRelations
          v-if="subject"
          :champion-id="subject.championId"
          :wins-against="subjectWins"
          :counters="subjectCounters"
          :pending="subjectMatchupsPending"
          @preview="previewed = $event"
        />

        <!-- A jungler's paths under the build (op.gg), the clear to open the game on. -->
        <JunglePaths v-if="subject && subject.request.position === 'JUNGLE'" :champion-id="subject.championId" />
      </div>
    </section>
  </div>
</template>
