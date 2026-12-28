<script setup lang="ts">
import type { JevKeyStatus, JevLocalProgress, JevProvider } from '~/utils/jev'
import { downloadJevLocal, followJevLocal, jevKeyStatus, removeJevLocal, setJevKey, setJevProvider } from '~/utils/jev'

/**
 * Who answers Jev's questions: TypeSafe's API, with the player's key — saved
 * in the shell, out of the webview's reach (`jev.rs`), only its last four
 * characters shown again — or OpenJev Verdict run on this computer
 * (`jev_local.rs`), downloaded here on a click and deleted the same way.
 */
const { t } = useT()
const status = ref<JevKeyStatus | null>(null)
const draft = ref('')
const busy = ref(false)
const failed = ref(false)
const confirmingRemove = ref(false)
const desktop = insideTauri()

const progress = ref<JevLocalProgress | null>(null)
const localError = ref<string | null>(null)
const confirmingDelete = ref(false)

onMounted(async () => {
  status.value = await jevKeyStatus().catch(() => null)
  if (status.value?.local?.downloading) await follow()
})

// A download started before this page opened (Settings left and opened again):
// its progress followed, its end seen by reading the status until it says so.
let unfollow: (() => void) | null = null
let watching: ReturnType<typeof setInterval> | null = null
function stopFollowing() {
  unfollow?.()
  unfollow = null
  if (watching) clearInterval(watching)
  watching = null
}
async function follow() {
  progress.value = { received: 0, total: status.value?.local?.totalBytes ?? 0 }
  unfollow = await followJevLocal((next) => { progress.value = next })
  watching = setInterval(async () => {
    const next = await jevKeyStatus().catch(() => null)
    if (next?.local?.downloading) return
    stopFollowing()
    progress.value = null
    if (next) status.value = next
  }, 2000)
}
onBeforeUnmount(stopFollowing)

const provider = computed<JevProvider>(() => status.value?.provider ?? 'typesafe')
const local = computed(() => status.value?.local ?? null)
const downloading = computed(() => progress.value !== null || !!local.value?.downloading)

