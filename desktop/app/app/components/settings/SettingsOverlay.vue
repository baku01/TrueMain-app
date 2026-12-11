<script setup lang="ts">
/** The overlay's settings live on its own page (`pages/overlay`): a way there. */
const { t } = useT()
</script>

<template>
  <section class="flex flex-wrap items-center gap-4 surface rounded-xl p-5" data-overlay-link>
    <header class="min-w-0 flex-1 space-y-1">
      <div class="flex items-center gap-2">
        <UIcon name="i-tabler-eye" class="size-5 text-primary" />
        <h3 class="text-sm font-semibold text-highlighted">{{ t('overlay.title') }}</h3>
      </div>
      <p class="text-xs text-muted">{{ t('overlay.description') }}</p>
    </header>
    <UButton to="/overlay" :label="t('settings.overlay.open')" trailing-icon="i-lucide-arrow-right" size="sm" color="neutral" variant="soft" />
  </section>
</template>
