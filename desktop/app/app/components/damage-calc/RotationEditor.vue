<script setup lang="ts">
import type { ChampionStaticData } from '#shared/types/static-data'
import type { DamageData, RotationInfo, RotationPlan, RotationResult, RotationRow } from '~/utils/damage/types'
import { rotationOptions, suggestedRotation } from '~/utils/damage'
import ActionIcon from './ActionIcon.vue'
import AssumptionFields from './AssumptionFields.vue'
import NumberField from './NumberField.vue'
import { reasonText } from './reasons'
import { action, seconds, whole } from './results'
import { copy, stepLimit, type Catalogue, type Trial } from './scenario'

type List = 'priority' | 'opening'

const props = defineProps<{
  catalogue: Catalogue
  statics?: ChampionStaticData | null
  data?: DamageData
  /** The rotation on screen: how often each button was used, or why none was. */
  result?: RotationResult
  automaticSpeed?: boolean
}>()
const trial = defineModel<Trial>({ required: true })
const { t } = useT()
const root = ref<HTMLElement>()
const drag = ref<{ list: List, index: number } | null>(null)

// Both answers need the champion's numbers, which load after the screen.
const options = computed(() => props.data ? rotationOptions(trial.value.attacker, props.data) : [])
const plan = computed<RotationPlan>(() => trial.value.rotation
  ?? (props.data ? suggestedRotation(trial.value.attacker, props.data) : { priority: [] }))

const same = (a: { key: string, itemId?: number }, b: { key: string, itemId?: number }) =>
  a.key === b.key && a.itemId === b.itemId
const id = (row: { key: string, itemId?: number }) => row.key + (row.itemId ?? '')
const outside = computed(() => options.value.filter(option => !plan.value.priority.some(row => same(row, option))))
const source = computed(() => ({
  catalogue: props.catalogue, statics: props.statics, spells: trial.value.attacker.spells, attacker: trial.value.attacker,
}))
const shown = (row: { key: RotationRow['key'], itemId?: number }) => action(row.key, source.value, row.itemId)
const info = (row: RotationRow) => options.value.find(option => same(option, row))
const casts = (row: RotationRow) => props.result?.rows.find(option => same(option, row))?.casts
// An unreviewed kit or a build the engine cannot read gives every button the same reason: said once.
const shared = computed(() => {
  const [first, ...rest] = options.value
  return first?.reason && rest.every(option => option.reason === first.reason) ? first.reason : null
})
const refused = computed(() => shared.value
  ?? (props.result?.state === 'unsupported' ? props.result.reason : null))
const percentOf = (fraction?: number) => fraction == null ? undefined : Math.round(fraction * 1000) / 10
const missing = (row: RotationRow) => row.key === 'item' && !trial.value.attacker.items.some(item => item.id === row.itemId)
function details(row: RotationRow) {
  const { cooldown, cost } = info(row) ?? {}
  return [
    cooldown ? t('dc.cooldown', { seconds: seconds(cooldown) }) : '',
    cost ? t('dc.manaCost', { value: whole(cost) }) : '',
  ].filter(Boolean).join(' · ')
}

/** Editing turns the suggestion into the user's own order. */
function edit(change: (next: RotationPlan) => void) {
  const next = copy(plan.value)
  change(next)
  trial.value.rotation = next
}
const rowsOf = (list: List) => plan.value[list] ?? []
const rowName = (list: List, i: number) => t('dc.' + list) + ' ' + (i + 1) + ' · ' + shown(rowsOf(list)[i]!).name
function add(list: List, { key, itemId }: RotationInfo) {
  edit(next => (next[list] ??= []).push(itemId ? { key, itemId } : { key }))
}
const remove = (list: List, index: number) => edit(next => next[list]!.splice(index, 1))
const update = (list: List, index: number, change: Partial<RotationRow>) =>
  edit(next => Object.assign(next[list]![index]!, change))

function move(list: List, from: number, to: number) {
  if (!rowsOf(list)[from] || !rowsOf(list)[to] || from === to) return
  edit(next => next[list]!.splice(to, 0, next[list]!.splice(from, 1)[0]!))
  drag.value = null
  nextTick(() => root.value?.querySelectorAll<HTMLButtonElement>(`[data-list="${list}"] button[draggable="true"]`)[to]?.focus())
}
function start(event: DragEvent, list: List, index: number) {
  drag.value = { list, index }
  event.dataTransfer?.setData('text/plain', String(index))
}
function drop(list: List, index: number) {
  if (drag.value?.list === list) move(list, drag.value.index, index)
}
</script>

