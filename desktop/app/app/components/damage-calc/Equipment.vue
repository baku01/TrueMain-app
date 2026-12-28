<script setup lang="ts">
import type { DamageAttacker, DamageTarget, DamageItem } from '~/utils/damage/types'
import { gold, type Catalogue } from './scenario'
import NumberField from './NumberField.vue'
import AssetPicker from './AssetPicker.vue'
import { whole } from './results'

// `noSpells`: a target casts none. A scenario that already carries some keeps the group, to remove them.
const props = defineProps<{ catalogue: Catalogue, noSpells?: boolean }>()
const build = defineModel<DamageAttacker | DamageTarget>({ required: true })
const emit = defineEmits<{ inventory: [] }>()
const { t } = useT()
const groups = ['items', 'runes', 'spells'] as const
type Group = typeof groups[number]
const limits = { items: 6, runes: 9, spells: 2 }
const total = computed(() => gold(build.value.items ?? [], props.catalogue.items))
const active = ref<Group>('items')
const shown = computed(() => groups.filter(key => key !== 'spells' || !props.noSpells || build.value.spells?.length))
const effectName = (id: number) => props.catalogue[active.value][id]?.name || '#' + id
const list = computed<DamageItem[]>(() => active.value === 'spells'
  ? (build.value.spells ?? []).map(id => ({ id }))
  : build.value[active.value] ?? [])

// Only the attacker reads it; a target casts no spells.
const yunTal = (id: number) => active.value === 'items' && id === 3032 && !props.noSpells

function add(id: number) {
  if (list.value.length >= limits[active.value]) return
  if (active.value === 'spells') build.value.spells?.push(id)
  else build.value[active.value]?.push({ id })
  if (active.value !== 'spells') emit('inventory')
}

function remove(index: number) {
  build.value[active.value]?.splice(index, 1)
  if (active.value !== 'spells') emit('inventory')
  else if (!shown.value.includes('spells')) active.value = 'items'
}
</script>

<template>
  <div class="grid gap-2">
    <div class="flex flex-wrap gap-1">
      <button
        v-for="key in shown" :key="key" class="dc-btn" :aria-pressed="active === key"
        @click="active = key"
      >
        {{ t('dc.' + key) }} {{ build[key]?.length ?? 0 }}/{{ limits[key] }}
      </button>
    </div>
    <AssetPicker
      :key="active" :options="catalogue[active]" :label="t('dc.add.' + active)"
      :disabled="list.length >= limits[active]" @add="add"
    />
    <div v-if="active === 'items' && list.length" class="text-sm tabular-nums">
      {{ t('dc.cost', { gold: total == null ? t('dc.unknown') : whole(total) }) }}
    </div>
    <div v-for="(effect, index) in list" :key="active + index + '-' + effect.id" class="flex items-center gap-2 text-sm">
      <strong v-if="active === 'spells'">{{ index ? 'F' : 'D' }}</strong>
      <img v-if="catalogue[active][effect.id]?.iconUrl" :src="catalogue[active][effect.id]?.iconUrl" class="size-7 rounded" alt="">
      <div class="min-w-0 flex-1">
        <span>{{ effectName(effect.id) }}</span>
        <!-- Yun Tal is not calculated without the crit chance it already earned, so the field stays in sight. -->
        <NumberField
          v-if="yunTal(effect.id)" v-model="effect.stacks" class="mt-1" :label="t('dc.yunTalStacks')"
          :context="effectName(effect.id)" :max="25" optional
        />
        <details v-if="active !== 'spells'" class="mt-1">
          <summary class="cursor-pointer">{{ t('dc.effect') }}<span class="sr-only"> · {{ effectName(effect.id) }}</span></summary>
          <div class="flex flex-wrap items-end gap-2">
            <NumberField v-if="!yunTal(effect.id)" v-model="effect.stacks" class="w-24" :label="t('dc.stacks')" :context="effectName(effect.id)" optional />
            <label class="grid gap-1">
              {{ t('dc.state') }}<span class="sr-only"> · {{ effectName(effect.id) }}</span>
              <select v-model="effect.active" class="dc-input">
                <option :value="undefined">{{ t('dc.auto') }}</option>
                <option :value="true">{{ t('dc.active') }}</option>
                <option :value="false">{{ t('dc.inactive') }}</option>
              </select>
            </label>
          </div>
        </details>
      </div>
      <button
        class="dc-btn" :aria-label="t('dc.removeName', { name: effectName(effect.id) })"
        @click="remove(index)"
      >
        <UIcon name="i-tabler-x" />
      </button>
    </div>
    <button v-if="active === 'spells' && list.length === 2" class="dc-btn" @click="build.spells?.reverse()">
      {{ t('dc.swap') }}
    </button>
  </div>
</template>
