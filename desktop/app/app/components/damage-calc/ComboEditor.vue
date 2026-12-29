<script setup lang="ts">
import type { ChampionStaticData } from '#shared/types/static-data'
import type { ComboStep } from '~/utils/damage/types'
import ActionIcon from './ActionIcon.vue'
import { comboActions } from './results'
import { canTransform, comboForms, formAbility } from './forms'
import { actions, moveStep, stepLimit, type Catalogue, type Trial } from './scenario'
import NumberField from './NumberField.vue'
import AssumptionFields from './AssumptionFields.vue'

const props = defineProps<{ catalogue: Catalogue, statics?: ChampionStaticData | null, automaticSpeed?: boolean }>()
const trial = defineModel<Trial>({ required: true })
const { t } = useT()
const drag = ref<number | null>(null)
const list = ref<HTMLOListElement>()
const full = computed(() => trial.value.combo.length >= stepLimit)
const items = computed(() => [...new Set(trial.value.attacker.items.map(item => item.id))])
const itemName = (id: number) => props.catalogue.items[id]?.name || '#' + id
const nextForm = computed(() => comboForms(trial.value.combo, trial.value.attacker).at(-1))
const actionName = (key: string) => key === 'AA' ? t('dc.AA') : key
function buttonTitle(key: string) {
  if (!nextForm.value || !['Q', 'W', 'E', 'R'].includes(key)) return
  return formAbility(key, props.statics, trial.value.attacker, nextForm.value)?.name
}
// D and F cast nothing until a spell sits in that slot.
const addable = computed(() => actions.filter(key =>
  (key !== 'D' || trial.value.attacker.spells[0]) && (key !== 'F' || trial.value.attacker.spells[1])))
const shown = computed(() => comboActions(trial.value.combo, {
  catalogue: props.catalogue, statics: props.statics, spells: trial.value.attacker.spells, attacker: trial.value.attacker,
}))
function transform(step: ComboStep, checked: boolean) {
  const conditions = { ...step.conditions }
  if (checked) conditions.form = 'mega'
  else delete conditions.form
  step.conditions = Object.keys(conditions).length ? conditions : undefined
}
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
    <strong v-if="nextForm" class="text-sm">{{ t('dc.nextForm', { form: t('dc.option.' + nextForm) }) }}</strong>
    <div class="flex flex-wrap gap-1">
      <button
        v-for="key in addable" :key="key" :disabled="full" class="dc-btn" :title="buttonTitle(key)"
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
        v-for="(step, i) in trial.combo" :key="i" class="step rounded-lg bg-elevated p-1"
        @dragover.prevent @drop.prevent="move(drag, i)"
      >
        <div class="flex items-center gap-0.5">
          <button
            class="dc-btn cursor-grab tabular-nums" draggable="true"
            :aria-label="t('dc.move', { step: stepName(step, i) })"
            @dragstart="start($event, i)" @dragend="drag = null"
            @keydown.up.prevent="move(i, i - 1)" @keydown.down.prevent="move(i, i + 1)"
          >
            <UIcon name="i-tabler-grip-vertical" />{{ i + 1 }}
          </button>
          <ActionIcon :short="shown[i]!.short" :icon-url="shown[i]!.iconUrl" :attack="shown[i]!.attack" />
          <strong class="name min-w-0 flex-1 text-xs leading-tight" :title="shown[i]!.name">{{ shown[i]!.name }}</strong>
          <NumberField
            v-model="step.delay" :label="t('dc.delay')" :context="stepName(step, i)" :max="120" :step="0.01"
            :placeholder="t('dc.delayShort')" optional hide-label class="w-12 shrink-0"
          />
          <button :disabled="i === 0" class="dc-btn" :aria-label="t('dc.up', { step: stepName(step, i) })" @click="move(i, i - 1)">
            <UIcon name="i-tabler-arrow-up" />
          </button>
          <button :disabled="i === trial.combo.length - 1" class="dc-btn" :aria-label="t('dc.down', { step: stepName(step, i) })" @click="move(i, i + 1)">
            <UIcon name="i-tabler-arrow-down" />
          </button>
          <button class="dc-btn" :aria-label="t('dc.removeName', { name: stepName(step, i) })" @click="trial.combo.splice(i, 1)">
            <UIcon name="i-tabler-x" />
          </button>
        </div>
        <label
          v-if="trial.attacker.championId === 150 && canTransform(step.key)
            && (shown[i]?.form === 'mini' || step.conditions?.form === 'mega')"
          class="flex items-center gap-2 px-1 py-1 text-xs"
        >
          <input
            type="checkbox" :checked="step.conditions?.form === 'mega'"
            @change="transform(step, ($event.target as HTMLInputElement).checked)"
          >
          {{ t('dc.toMega') }}<span class="sr-only">{{ stepName(step, i) }}</span>
        </label>
        <AssumptionFields
          v-model="step.conditions" class="advanced px-1" :champion-id="trial.attacker.championId" attack step
          :active-form="shown[i]?.form"
          :attacker="trial.attacker" :action="step.key" :context="stepName(step, i)" :automatic-speed="automaticSpeed"
        />
      </li>
    </ol>
    <p v-if="trial.combo.some(step => step.itemId && !items.includes(step.itemId))" role="alert">{{ t('dc.missingItem') }}</p>
    <button v-if="trial.combo.length" class="dc-btn justify-self-start" @click="trial.combo.splice(0)">{{ t('dc.clear') }}</button>
  </div>
</template>

<style scoped>
/* Narrow enough for the whole step to fit the editor column on one line. */
.step .dc-btn { min-height: 2rem; min-width: 1.5rem; padding: .2rem; gap: 0; }
.step :deep(input) { min-height: 2rem; padding: .2rem .25rem; }
.step :deep(input)::placeholder { font-size: .6875rem; }
.name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: normal; }
.advanced :deep(summary) { font-size: .75rem; font-weight: 500; }
</style>
