<script setup lang="ts">
import type { ChampionStaticData } from '#shared/types/static-data'
import type { DamageAttacker, TargetResult } from '~/utils/damage/types'
import DamagePills from '~/components/damage/DamagePills.vue'
import DamageTypes from './DamageTypes.vue'
import ResultDetails from './ResultDetails.vue'
import ResultLines from './ResultLines.vue'
import { reasonText } from './reasons'
import {
  commonReason, explanation, killText, leftOutText, lostText, maxHealth, percent, resultState, tenth, timeToKillText, whole,
} from './results'
import type { Catalogue } from './scenario'

const props = defineProps<{
  result: TargetResult
  attacker?: DamageAttacker
  assumptions: string[]
  title: string
  catalogue: Catalogue
  statics?: ChampionStaticData | null
  spells?: number[]
  /** The rotation follows the user's own order, not the suggested one. */
  customOrder?: boolean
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
const rotation = computed(() => props.result.rotation)
// A refused rotation says why on one line and leaves the rest of the panel alone.
const refused = computed(() => {
  const line = rotation.value
  return line?.state === 'unsupported' && line.reason ? reasonText(line.reason, props.catalogue) : ''
})
const source = computed(() => ({ catalogue: props.catalogue, statics: props.statics, spells: props.spells, attacker: props.attacker }))
// Abilities first: it is the number the attack-only one is read against.
const fights = computed(() => {
  const played = refused.value ? undefined : rotation.value
  return [
    ...played
      ? [{ fight: played, dps: 'dc.rotationDps', ttk: 'dc.rotationTtk', from: 'dc.fromFirstAction', note: leftOutText(played, source.value) }]
      : [],
    { fight: props.result.fight, dps: 'dc.dps', ttk: 'dc.ttk', from: 'dc.fromFirstHit', note: '' },
  ]
})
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
          <p v-if="killText(combo, catalogue)" class="font-semibold">{{ killText(combo, catalogue) }}</p>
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

    <div class="space-y-2 rounded-lg bg-elevated p-2 text-sm tabular-nums">
      <div class="flex flex-wrap items-start gap-x-4 gap-y-2">
        <dl v-for="side in fights" :key="side.dps" class="min-w-36 flex-1">
          <dt class="text-xs">{{ t(side.dps) }}</dt>
          <dd class="text-lg font-semibold">{{ tenth(side.fight.dps) }}</dd>
          <dd v-if="side.note" role="status" class="text-xs font-semibold">{{ side.note }}</dd>
          <dd v-if="side.fight.total != null" class="text-xs">
            {{ t('dc.damageValue', { value: whole(side.fight.total) }) }}<template v-if="side.fight.healthLostPercent != null">
              · {{ t('dc.percentLife', { percent: percent(side.fight.healthLostPercent) }) }}
            </template>
          </dd>
          <dt class="mt-1 text-xs">{{ t(side.ttk) }}</dt>
          <dd class="font-semibold">
            {{ timeToKillText(side.fight, catalogue) }}
            <span v-if="side.fight.timeToKill != null" class="text-xs font-normal">{{ t(side.from) }}</span>
          </dd>
          <dd v-if="side.fight.coverage === 'impact'" class="text-xs font-semibold">{{ t('dc.impactOnly') }}</dd>
        </dl>
        <slot name="window" />
      </div>
      <div v-if="refused" class="flex flex-wrap items-center gap-2">
        <p role="status" class="font-semibold">{{ t('dc.rotationRefused', { reason: refused }) }}</p>
        <slot name="rotation" />
      </div>
      <template v-else-if="rotation">
        <!-- Without the build's regeneration the mana left is only a floor. -->
        <p v-if="rotation.mana?.spent">
          {{ t(rotation.assumptions.includes('regenUnknown') ? 'dc.manaFlowAtLeast' : 'dc.manaFlow', {
            start: whole(rotation.mana.start), spent: whole(rotation.mana.spent), end: whole(rotation.mana.end),
          }) }}
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-xs">
            {{ t(customOrder ? 'dc.yourOrder' : 'dc.suggestedOrder') }}<template v-if="!customOrder">
              · {{ reasonText('rotationOrder', catalogue) }}
            </template>
          </span>
          <slot name="rotation" />
        </div>
      </template>
    </div>

    <ResultLines :result="result" :source="source" />
    <slot />
    <ResultDetails :result="result" :assumptions="assumptions" :catalogue="catalogue" />
  </section>
</template>
