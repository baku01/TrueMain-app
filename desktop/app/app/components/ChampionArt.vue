<script setup lang="ts">
import { loadingOfAlias, splashOfAlias, splashOfSkin, tileOfAlias } from '~/composables/useChampionStatics'

/**
 * Champion art as a background: fills its positioned parent and carries the
 * scrim the text needs. Either a champion id (resolved through Data Dragon), a
 * skin id (a player's chosen profile background, `championId * 1000 + skin`),
 * or an alias (for the screens that have no champion of their own).
 *
 * The art is drawn as soon as it decodes, with **no fade in**. Two attempts at
 * one were reverted for the same reason: both started the image at opacity 0
 * and waited for something to reveal it — first the `load` event, then a CSS
 * animation. In the packaged app neither reached art inserted after the first
 * image, and WKWebView left every later splash invisible for good while a
 * browser showed all of them. A picture that is either there or not cannot
 * fail that way, and a pick landing is abrupt in champion select anyway. The
 * skeleton is the picture's own background (`img-skeleton`), so it needs no
 * event either: the decoded splash simply covers it.
 */
const props = withDefaults(defineProps<{
  championId?: number | null
  alias?: string | null
  skinId?: number | null
  /** `tile` for a band much wider than tall: the face-centred square, where a splash would show a strip without the face. */
  kind?: 'splash' | 'loading' | 'tile'
  /** Which fade to lay over the art — see main.css. */
  fade?: 'x' | 'y' | 'vignette' | 'none'
  /** CSS object-position. Splashes keep their subject right of centre. */
  position?: string
  /**
   * The pulsing skeleton under the art. Off for art far behind a blur, where
   * it cannot be seen and every frame of its pulse would be blurred again.
   */
  skeleton?: boolean
  /** `lazy` where the art repeats down a scrolling list, so the cards below the fold wait for it. */
  loading?: 'eager' | 'lazy'
}>(), { championId: null, alias: null, skinId: null, kind: 'splash', fade: 'x', position: '70% 20%', skeleton: true, loading: 'eager' })

const { aliasOf } = useChampionStatics()

const source = computed(() => {
  if (props.skinId) {
    const alias = aliasOf(Math.floor(props.skinId / 1000))
    return alias ? splashOfSkin(alias, props.skinId % 1000) : null
  }
  const alias = props.alias ?? (props.championId ? aliasOf(props.championId) : null)
  if (!alias) return null
  if (props.kind === 'loading') return loadingOfAlias(alias)
  if (props.kind === 'tile') return tileOfAlias(alias)
  return splashOfAlias(alias)
})

const scrim = computed(() => ({
  'x': 'art-fade-x',
  'y': 'art-fade-y',
  'vignette': 'art-vignette',
  'none': '',
}[props.fade]))
</script>

<template>
  <div class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
    <img
      v-if="source"
      :key="source"
      :src="source"
      alt=""
      class="size-full object-cover"
      :class="{ 'img-skeleton': skeleton }"
      :style="{ objectPosition: position }"
      :loading="loading"
      decoding="async"
    >
    <div v-if="scrim" class="absolute inset-0" :class="scrim" />
  </div>
</template>
