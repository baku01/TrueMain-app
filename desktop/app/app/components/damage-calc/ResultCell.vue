<script setup lang="ts">
import type { DamageLine } from '~/utils/damage/types'
import DamageBar from './DamageBar.vue'
import DamageTypes from './DamageTypes.vue'
import { explanation, killText, lostText, percent, whole } from './results'
import type { Catalogue } from './scenario'

/** One side's figure for one line of the comparison. */
const props = defineProps<{ line?: DamageLine, max: number, catalogue: Catalogue, big?: boolean }>()
const { t } = useT()
const dealt = computed(() => !!props.line && props.line.total != null
  && props.line.state !== 'noDamage' && props.line.state !== 'unlearned')
const note = computed(() => props.line ? explanation(props.line, props.catalogue) : t('dc.none'))
</script>

<template>
  <div class="space-y-1">
    <template v-if="dealt">
      <p class="tabular-nums">
        <strong :class="big ? 'font-display text-3xl font-bold' : 'text-base'">{{ whole(line!.total) }}</strong>
        <span v-if="line!.healthLostPercent != null" class="ml-1 text-xs">
          {{ t('dc.percentLife', { percent: percent(line!.healthLostPercent) }) }}
        </span>
      </p>
      <DamageBar :split="line!.byType" :max="max" />
      <DamageTypes :split="line!.byType" />
      <p v-if="lostText(line!)" class="text-xs">{{ lostText(line!) }}</p>
      <p v-if="killText(line!, catalogue)" class="text-xs font-semibold">{{ killText(line!, catalogue) }}</p>
    </template>
    <p v-if="note" class="text-xs">{{ note }}</p>
  </div>
</template>