const megabytes = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`
const percent = computed(() => (progress.value?.total ? Math.min(100, Math.round((progress.value.received / progress.value.total) * 100)) : 0))

async function save(key: string | null) {
  busy.value = true
  failed.value = false
  try {
    status.value = await setJevKey(key)
    draft.value = ''
    confirmingRemove.value = false
  }
  catch {
    failed.value = true
  }
  finally {
    busy.value = false
  }
}

async function choose(next: JevProvider) {
  if (next === status.value?.provider || !desktop) return
  busy.value = true
  try {
    status.value = await setJevProvider(next)
  }
  finally {
    busy.value = false
  }
}

async function download() {
  localError.value = null
  progress.value = { received: 0, total: local.value?.totalBytes ?? 0 }
  try {
    await downloadJevLocal((next) => { progress.value = next })
  }
  catch (error) {
    localError.value = error instanceof Error ? error.message : String(error)
  }
  finally {
    progress.value = null
    status.value = await jevKeyStatus().catch(() => status.value)
  }
}

async function deleteModel() {
  busy.value = true
  localError.value = null
  try {
    await removeJevLocal()
    confirmingDelete.value = false
  }
  catch (error) {
    localError.value = error instanceof Error ? error.message : String(error)
  }
  finally {
    busy.value = false
    status.value = await jevKeyStatus().catch(() => status.value)
  }
}
</script>

<template>
  <section class="space-y-4 surface rounded-xl p-5">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-2">
        <UIcon name="i-tabler-chess-knight" class="size-5 text-primary" />
        <h3 class="text-sm font-semibold text-highlighted">{{ t('jev.settings.title') }}</h3>
      </div>
      <div class="flex items-center gap-1 rounded-lg bg-elevated/60 p-0.5" role="radiogroup" :aria-label="t('jev.settings.provider')">
        <button
          v-for="option in (['typesafe', 'local'] as const)"
          :key="option"
          type="button"
          role="radio"
          :aria-checked="provider === option"
          :disabled="busy || (option === 'local' && !desktop)"
          class="rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50"
          :class="provider === option ? 'bg-default text-highlighted shadow-sm' : 'text-muted hover:text-default'"
          @click="choose(option)"
        >
          {{ t(option === 'local' ? 'jev.settings.local' : 'jev.settings.typesafe') }}
        </button>
      </div>
    </header>

    <template v-if="provider === 'typesafe'">
      <p class="text-sm text-muted">{{ t('jev.settings.description') }}</p>
      <p v-if="!desktop" class="text-xs text-dimmed">{{ t('jev.settings.desktopOnly') }}</p>

      <p v-if="status?.set" class="flex items-center gap-2 text-sm text-default">
        <UIcon name="i-lucide-key-round" class="size-4 text-primary" />
        {{ t('jev.settings.saved', { hint: status.hint ?? '' }) }}
      </p>

      <form class="flex flex-wrap items-center gap-2" @submit.prevent="save(draft)">
        <UInput
          v-model="draft"
          type="password"
          autocomplete="off"
          :placeholder="status?.set ? t('jev.settings.replace') : t('jev.settings.placeholder')"
          class="min-w-64 flex-1"
          :aria-label="t('jev.settings.title')"
        />
        <UButton type="submit" :label="t('jev.settings.save')" :disabled="!draft.trim() || busy" :loading="busy" size="sm" />
        <template v-if="status?.set">
          <template v-if="confirmingRemove">
            <UButton :label="t('jev.settings.confirmRemove')" color="error" variant="soft" size="sm" :loading="busy" @click="save(null)" />
            <UButton :label="t('common.cancel')" color="neutral" variant="ghost" size="sm" :disabled="busy" @click="confirmingRemove = false" />
          </template>
          <UButton v-else :label="t('jev.settings.remove')" color="neutral" variant="soft" size="sm" :disabled="busy" @click="confirmingRemove = true" />
        </template>
      </form>
      <p v-if="failed" class="text-sm text-error">{{ t('jev.settings.failed') }}</p>
    </template>

    <template v-else-if="local">
      <p class="text-sm text-muted">{{ t('jev.settings.localDescription') }}</p>
      <p class="text-xs text-dimmed">{{ t('jev.settings.localModel', { model: local.model }) }}</p>
      <p class="text-xs text-dimmed">{{ t('jev.settings.localSpeed') }}</p>

      <div v-if="downloading" class="space-y-1.5">
        <UProgress :model-value="percent" size="sm" />
        <p class="text-xs tabular-nums text-muted">
          {{ t('jev.settings.downloading', { done: megabytes(progress?.received ?? 0), total: megabytes(progress?.total || local.totalBytes) }) }}
        </p>
      </div>

      <div v-else class="flex flex-wrap items-center gap-2">
        <p v-if="local.teacherInstalled" class="text-sm text-default">{{ t('jev.settings.teacherReady') }}</p>
        <UButton v-if="!local.installed" icon="i-lucide-download" :label="t('jev.settings.download', { size: megabytes(local.totalBytes) })" size="sm" :disabled="busy" @click="download()" />
        <template v-if="local.installed || local.teacherInstalled">
          <p v-if="local.installed" class="flex items-center gap-2 text-sm text-default">
            <UIcon name="i-lucide-circle-check" class="size-4 text-success" />
            {{ t('jev.settings.localReady') }}
          </p>
          <span class="flex-1" />
          <template v-if="confirmingDelete">
            <UButton :label="t('jev.settings.confirmRemove')" color="error" variant="soft" size="sm" :loading="busy" @click="deleteModel()" />
            <UButton :label="t('common.cancel')" color="neutral" variant="ghost" size="sm" :disabled="busy" @click="confirmingDelete = false" />
          </template>
          <UButton v-else :label="t('jev.settings.localRemove')" color="neutral" variant="soft" size="sm" :disabled="busy" @click="confirmingDelete = true" />
        </template>
        <template v-else>
          <!-- What a download cut short left on disk: deletable without finishing it. -->
          <UButton v-if="local.leftoverBytes" :label="t('jev.settings.localLeftover', { size: megabytes(local.leftoverBytes) })" color="neutral" variant="ghost" size="sm" :disabled="busy" :loading="busy" @click="deleteModel()" />
        </template>
      </div>
      <p v-if="localError" class="text-sm text-error">{{ t('jev.settings.localFailed', { message: localError }) }}</p>
    </template>
  </section>
</template>
