<script setup lang="ts">
import type { DamageAttacker, InitialEffect } from '~/utils/damage/types'
import { getActiveLocale } from '#common/utils/i18n'
import { hasLegacyDefault, optionName, startingOptions, updateEffect, type Owner, type StartingOption } from './starting'
import NumberField from './NumberField.vue'

const props = defineProps<{ attacker: DamageAttacker, owner: Owner, context: string }>()
const effects = defineModel<InitialEffect[]>()
const { t } = useT()
const locale = getActiveLocale()
const fields = computed(() => startingOptions(props.attacker, props.owner).map(option => {
  const effect = effects.value?.find(entry => entry.key === option.key)
  return {
    option, label: optionName(option, locale), stacks: effect?.stacks ?? 0, remaining: effect?.remaining ?? 0,
    legacy: hasLegacyDefault(props.attacker, option),
  }
}))

function set(option: StartingOption, stacks = 0, remaining?: number) {
  effects.value = updateEffect(effects.value, option, stacks, remaining)
}
</script>

<template>
  <fieldset v-if="fields.length" class="min-w-0 space-y-2 text-sm">
    <legend class="font-semibold">{{ t(owner === 'target' ? 'dc.initialMarks' : 'dc.initial') }} · {{ context }}</legend>
    <div v-for="{ option, label, stacks, remaining, legacy } in fields" :key="option.key" class="rounded-lg bg-elevated p-2">
      <p class="font-medium">{{ label }}</p>
      <p v-if="legacy">{{ t('dc.legacyPreset') }}</p>
      <div v-else class="dc-fields mt-1">
        <NumberField
          :label="t('dc.initialStacks', { max: option.max })" :context="label + ' · ' + context"
          :max="option.max" :model-value="stacks" @update:model-value="set(option, $event, remaining)"
        />
        <NumberField
          v-if="option.seconds && stacks" :label="t('dc.remaining', { max: option.seconds.toLocaleString(locale) })"
          :context="label + ' · ' + context" :model-value="remaining" :max="option.seconds" :invalid="!remaining" step="any"
          @update:model-value="set(option, stacks, $event)"
        />
      </div>
      <p v-if="option.seconds && stacks && !remaining" class="mt-1">{{ t('dc.enterTime') }}</p>
    </div>
  </fieldset>
</template>
