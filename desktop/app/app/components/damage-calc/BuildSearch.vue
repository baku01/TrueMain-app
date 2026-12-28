<script setup lang="ts">
import { calculateDamage } from '~/utils/damage'
import { declared } from './declare'
import { reasonText } from './reasons'
import { seconds, tenth, whole } from './results'
import type { DamageData, DamageScenario } from '~/utils/damage/types'
import { createDamageShop, searchBuilds, type Search } from '~/utils/damage/build'
import { unwatched, unwatchedCodes } from '~/utils/damage/wiki'
import { byId, type Catalogue } from './scenario'
import AssetPicker from './AssetPicker.vue'
import NumberField from './NumberField.vue'

const props = defineProps<{ input: DamageScenario, data?: DamageData, catalogue: Catalogue, items: Catalogue['items'], valid: boolean }>()
defineEmits<{ apply: [ids: number[]] }>()
const { t } = useT()
const shop = computed(() => createDamageShop(props.items))
const query = reactive<Search>({ pool: [], slots: 1, budget: 10000, objective: 'combo' })
const free = computed(() => 6 - props.input.attacker.items.length)
const options = computed(() => byId(Object.values(props.catalogue.items)
  .filter(item => shop.value.has(item.id) && !query.pool.includes(item.id))))
const busy = ref(false)
const error = ref(false)
const answer = shallowRef<Awaited<ReturnType<typeof searchBuilds>>>()
let task = 0
function cancel() {
  task++
  busy.value = false
  error.value = false
  answer.value = null
}
watch([query, () => JSON.stringify(props.input), () => props.data, shop], cancel)
onUnmounted(cancel)

const scoreText = (score: number) => query.objective === 'combo'
  ? whole(score)
  : query.objective === 'dps' ? tenth(score) : seconds(score) + ' s'
const itemName = (id: number) => props.catalogue.items[id]?.name || '#' + id

// Candidates bring their own caveats: the card above only knows the equipped build's.
const caveats = (ids: number[]) => props.data?.patch.startsWith(unwatched.patch + '.') ? [] : unwatchedCodes('items', ids)

async function run() {
  cancel()
  if (!props.data || !props.valid) return
  busy.value = true
  const id = task
  try {
    // A build the search cannot rank says which condition is missing, like the screen does.
    const calculate = (input: DamageScenario, data: DamageData) => declared(calculateDamage(input, data), input)
    const value = await searchBuilds(query, shop.value, props.input, props.data, calculate, () => id !== task)
    if (id === task) answer.value = value
  }
  catch {
    if (id === task) error.value = true
  }
  finally {
    if (id === task) busy.value = false
  }
}
</script>

<template>
  <div class="grid gap-3 text-sm">
    <p>{{ t('dc.searchHint') }}</p>
    <p v-if="free <= 0">{{ t('dc.fullBuild') }}</p>
    <template v-else>
      <AssetPicker :label="t('dc.pool')" :options="options" :disabled="query.pool.length >= 10" @add="id => query.pool.push(id)" />
      <div class="flex flex-wrap gap-1">
        <button
          v-for="(id, i) in query.pool" :key="id" type="button" class="dc-btn"
          :aria-label="t('dc.removeName', { name: itemName(id) })" @click="query.pool.splice(i, 1)"
        >
          <img :src="catalogue.items[id]?.iconUrl" alt="" class="size-5">
          {{ itemName(id) }}
          <UIcon name="i-tabler-x" />
        </button>
      </div>
      <div class="dc-fields">
        <NumberField v-model="query.budget" :label="t('dc.budget')" />
        <NumberField v-model="query.slots" :label="t('dc.slots')" :min="1" :max="free" />
        <label class="grid gap-1">{{ t('dc.goal') }}
          <select v-model="query.objective" class="dc-input">
            <option value="combo">{{ t('dc.combo') }}</option>
            <option value="dps">{{ t('dc.dps') }}</option>
            <option value="timeToKill">{{ t('dc.ttk') }}</option>
          </select>
        </label>
      </div>
      <button v-if="busy" class="dc-btn" @click="cancel">{{ t('dc.cancel') }}</button>
      <button
        v-else class="dc-btn" :disabled="!data || !valid || query.slots > free || query.pool.length < query.slots"
        @click="run"
      >
        {{ t('dc.run') }}
      </button>
      <p v-if="!busy && query.pool.length < query.slots" class="text-xs">{{ t('dc.pickMore', { count: query.slots }) }}</p>
    </template>
    <p v-if="error" role="alert">{{ t('dc.invalidSearch') }}</p>
    <div v-if="answer" class="grid gap-2">
      <p role="status">
        {{ t('dc.evaluated', { count: answer.evaluated }) + (answer.skipped ? ' ' + t('dc.skipped', { count: answer.skipped }) : '') }}
      </p>
      <p v-if="!answer.best.length">{{ t('dc.noBuild') }}</p>
      <p v-for="reason in answer.reasons" :key="reason">{{ reasonText(reason, catalogue) }}</p>
      <div v-for="choice in answer.best" :key="choice.ids.join('-')" class="rounded-lg bg-elevated p-2">
        <p class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span v-for="id in choice.ids" :key="id" class="inline-flex items-center gap-1">
            <img :src="catalogue.items[id]?.iconUrl" alt="" class="size-6 rounded">
            {{ itemName(id) }}
          </span>
        </p>
        <p class="my-2 font-semibold tabular-nums">
          {{ t(query.objective === 'timeToKill' ? 'dc.ttk' : 'dc.' + query.objective) }} {{ scoreText(choice.score) }} · {{ t('dc.cost', { gold: whole(choice.cost) }) }}
        </p>
        <p v-for="code in caveats(choice.ids)" :key="code" class="mb-2 text-xs">{{ reasonText(code, catalogue) }}</p>
        <button class="dc-btn" @click="$emit('apply', choice.ids)">{{ t('dc.apply') }}</button>
      </div>
    </div>
  </div>
</template>
