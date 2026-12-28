<script setup lang="ts">
import type { TargetKind } from '~/utils/damage/types'
import { kinds, target, type BoardTarget, type Catalogue } from './scenario'
import Equipment from './Equipment.vue'
import AssumptionFields from './AssumptionFields.vue'
import NumberField from './NumberField.vue'

defineProps<{ catalogue: Catalogue, count: number }>()
const enemy = defineModel<BoardTarget>({ required: true })
defineEmits<{ remove: [], duplicate: [] }>()
const { t } = useT()

function change(event: Event) {
  const { marks, marksB } = enemy.value
  enemy.value = { ...target((event.target as HTMLSelectElement).value as TargetKind), marks, marksB }
}
</script>

<template>
  <div class="grid gap-3">
    <label class="grid gap-1 text-sm">
      {{ t('dc.profile') }}
      <select class="dc-input" :value="enemy.kind" @change="change">
        <option v-for="kind in kinds" :key="kind" :value="kind">{{ t('dc.' + kind) }}</option>
      </select>
    </label>
    <template v-if="enemy.kind === 'champion'">
      <ChampionPicker
        :champions="catalogue.champions" :champion-id="enemy.championId ?? null" :clearable="false"
        trigger-class="w-full" @update:champion-id="id => { if (id) { enemy.championId = id; delete enemy.conditions } }"
      />
      <NumberField v-model="enemy.level" :label="t('dc.level')" :min="1" :max="18" />
      <Equipment :model-value="enemy" :catalogue="catalogue" no-spells />
      <AssumptionFields v-if="enemy.championId" v-model="enemy.conditions" :champion-id="enemy.championId" />
    </template>
    <template v-else>
      <p class="text-sm">{{ t('dc.manual') }}</p>
      <div class="dc-fields">
        <NumberField v-model="enemy.health" :label="t('dc.hp')" :min="1" />
        <NumberField v-model="enemy.armor" :label="t('dc.armor')" :min="-1000" />
        <NumberField v-model="enemy.magicResist" :label="t('dc.mr')" :min="-1000" />
      </div>
    </template>
    <slot />
    <div class="dc-fields">
      <NumberField v-model="enemy.currentHealth" :label="t('dc.current')" :min="1" optional :placeholder="t('dc.full')" />
      <NumberField v-model="enemy.shield" :label="t('dc.shield')" optional placeholder="0" />
    </div>
    <div class="flex flex-wrap gap-2">
      <button class="dc-btn" :disabled="count >= 6" @click="$emit('duplicate')">{{ t('dc.duplicate') }}</button>
      <button class="dc-btn" :disabled="count <= 1" @click="$emit('remove')">{{ t('dc.remove') }}</button>
    </div>
  </div>
</template>
