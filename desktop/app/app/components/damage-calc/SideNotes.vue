<script setup lang="ts">
import type { ManaState } from '~/utils/damage/types'
import { prefilledText } from './defaults'
import { whole } from './results'
import { gold, type Catalogue, type Trial } from './scenario'

/** What one build starts with: its effects, its mana and, side by side, what it cost. */
const props = defineProps<{
  trial: Trial
  catalogue: Catalogue
  initial: string
  mana?: ManaState & { cost?: number | null }
  compared?: boolean
}>()
const { t } = useT()
const assumed = computed(() => prefilledText(props.trial.attacker))
const cost = computed(() => gold(props.trial.attacker.items, props.catalogue.items))
const loadout = computed(() => {
  const { items, runes, spells } = props.trial.attacker
  return [
    ...items.map(i => props.catalogue.items[i.id]),
    ...runes.map(r => props.catalogue.runes[r.id]),
    ...spells.map(id => props.catalogue.spells[id]),
  ].filter(asset => !!asset)
})
</script>

<template>
  <div class="space-y-1 text-sm tabular-nums">
    <p v-if="compared">
      {{ t('dc.level') }} {{ trial.attacker.level }} ·
      {{ t('dc.cost', { gold: cost == null ? t('dc.unknown') : whole(cost) }) }}
    </p>
    <div v-if="loadout.length" class="flex flex-wrap gap-1">
      <img v-for="(asset, i) in loadout" :key="i" :src="asset.iconUrl" :alt="asset.name" :title="asset.name" class="size-6 rounded">
    </div>
    <p v-if="initial">{{ t('dc.initial') }} · {{ initial }}</p>
    <p v-if="assumed">{{ t('dc.prefilled', { list: assumed }) }}</p>
    <template v-if="mana">
      <p>
        {{ t('dc.manaPool', { available: whole(mana.available), max: whole(mana.maximum), base: whole(mana.base), bonus: whole(mana.bonus) }) }}
      </p>
      <p v-if="mana.cost == null">{{ t('dc.unknownCost') }}</p>
    </template>
  </div>
</template>
