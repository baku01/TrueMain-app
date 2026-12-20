<script setup lang="ts">
import { jevKeyStatus } from '~/utils/jev'
import type { CompositionBuildRequest } from '~/types/build'

/**
 * The Jev matchup page's recommendation (`useJevBuild`), on a click: first
 * what it is built against — the enemy team's needs and Jev's reading of each
 * kit — then the recommended and the most played build, each a path of steps,
 * and every option of the step opened (`JevBuildBody`). The family Jev ranks
 * within is the player's to choose first (`JevBaseSelect`, `useJevBases`).
 */
const props = defineProps<{
  championId: number
  request: CompositionBuildRequest
}>()
const { t } = useT()
onMounted(() => { void jevKeyStatus().catch(() => {}) })
const { loadChampion } = useStaticData()
const subject = computed(() => ({ championId: props.championId, request: props.request }))
const bases = useJevBases(subject, ref(true))
const { offered, selected, pending } = bases
const { status, failure, partial, stale, ranked, needs, enemies, jevBuild, standardBuild, optionals, elapsedMs, answered, ask } = useJevBuild(subject, bases.chosen)

watch(() => props.championId, id => void loadChampion(id).catch(() => {}), { immediate: true })

</script>

<template>
  <section class="flex flex-col gap-4">
    <header class="surface flex flex-wrap items-center gap-3 rounded-xl p-4">
      <UIcon name="i-tabler-chess-knight" class="size-5 text-primary" />
      <div class="min-w-0 flex-1">
        <h2 class="text-sm font-semibold text-highlighted">{{ t('jev.card.title') }}</h2>
        <p class="text-xs text-muted">{{ t(jevText('jev.card.description')) }}</p>
      </div>
      <span v-if="status === 'ready' && elapsedMs !== null" class="text-xs tabular-nums text-dimmed">{{ t('jev.card.elapsed', { ms: elapsedMs }) }}</span>
      <UButton icon="i-tabler-chess-knight" :label="status === 'ready' ? t('jev.card.again') : t('jev.card.ask')" :loading="status === 'loading'" size="sm" @click="ask()" />
    </header>

    <JevBaseSelect v-model="selected" :offered="offered" :pending="pending" :answered="status === 'ready' ? answered : null" class="px-1" @ask="ask()" />

    <JevStatusAlert :status="status" :failure="failure" :partial="partial" @retry="ask()" />
    <UAlert v-if="status === 'noOptions'" color="neutral" variant="subtle" icon="i-lucide-circle-alert" :title="t('jev.card.noOptions')" />
    <UAlert
      v-if="status === 'ready' && stale"
      color="neutral"
      variant="subtle"
      icon="i-lucide-history"
      :title="t('jev.card.stale')"
      :description="t('jev.card.staleHint')"
      :actions="[{ label: t('jev.card.again'), color: 'primary', variant: 'soft', onClick: () => ask() }]"
      data-jev-stale
    />

    <div v-if="status === 'loading'" class="flex flex-col gap-3">
      <USkeleton class="h-80 rounded-2xl" />
    </div>

    <template v-else-if="status === 'ready'">
      <JevBuildBody :champion-id="championId" :position="request.position" :ranked="ranked" :needs="needs" :enemies="enemies" :jev-build="jevBuild" :standard-build="standardBuild" :base="answered" :optionals="optionals" />
    </template>
  </section>
</template>