<template>
  <div ref="root" class="grid gap-2 text-sm">
    <p v-if="refused" role="alert" class="font-semibold">
      {{ t('dc.rotationRefused', { reason: reasonText(refused, catalogue) }) }}
    </p>
    <div v-if="trial.rotation || !shared">
      <p class="font-semibold">{{ t(trial.rotation ? 'dc.yourOrder' : 'dc.suggestedOrder') }}</p>
      <p v-if="!trial.rotation" class="text-xs">{{ reasonText('rotationOrder', catalogue) }}</p>
    </div>
    <button v-if="trial.rotation" class="dc-btn justify-self-start" @click="trial.rotation = undefined">
      {{ t('dc.restoreOrder') }}
    </button>

    <template v-for="list in (['priority', 'opening'] as const)" :key="list">
      <h3 class="font-semibold">{{ t('dc.' + list) }}</h3>
      <p class="text-xs">{{ t('dc.' + list + 'Hint') }}</p>
      <ol :data-list="list" class="grid gap-1">
        <li
          v-for="(row, i) in rowsOf(list)" :key="list + i + id(row)" class="rounded-lg bg-elevated p-1"
          @dragover.prevent @drop.prevent="drop(list, i)"
        >
          <div class="flex items-center gap-1">
            <button
              class="dc-btn cursor-grab tabular-nums" draggable="true"
              :aria-label="t('dc.move', { step: rowName(list, i) })"
              @dragstart="start($event, list, i)" @dragend="drag = null"
              @keydown.up.prevent="move(list, i, i - 1)" @keydown.down.prevent="move(list, i, i + 1)"
            >
              <UIcon name="i-tabler-grip-vertical" />{{ i + 1 }}
            </button>
            <ActionIcon :short="shown(row).short" :icon-url="shown(row).iconUrl" :attack="shown(row).attack" />
            <span class="min-w-0 flex-1 leading-tight break-words">
              <strong class="block">{{ shown(row).name }}</strong>
              <span v-if="details(row)" class="block text-xs tabular-nums">{{ details(row) }}</span>
              <span v-if="list === 'priority' && casts(row) != null" class="block text-xs tabular-nums">
                {{ t('dc.castCount', { n: casts(row) ?? 0 }) }}
              </span>
            </span>
          </div>
          <div class="mt-1 flex items-center justify-end gap-1">
            <NumberField
              v-if="list === 'priority'" class="w-20 shrink-0" :label="t('dc.uses')" :context="rowName(list, i)"
              :model-value="row.uses" :min="1" :max="512" optional :placeholder="t('dc.uses')" hide-label
              @update:model-value="update(list, i, { uses: $event })"
            />
            <button :disabled="i === 0" class="dc-btn" :aria-label="t('dc.up', { step: rowName(list, i) })" @click="move(list, i, i - 1)">
              <UIcon name="i-tabler-arrow-up" />
            </button>
            <button
              :disabled="i === rowsOf(list).length - 1" class="dc-btn"
              :aria-label="t('dc.down', { step: rowName(list, i) })" @click="move(list, i, i + 1)"
            >
              <UIcon name="i-tabler-arrow-down" />
            </button>
            <button class="dc-btn" :aria-label="t('dc.removeName', { name: rowName(list, i) })" @click="remove(list, i)">
              <UIcon name="i-tabler-x" />
            </button>
          </div>
          <p v-if="info(row)?.reason && info(row)?.reason !== shared" role="alert" class="px-1 text-xs font-semibold">
            {{ reasonText(info(row)!.reason!, catalogue) }}
          </p>
          <p v-if="missing(row)" role="alert" class="px-1 text-xs font-semibold">{{ t('dc.missingItem') }}</p>
          <div v-if="list === 'priority' && row.key !== 'AA'" class="flex items-center gap-1 px-1 text-xs">
            <span aria-hidden="true">{{ t('dc.healthBelow') }}</span>
            <NumberField
              class="w-14" :label="t('dc.healthBelow')" :context="rowName(list, i)" :min="1" :max="100" optional hide-label
              placeholder="—" :model-value="percentOf(row.healthBelow)"
              @update:model-value="update(list, i, { healthBelow: $event == null ? undefined : $event / 100 })"
            />
            <span aria-hidden="true">{{ t('dc.healthBelowUnit') }}</span>
          </div>
          <AssumptionFields
            class="px-1" :model-value="row.conditions" :champion-id="trial.attacker.championId" attack step
            :attacker="trial.attacker" :action="row.key" :context="rowName(list, i)" :automatic-speed="automaticSpeed"
            @update:model-value="update(list, i, { conditions: $event })"
          />
        </li>
      </ol>
      <div v-if="list === 'opening'" class="flex flex-wrap gap-1">
        <button
          v-for="option in options" :key="id(option)" class="dc-btn" :disabled="rowsOf(list).length >= stepLimit"
          :aria-label="t('dc.openRow', { name: shown(option).name })" @click="add(list, option)"
        >
          + {{ shown(option).short || shown(option).name }}
        </button>
      </div>
      <template v-else-if="outside.length">
        <h4 class="text-xs font-semibold">{{ t('dc.outside') }}</h4>
        <ul class="grid gap-1" data-outside>
          <li v-for="option in outside" :key="id(option)" class="flex items-center gap-1">
            <button class="dc-btn" :aria-label="t('dc.addRow', { name: shown(option).name })" @click="add(list, option)">
              <UIcon name="i-tabler-plus" />
            </button>
            <ActionIcon :short="shown(option).short" :icon-url="shown(option).iconUrl" :attack="shown(option).attack" />
            <span class="min-w-0 flex-1 leading-tight">
              <span class="block">{{ shown(option).name }}</span>
              <span v-if="option.reason && option.reason !== shared" class="block text-xs">{{ reasonText(option.reason, catalogue) }}</span>
            </span>
          </li>
        </ul>
      </template>
    </template>
  </div>
</template>

<style scoped>
/* Narrow enough for the controls of a row to fit the editor column. */
li .dc-btn { min-height: 2rem; min-width: 1.75rem; padding: .2rem; }
li :deep(input) { min-height: 2rem; padding: .2rem .25rem; }
li :deep(input)::placeholder { font-size: .6875rem; }
li :deep(summary) { font-size: .75rem; font-weight: 500; }
</style>
