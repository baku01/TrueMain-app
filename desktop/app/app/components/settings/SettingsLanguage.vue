<script setup lang="ts">
import { LOCALES } from '#common/utils/i18n'

/**
 * The app's language, the same choice as the top bar's (`LanguageSwitcher`),
 * here where the player looks for it. The change reloads the window.
 */
const { locale, t } = useLocale()
const current = computed(() => LOCALES.find(option => option.code === locale.value)?.label ?? locale.value)
</script>

<template>
  <section class="space-y-4 surface rounded-xl p-5" data-language>
    <header class="space-y-1">
      <div class="flex items-center gap-2">
        <UIcon name="i-lucide-languages" class="size-5 text-primary" />
        <h3 class="text-sm font-semibold text-highlighted">{{ t('language.label') }}</h3>
      </div>
      <p class="text-xs text-muted">{{ t('settings.language.description') }}</p>
    </header>
    <div class="flex items-center gap-3 rounded-lg bg-accented/30 px-3 py-2">
      <span class="min-w-0 flex-1 truncate text-sm font-medium text-highlighted">{{ current }}</span>
      <LanguageSwitcher />
    </div>
  </section>
</template>
