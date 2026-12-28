<script setup lang="ts">
import type { ChampionStaticData } from '#shared/types/static-data'
import type { TargetResult } from '~/utils/damage/types'
import DamagePills from '~/components/damage/DamagePills.vue'
import DamageTypes from './DamageTypes.vue'
import ResultDetails from './ResultDetails.vue'
import ResultLines from './ResultLines.vue'
import {
  commonReason, explanation, lostText, maxHealth, percent, resultState, tenth, timeToKillText, whole,
} from './results'
import type { Catalogue } from './scenario'

const props = defineProps<{
  result: TargetResult
  assumptions: string[]
  title: string
  catalogue: Catalogue
  statics?: ChampionStaticData | null
  spells?: number[]
}>()
const { t } = useT()
const combo = computed(() => props.result.combo)
const shared = computed(() => commonReason(props.result, props.catalogue))
const health = computed(() => maxHealth(props.result))
const split = computed(() => {
  const { total, byType } = combo.value
  return total && byType
    ? { physicalShare: byType.physical / total, magicShare: byType.magic / total, trueShare: byType.true / total }
    : null
})
const source = computed(() => ({ catalogue: props.catalogue, statics: props.statics, spells: props.spells }))
</script>

<template>
  <section class="dc-panel min-w-0 space-y-2">
    <div class="flex flex-wrap items-center gap-2">
      <h3 class="font-display font-semibold">{{ title }}</h3>
      <slot name="combo" />
      <span class="ml-auto text-sm">{{ t('dc.' + resultState(result)) }}</span>
    </div>
    <p v-if="shared" role="status" class="font-semibold">{{ shared }}</p>

    <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
      <div class="flex flex-wrap items-end gap-x-3">
        <dl>
          <dt class="text-xs">{{ t('dc.comboDamage') }}</dt>
          <dd class="font-display text-4xl leading-tight font-bold tabular-nums">{{ whole(combo.total) }}</dd>
        </dl>
        <div class="pb-1 text-sm tabular-nums">
          <p v-if="combo.healthLostPercent != null && health">
            {{ t('dc.ofHealth', { percent: percent(combo.healthLostPercent), health: whole(health) }) }}
          </p>
          <p v-if="lostText(combo)">{{ lostText(combo) }}</p>
          <p v-if="combo.coverage === 'impact'" class="font-semibold">{{ t('dc.combo') }} · {{ t('dc.impactOnly') }}</p>
          <p v-if="!shared && (combo.reason || combo.coverage !== 'impact') && explanation(combo, catalogue)">
            {{ explanation(combo, catalogue) }}
          </p>
        </div>
      </div>
      <div v-if="split" class="min-w-48 flex-1 space-y-1">
        <DamagePills :split="split" />
        <DamageTypes :split="combo.byType" amounts />
      </div>
    </div>

    <div class="flex flex-wrap items-start gap-x-4 gap-y-2 rounded-lg bg-elevated p-2 text-sm tabular-nums">
      <dl class="min-w-0 flex-1">
        <dt class="text-xs">{{ t('dc.dps') }}</dt>
        <dd class="text-lg font-semibold">{{ tenth(result.fight.dps) }}</dd>
        <dd v-if="result.fight.total != null" class="text-xs">
          {{ t('dc.damageValue', { value: whole(result.fight.total) }) }}<template v-if="result.fight.healthLostPercent != null">
            · {{ t('dc.percentLife', { percent: percent(result.fight.healthLostPercent) }) }}
          </template>
        </dd>
      </dl>
      <dl class="min-w-0 flex-1">
        <dt class="text-xs">{{ t('dc.ttk') }}</dt>
        <dd class="font-semibold">{{ timeToKillText(result.fight, catalogue) }}</dd>
      </dl>
      <slot name="window" />
      <p v-if="result.fight.coverage === 'impact'" class="w-full font-semibold">{{ t('dc.impactOnly') }}</p>
    </div>

    <ResultLines :result="result" :source="source" />
    <slot />
    <ResultDetails :result="result" :assumptions="assumptions" :catalogue="catalogue" />
  </section>
</template>
