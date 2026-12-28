<script setup lang="ts">
import type { ComboStep } from '~/utils/damage/types'
import { actions, moveStep, stepLimit, type Catalogue, type Trial } from './scenario'
import NumberField from './NumberField.vue'
import AssumptionFields from './AssumptionFields.vue'

const props = defineProps<{ catalogue: Catalogue, automaticSpeed?: boolean }>()
const trial = defineModel<Trial>({ required: true })
const { t } = useT()
const drag = ref<number | null>(null)
const list = ref<HTMLOListElement>()
const full = computed(() => trial.value.combo.length >= stepLimit)
const items = computed(() => [...new Set(trial.value.attacker.items.map(item => item.id))])
const itemName = (id: number) => props.catalogue.items[id]?.name || '#' + id
const actionName = (key: string) => key === 'AA' ? t('dc.AA') : key
const stepName = (step: ComboStep, i: number) => t('dc.step', {
  n: i + 1, key: step.itemId ? itemName(step.itemId) : actionName(step.key),
})

function move(from: number | null, to: number) {
  if (from === null || !trial.value.combo[to]) return
  moveStep(trial.value.combo, from, to)
  drag.value = null
  nextTick(() => list.value?.querySelectorAll<HTMLButtonElement>('button[draggable="true"]')[to]?.focus())
}

function start(event: DragEvent, index: number) {
  drag.value = index
  event.dataTransfer?.setData('text/plain', String(index))
}
</script>

<template>
  <div class="grid gap-2">
    <p class="text-sm">{{ t('dc.order') }}</p>
    <div class="flex flex-wrap gap-1">
      <button
        v-for="key in actions" :key="key" :disabled="full" class="dc-btn"
        :aria-label="key === 'AA' ? t('dc.appendAA') : t('dc.append', { key })" @click="trial.combo.push({ key })"
      >
        + {{ actionName(key) }}
      </button>
      <button v-for="id in items" :key="id" :disabled="full" class="dc-btn" @click="trial.combo.push({ key: 'item', itemId: id })">
        + {{ itemName(id) }}
      </button>
    </div>
    <p v-if="!trial.combo.length">{{ t('dc.emptyCombo') }}</p>
    <ol ref="list" class="grid gap-1">
      <li
        v-for="(step, i) in trial.combo" :key="i" class="flex flex-wrap items-center gap-1 rounded-lg bg-elevated p-1"
        @dragover.prevent @drop.prevent="move(drag, i)"
      >
        <button
          class="dc-btn cursor-grab" draggable="true"
          :aria-label="t('dc.move', { step: stepName(step, i) })"
          @dragstart="start($event, i)" @dragend="drag = null"
          @keydown.up.prevent="move(i, i - 1)" @keydown.down.prevent="move(i, i + 1)"
        >
          <UIcon name="i-tabler-grip-vertical" /> {{ i + 1 }}
        </button>
        <strong class="min-w-8 flex-1 break-words text-sm">{{ step.itemId ? itemName(step.itemId) : step.key }}</strong>
        <NumberField v-model="step.delay" :label="t('dc.delay')" :context="stepName(step, i)" :max="120" :step="0.01" optional class="w-20" />
        <button :disabled="i === 0" class="dc-btn" :aria-label="t('dc.up', { step: stepName(step, i) })" @click="move(i, i - 1)">
          <UIcon name="i-tabler-arrow-up" />
        </button>
        <button :disabled="i === trial.combo.length - 1" class="dc-btn" :aria-label="t('dc.down', { step: stepName(step, i) })" @click="move(i, i + 1)">
          <UIcon name="i-tabler-arrow-down" />
        </button>
        <button class="dc-btn" :aria-label="t('dc.removeName', { name: stepName(step, i) })" @click="trial.combo.splice(i, 1)">
          <UIcon name="i-tabler-x" />
        </button>
        <AssumptionFields
          v-model="step.conditions" class="basis-full px-1" :champion-id="trial.attacker.championId" attack step
          :attacker="trial.attacker" :action="step.key" :context="stepName(step, i)" :automatic-speed="automaticSpeed"
        />
      </li>
    </ol>
    <p v-if="trial.combo.some(step => step.itemId && !items.includes(step.itemId))" role="alert">{{ t('dc.missingItem') }}</p>
    <button v-if="trial.combo.length" class="dc-btn justify-self-start" @click="trial.combo.splice(0)">{{ t('dc.clear') }}</button>
  </div>
</template>
