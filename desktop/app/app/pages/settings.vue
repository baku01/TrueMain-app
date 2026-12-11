<script setup lang="ts">
/**
 * Settings, in sections: General (the language, the theme, the app at login
 * and in the tray, the window's drawing), Data (where the numbers come from
 * and which patch), Champion select (the automatic import, accepting a found
 * match), the overlay (its own page) and Integrations (the phone, Jev). The
 * app reads players by Riot ID through Blitz (the Player page), so there is no
 * Riot API key to keep here.
 */
const { t } = useT()
</script>

<template>
  <SharedPage :eyebrow="t('settings.eyebrow')" :title="t('settings.title')">
    <div class="mx-auto tm-narrow space-y-8 p-6">
      <PageHeader :eyebrow="t('settings.eyebrow')" :title="t('settings.title')" />
      <section class="space-y-3" aria-labelledby="settings-general">
        <h2 id="settings-general" class="px-1 stat-label">{{ t('settings.group.general') }}</h2>
        <SettingsLanguage />
        <SettingsTheme />
        <SettingsStartup />
        <SettingsGraphics />
      </section>
      <section class="space-y-3" aria-labelledby="settings-data">
        <h2 id="settings-data" class="px-1 stat-label">{{ t('settings.group.data') }}</h2>
        <SettingsDataSource />
        <SettingsDataWindow />
      </section>
      <section class="space-y-3" aria-labelledby="settings-champ-select">
        <h2 id="settings-champ-select" class="px-1 stat-label">{{ t('settings.group.champSelect') }}</h2>
        <SettingsAutoImport />
        <SettingsAutoAccept />
      </section>
      <section class="space-y-3" aria-labelledby="settings-overlay">
        <h2 id="settings-overlay" class="px-1 stat-label">{{ t('settings.group.overlay') }}</h2>
        <SettingsOverlay />
      </section>
      <section class="space-y-3" aria-labelledby="settings-integrations">
        <h2 id="settings-integrations" class="px-1 stat-label">{{ t('settings.group.integrations') }}</h2>
        <SettingsPhoneLink />
        <SettingsJev />
      </section>
      <!-- Riot's legal notice: here, once, rather than at every page's foot. -->
      <RiotDisclaimer compact class="pt-2 text-center" />
    </div>
  </SharedPage>
</template>
