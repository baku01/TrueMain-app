<script setup lang="ts">
import type { JevKeyStatus, JevProvider } from '~/utils/jev'
import { jevKeyStatus, removeJevLocal, setJevKey, setJevProvider } from '~/utils/jev'

/**
 * Who answers Jev's questions: TypeSafe's API, with the player's key — saved
 * in the shell, out of the webview's reach (`jev.rs`), only its last four
 * characters shown again — or the Local mode (`jev_local.rs`), which asks no
 * one: picks are ordered by statistics, and Teacher, downloaded on the first
 * build asked, orders the purchases on this computer. It is deleted here.
 */
const { t } = useT()
const status = ref<JevKeyStatus | null>(null)
const draft = ref('')
const busy = ref(false)
const failed = ref(false)
const confirmingRemove = ref(false)
const desktop = insideTauri()

const localError = ref<string | null>(null)
const confirmingDelete = ref(false)

onMounted(async () => {
  status.value = await jevKeyStatus().catch(() => null)
})

const provider = computed<JevProvider>(() => status.value?.provider ?? 'typesafe')
const local = computed(() => status.value?.local ?? null)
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

      <div v-if="local.teacherInstalled" class="flex flex-wrap items-center gap-2">
        <p class="flex items-center gap-2 text-sm text-default">
          <UIcon name="i-lucide-circle-check" class="size-4 text-success" />
          {{ t('jev.settings.teacherReady') }}
        </p>
        <span class="flex-1" />
        <template v-if="confirmingDelete">
          <UButton :label="t('jev.settings.confirmRemove')" color="error" variant="soft" size="sm" :loading="busy" @click="deleteModel()" />
          <UButton :label="t('common.cancel')" color="neutral" variant="ghost" size="sm" :disabled="busy" @click="confirmingDelete = false" />
        </template>
        <UButton v-else :label="t('jev.settings.localRemove')" color="neutral" variant="soft" size="sm" :disabled="busy" @click="confirmingDelete = true" />
      </div>
      <p v-if="localError" class="text-sm text-error">{{ t('jev.settings.localFailed', { message: localError }) }}</p>
    </template>
  </section>
</template>
