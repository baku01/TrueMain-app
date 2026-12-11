<script setup lang="ts">
import type { ClockSync } from '~/composables/useGameClock'
import { useGameClock } from '~/composables/useGameClock'
import type { GameState, NeutralTimers } from '~/types/game'
import type { ObjectiveKey, PillStatus } from '~/utils/objective-timers'
import { SOON_SECONDS, dragonLabel, drakeIcon, drakeName, formatCountdown, objectiveIcon, pillStatus } from '~/utils/objective-timers'
import { keepIfSame } from '~/utils/stable'

/**
 * The neutral objectives' next spawns as one compact strip (#2078, redrawn by
 * #2184), icons only. A pill each for the dragon pit, the Voidgrubs, the Rift
 * Herald and Baron, side by side: the game's own minimap icon and, until it
 * spawns, an `m:ss` countdown — rose-gold within `SOON_SECONDS` — or, once it
 * stands, the icon lit with a green dot. A pill that does not matter yet (the
 * Herald before the grubs are gone, Baron before the Herald is) stays, in grey,
 * so the strip keeps the player's landmarks; a camp that will not come again
 * leaves it. Every pill is as wide as the widest countdown, so a ticking
 * countdown never moves the strip.
 *
 * Under it, the soul race: blue side's drakes on the left, red side's on the
 * right, ringed in their side's colour, meeting at the pit's next drake —
 * its element once the Rift turned to it, the Elder once a side holds the
 * soul. The line is there from the start, so the strip is as tall at 0:00 as
 * at the soul: nothing in a game changes its height.
 *
 * Only what the game shows every player: the shell derives the times from
 * the season's spawn rules and the kills the event feed announces
 * (`crates/live-client/src/timers.rs`).
 */
const props = defineProps<{ game: GameState, sync: ClockSync }>()

// An inhibitor standing again or a buff running out is a matter of the clock, which runs here between two readings.
const clock = useGameClock(() => props.sync)

const timers = computed<NeutralTimers | null>(() => props.game.objectives.timers)
const blue = computed(() => props.game.objectives.order.drakes)
const red = computed(() => props.game.objectives.chaos.drakes)
/** The pit's next drake shows between the sides once there is a race: a drake fell. */
const racing = computed(() => blue.value.length + red.value.length > 0)

const { t } = useT()
const NAMES = computed<Record<Exclude<ObjectiveKey, 'dragon'>, string>>(() => ({ grubs: t('overlay.objectives.voidgrubs'), herald: t('overlay.objectives.herald'), baron: t('overlay.objectives.baron') }))

interface Pill { key: ObjectiveKey, name: string, icon: string, status: PillStatus }
/**
 * Read against the exact clock, four times a second, but kept while it reads the same (`keepIfSame`):
 * a countdown is in whole seconds, so the strip redraws once a second, not on every tick.
 */
const pills = computed((previous?: Pill[]) => {
  const all = timers.value
  if (!all) return keepIfSame(previous, [])
  return keepIfSame(previous, (['dragon', 'grubs', 'herald', 'baron'] as const)
    .map(key => ({
      key,
      name: key === 'dragon' ? dragonLabel(all) : NAMES.value[key],
      icon: objectiveIcon(key, all),
      status: pillStatus(key, all, clock.value),
    }))
    .filter(pill => pill.status.kind !== 'done'))
})

const PILL: Record<PillStatus['kind'], string> = {
  countdown: 'bg-elevated/80 ring-white/10',
  up: 'bg-primary/15 ring-primary/50',
  waiting: 'bg-elevated/40 ring-white/[0.04]',
  done: '',
}
const soon = (status: PillStatus) => status.kind === 'countdown' && status.seconds <= SOON_SECONDS
</script>

<template>
  <div v-if="timers" class="flex flex-col gap-1">
    <ol class="flex h-6 items-center justify-center gap-1">
      <li
        v-for="pill in pills"
        :key="pill.key"
        :data-objective="pill.key"
        :data-status="pill.status.kind"
        class="flex h-6 w-16 items-center justify-center gap-1 rounded-full ring-1 ring-inset"
        :class="[PILL[pill.status.kind], pill.status.kind === 'countdown' && soon(pill.status) && 'animate-overlay-soon']"
      >
        <img
          :src="pill.icon"
          :alt="pill.name"
          class="size-4 shrink-0"
          :class="{
            'opacity-45 grayscale': pill.status.kind === 'waiting',
            'drop-shadow-[0_0_4px_var(--ui-primary)]': pill.status.kind === 'up',
          }"
          data-icon
        >
        <span
          v-if="pill.status.kind === 'countdown' || pill.status.kind === 'waiting'"
          class="text-mini leading-none tabular-nums"
          :class="pill.status.kind === 'waiting' ? 'text-dimmed' : soon(pill.status) ? 'font-bold text-primary' : 'font-medium text-muted'"
          data-countdown
        >
          {{ formatCountdown(pill.status.seconds) }}
        </span>
        <span v-else class="size-2 rounded-full bg-success shadow-[0_0_6px] shadow-success motion-safe:animate-pulse" data-up role="img" :aria-label="t('overlay.objectives.up')" />
      </li>
    </ol>
    <!-- The soul race: blue side's drakes from the left, red side's from the right, the pit's next between them. -->
    <div class="grid h-3.5 grid-cols-[1fr_auto_1fr] items-center gap-1" data-soul-race>
      <span class="flex items-center justify-end gap-0.5" data-side="blue">
        <span class="h-px flex-1 bg-linear-to-r from-transparent to-ally/50" />
        <img v-for="(element, index) in blue" :key="index" :src="drakeIcon(element)" :alt="drakeName(element).toLowerCase()" class="size-3.5 rounded-full ring-1 ring-ally/70">
      </span>
      <span class="flex size-3.5 items-center justify-center">
        <img v-if="racing" :src="objectiveIcon('dragon', timers)" :alt="dragonLabel(timers)" class="size-3.5" data-next>
        <span v-else class="size-1 rounded-full bg-accented" />
      </span>
      <span class="flex items-center gap-0.5" data-side="red">
        <img v-for="(element, index) in red" :key="index" :src="drakeIcon(element)" :alt="drakeName(element).toLowerCase()" class="size-3.5 rounded-full ring-1 ring-enemy/70">
        <span class="h-px flex-1 bg-linear-to-r from-enemy/50 to-transparent" />
      </span>
    </div>
  </div>
  <p v-else class="flex items-center gap-1.5 text-mini leading-snug text-muted">
    <AppMark class="size-3 shrink-0" />
    {{ t('overlay.objectives.standardRules') }}
  </p>
</template>
