<script setup lang="ts">
import type { ActionKey, Conditions, DamageAttacker } from '~/utils/damage/types'
import { initialOptions } from '~/utils/damage'
import { championField, choices, conditionLabel } from './conditions'
import { legacyKey } from './starting'
import { formNames } from './forms'
import NumberField from './NumberField.vue'

const props = defineProps<{
  championId: number
  attack?: boolean
  attacker?: DamageAttacker
  automaticSpeed?: boolean
  step?: boolean
  action?: ActionKey
  activeForm?: string
  context?: string
}>()
const model = defineModel<Conditions>()
const { t } = useT()

const groups = computed(() => {
  const { championId: id, attacker, attack, step, action } = props
  const fields = choices(id, step ? 'step' : attack ? 'attacker' : 'target', action)
  // The initial form and Gnar's transformation have dedicated controls.
  if (attack && formNames[id]) {
    delete fields.form
    if (step && id === 76 && model.value?.form != null) fields.form = formNames[76]!
    if (id === 76 && model.value?.melee != null) fields.melee = [true, false]
    const form = props.activeForm ?? attacker?.conditions?.form
    if (id === 150 && form === 'mega') delete fields.bounce
    if (step) {
      if (id === 150 && form === 'mini') delete fields.wall
      if (id === 126 && form === 'hammer') delete fields.gate
      if (id === 76 && form === 'cougar') delete fields.distance
    }
  }
  if (attack && !step) {
    for (const option of initialOptions(id)) {
      const key = legacyKey(option.key)
      if (key === 'shortFuse' && !attacker?.initial?.some(e => e.key === option.key)) continue
      if (key && model.value?.[key] === undefined) Reflect.deleteProperty(fields, key)
    }
  }
  if (attack && !step) {
    // Asked on the action. A saved value stays in sight, to be cleared.
    for (const key of ['mobility', 'immobilizes'])
      if (model.value?.[key] == null) Reflect.deleteProperty(fields, key)
  }
  if (attacker) {
    if (props.automaticSpeed) {
      delete fields.itemAttackSpeed
      delete fields.bonusMoveSpeed
    }
    const has = (...ids: number[]) => attacker.runes.some(r => ids.includes(r.id))
    if (!has(8214) && model.value?.aeryReturn == null) delete fields.aeryReturn
    if (!has(8229) && model.value?.cometDistance == null) delete fields.cometDistance
    if (!has(8224, 8992) && model.value?.runeDamageKind == null) delete fields.runeDamageKind
    if (!has(8439) && model.value?.immobilizes == null) delete fields.immobilizes
    if (!has(8401)) {
      for (const key of ['newShield', 'shieldDuration', 'shieldRemaining'])
        if (model.value?.[key] == null) Reflect.deleteProperty(fields, key)
    }
    if (!attacker.items.some(i => [2523, 4628, 8020].includes(i.id))
      && model.value?.distance == null && fields.distance && 'min' in fields.distance) delete fields.distance
  }
  const entries = Object.entries(fields).map(([key, choice]) => ({
    key, choice, label: t('dc.' + conditionLabel(id, key, choice)), specific: championField(id, key, choice),
  }))
  return [
    { title: 'dc.championConditions', entries: entries.filter(e => e.specific), open: !step },
    { title: step ? 'dc.overrides' : 'dc.conditions', entries: entries.filter(e => !e.specific), open: false },
  ].filter(group => group.entries.length)
})

function set(key: string, value?: number | string | boolean) {
  const next = { ...model.value }
  if (value === undefined) Reflect.deleteProperty(next, key)
  else next[key] = value
  model.value = next
}
function number(key: string) {
  const value = model.value?.[key]
  return typeof value === 'number' ? value : undefined
}
</script>

<template>
  <div class="grid min-w-0 gap-2 text-sm">
    <p v-if="!step && automaticSpeed">{{ t('dc.derivedSpeed') }}</p>
    <details v-for="group in groups" :key="group.title" :open="group.open">
      <summary class="cursor-pointer font-semibold">
        {{ t(group.title) }}<span v-if="context" class="sr-only"> · {{ context }}</span>
      </summary>
      <div class="mt-2 grid gap-2">
        <template v-for="{ key, choice, label } in group.entries" :key="key">
          <NumberField
            v-if="'min' in choice" :label="label" :context="context" :model-value="number(key)"
            :min="choice.min" :max="choice.max" :step="choice.step" optional :placeholder="t('dc.auto')"
            @update:model-value="set(key, $event)"
          />
          <label v-else class="grid min-w-0 gap-1">
            <span>{{ label }}<span v-if="context" class="sr-only"> · {{ context }}</span></span>
            <select
              class="dc-input" :value="String(model?.[key] ?? '')"
              @change="set(key, choice.find(v => String(v) === ($event.target as HTMLSelectElement).value))"
            >
              <option value="">{{ t(key === 'shortFuse' ? 'dc.readyDefault' : 'dc.auto') }}</option>
              <option v-for="v in choice" :key="String(v)" :value="String(v)">{{ t('dc.option.' + v) }}</option>
            </select>
          </label>
        </template>
        <p v-if="!step && !automaticSpeed && group.title === 'dc.championConditions' && (championId === 40 || championId === 86)">
          {{ t('dc.inventorySpeeds') }}
        </p>
      </div>
    </details>
  </div>
</template>
