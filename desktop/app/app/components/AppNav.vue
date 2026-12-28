<script setup lang="ts">
import { NAV_FOOT, NAV_GROUPS, navMatches, railDestination } from '~/utils/nav'
import type { NavEntry } from '~/utils/nav'

/**
 * The app's navigation, a rail down the left as the genre's apps have it
 * (OP.GG Desktop, Blitz, Mobalytics), its tree in `utils/nav.ts`: the live
 * tools first — champion select, the running game, the overlay —, then the
 * player's own pages, the champions, builds and guides, and the reference
 * pages; at the foot, settings. The gameflow phase still opens the live pages
 * on its own (`app.vue`); the rail is how the player gets everywhere else.
 *
 * The rail shows each section's icon and name; folded (the button at its
 * foot, kept across launches, or a window under 1280px) it keeps the icons,
 * each naming itself in a tooltip. The active section is lit by a bar on its
 * left edge. A live state is a dot on the icon, its word in the accessible name.
 */
const route = useRoute()
const { t } = useLocale()
const { screen } = useLcuState()

interface Tab {
  label: string
  icon: string
  to: string
  active: boolean
  /** The dot on the icon while the section's state is live, and the word it stands for. */
  lit?: { dot: string, label: string }
}

const live = computed(() => ({ dot: 'bg-primary', label: t('badge.live') }))

/** The list pages carry their filters to each other. */
const LIST_PAGES = new Set(['/champions', '/tierlist'])
const listQuery = computed(() => {
  if (![...LIST_PAGES].some(page => navMatches(route.path, page))) return ''
  const keep = ['position', 'elo', 'patch', 'truemainsOnly', 'championId']
  const params = new URLSearchParams()
  for (const key of keep) {
    const value = route.query[key]
    if (typeof value === 'string' && value) params.set(key, value)
  }
  const qs = params.toString()
  return qs ? `?${qs}` : ''
})

const sectionPath = computed(() => railDestination(route.path))

function toTab(entry: NavEntry): Tab {
  const base = { label: t(entry.label), icon: entry.icon }
  switch (entry.to) {
    // Lit while the client is in champion select, wherever the player is; the
    // rest of the time the page is a draft to play by hand. A queue with no
    // champion select (Swiftplay) picks in its lobby, so there it is the lobby builds.
    case '/draft':
      return screen.value === 'lobby'
        ? { ...base, to: '/lobby', active: navMatches(sectionPath.value, '/draft'), lit: live.value }
        : { ...base, to: '/draft', active: navMatches(sectionPath.value, '/draft'), lit: screen.value === 'draft' ? live.value : undefined }
    // Lit while a game runs, wherever the player is.
    case '/game':
      return { ...base, to: '/game', active: navMatches(route.path, '/game'), lit: screen.value === 'in-game' ? live.value : undefined }
    // The overlay's panels (`/overlay/[panel]`) are windows of their own, not this page.
    case '/overlay':
      return { ...base, to: '/overlay', active: route.path === '/overlay' }
    default:
      return { ...base, to: LIST_PAGES.has(entry.to) ? `${entry.to}${listQuery.value}` : entry.to, active: navMatches(sectionPath.value, entry.to) }
  }
}

const groups = computed(() => NAV_GROUPS.map(group => ({ label: t(group.label), tabs: group.entries.map(toTab) })))
const foot = computed(() => NAV_FOOT.map(toTab))

// Folded by the player (kept), or by a window too narrow for the names.
// The app launches at 1180px (`tauri.conf.json`), so auto-collapse only kicks
// in below 1024px — and the toggle stays reachable even when narrow.
const FOLDED_KEY = 'truemain-rail-folded'
const folded = ref(localStorage.getItem(FOLDED_KEY) === '1')
watch(folded, value => localStorage.setItem(FOLDED_KEY, value ? '1' : '0'))
const narrowQuery = window.matchMedia('(max-width: 1023px)')
const narrow = ref(narrowQuery.matches)
const expandedWhileNarrow = ref(false)
const onWidth = (event: MediaQueryListEvent) => {
  narrow.value = event.matches
  if (!event.matches) expandedWhileNarrow.value = false
}
narrowQuery.addEventListener('change', onWidth)
onScopeDispose(() => narrowQuery.removeEventListener('change', onWidth))
const compact = computed(() => (narrow.value ? !expandedWhileNarrow.value : folded.value))
function toggleCompact() {
  if (narrow.value) expandedWhileNarrow.value = !expandedWhileNarrow.value
  else folded.value = !folded.value
}
</script>

<template>
  <!-- The fold snaps: a width transition would lay the page beside it out again on every frame. -->
  <nav class="flex flex-col border-r border-default bg-muted/70" :class="compact ? 'w-14' : 'w-52'" :aria-label="t('nav.truemain')">
    <div class="min-h-0 flex-1 space-y-3 overflow-y-auto px-2 py-3 [scrollbar-width:none] [@media(max-height:740px)]:space-y-1.5 [@media(max-height:740px)]:py-2">
      <section v-for="(group, index) in groups" :key="index" :aria-label="group.label">
        <h2 v-if="!compact" class="truncate px-2.5 pb-1 stat-label">{{ group.label }}</h2>
        <hr v-else-if="index > 0" class="mx-2 mb-2 border-default">
        <ul class="space-y-0.5">
          <li v-for="tab in group.tabs" :key="tab.to">
            <AppNavItem :tab="tab" :compact="compact" />
          </li>
        </ul>
      </section>
    </div>
    <div class="space-y-0.5 border-t border-default px-2 py-2">
      <AppNavItem v-for="tab in foot" :key="tab.to" :tab="tab" :compact="compact" />
      <button
        type="button"
        class="rail-item w-full"
        :aria-label="compact ? t('nav.expand') : t('nav.collapse')"
        :title="compact ? t('nav.expand') : t('nav.collapse')"
        @click="toggleCompact"
      >
        <UIcon :name="compact ? 'i-lucide-panel-left-open' : 'i-lucide-panel-left-close'" class="size-[18px] shrink-0" />
        <span v-if="!compact" class="truncate">{{ t('nav.collapse') }}</span>
      </button>
    </div>
  </nav>
</template>
