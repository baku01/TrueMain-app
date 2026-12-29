<script setup lang="ts">
import type { ChampionStaticData } from '#shared/types/static-data'
import type { DamageData, ManaState } from '~/utils/damage/types'
import AppSegmented from '~/components/AppSegmented.vue'
import AssumptionFields from './AssumptionFields.vue'
import Equipment from './Equipment.vue'
import InitialFields from './InitialFields.vue'
import NumberField from './NumberField.vue'
import RankDots from './RankDots.vue'
import { prefill } from './defaults'
import { formAbility, formNames, startingForm } from './forms'
import { whole } from './results'
import { rankLimit, resetSpeeds, skills, type Catalogue, type Side, type Trial } from './scenario'
import { hasBuildSpeed } from './starting'

const props = defineProps<{
  catalogue: Catalogue
  statics: ChampionStaticData | null
  data?: DamageData
  mana?: ManaState
  side: Side
  name: string
}>()
const emit = defineEmits<{ champion: [] }>()
const trial = defineModel<Trial>({ required: true })
const { t } = useT()
const attacker = computed(() => trial.value.attacker)
const automaticSpeed = computed(() => hasBuildSpeed(attacker.value, props.data))
const crits = computed(() => (['never', 'average', 'always'] as const).map(value => ({ value, label: t('dc.' + value) })))
const forms = computed(() => formNames[attacker.value.championId]?.map(value => ({ value, label: t('dc.option.' + value) })))
const form = computed({
  get: () => startingForm(attacker.value) ?? '',
  set(value: string) {
    const conditions = { ...attacker.value.conditions, form: value }
    Reflect.deleteProperty(conditions, 'melee')
    attacker.value.conditions = conditions
  },
})
const ability = (key: string) => formAbility(key, props.statics, attacker.value)

function setChampion(id: number | null) {
  if (!id || id === attacker.value.championId) return
  const previousId = attacker.value.championId
  attacker.value.championId = id
  delete attacker.value.conditions
  delete attacker.value.initial
  delete attacker.value.mana
  prefill(attacker.value, previousId)
  for (const step of trial.value.combo) delete step.conditions
  emit('champion')
}
</script>

<template>
  <div class="grid gap-3">
    <ChampionPicker
      :champion-id="attacker.championId" :champions="catalogue.champions" :clearable="false"
      :placeholder="t('dc.champion')" trigger-class="w-full" @update:champion-id="setChampion"
    />
    <div v-if="forms" class="crit grid gap-1 text-sm">
      <span class="font-semibold">{{ t('dc.initialForm') }}</span>
      <AppSegmented
        v-model="form" :items="forms" :aria-label="t('dc.initialForm')"
        class="min-h-9 !w-full [&>button]:flex-1"
      />
      <p v-if="form === 'mini'" class="text-xs">{{ t('dc.miniHint') }}</p>
    </div>
    <div class="flex flex-wrap items-end gap-2">
      <NumberField v-model="attacker.level" :label="t('dc.level')" :min="1" :max="18" class="w-20" />
      <div class="crit grid w-full gap-1 text-sm">
        <span aria-hidden="true">{{ t('dc.crit') }}</span>
        <AppSegmented
          v-model="trial.crit" :items="crits" :aria-label="t('dc.crit')"
          class="min-h-9 !w-full [&>button]:flex-1 [&>button]:whitespace-nowrap"
        />
      </div>
    </div>
    <p class="text-xs">{{ t('dc.critHint') }}</p>
    <fieldset>
      <legend class="mb-1 text-sm font-semibold">{{ t('dc.ranks') }}</legend>
      <div v-for="key in skills" :key="key" class="flex items-center gap-2" :title="ability(key)?.name">
        <img v-if="ability(key)?.iconUrl" class="size-7 rounded" :src="ability(key)?.iconUrl" alt="">
        <span class="w-4 text-sm font-semibold">{{ key }}</span>
        <span v-if="attacker.championId === 126 && key === 'R' && attacker.ranks.R === 1" class="text-xs">
          {{ t('dc.fixedRank') }}
        </span>
        <RankDots
          v-else
          v-model="attacker.ranks[key]" :label="ability(key) ? key + ' · ' + ability(key)!.name : key"
          :min="key === 'R' && [60, 76, 126].includes(attacker.championId) ? 1 : 0"
          :max="rankLimit(attacker.championId, key, attacker.ranks[key])"
        />
      </div>
    </fieldset>
    <InitialFields
      :key="side + attacker.championId" v-model="attacker.initial" :attacker="attacker" owner="attacker"
      :context="side.toUpperCase() + ' · ' + name"
    />
    <div v-if="mana" class="grid gap-1 text-sm">
      <div class="dc-fields">
        <NumberField
          :key="side" v-model="attacker.mana" :label="t('dc.mana')" :context="t('dc.maxMana') + ' ' + whole(mana.maximum)"
          :max="mana.maximum" optional step="any" :placeholder="t('dc.full')"
        />
        <p class="pb-2 tabular-nums">{{ t('dc.maxMana') }} {{ whole(mana.maximum) }}</p>
      </div>
      <p>{{ t('dc.manaHint') }}</p>
    </div>
    <button v-else-if="attacker.mana != null" class="dc-btn" @click="delete attacker.mana">
      {{ t('dc.resetMana') }} · {{ whole(attacker.mana) }}
    </button>
    <Equipment :key="side" :model-value="attacker" :catalogue="catalogue" @inventory="resetSpeeds(trial)" />
    <AssumptionFields
      v-model="attacker.conditions" :champion-id="attacker.championId" :attacker="attacker" attack
      :automatic-speed="automaticSpeed"
    />
  </div>
</template>

<style scoped>
/* A filled background alone disappears on the light palettes. */
.crit :deep([aria-checked=true]) { box-shadow: inset 0 0 0 2px var(--ui-primary); font-weight: 700; }
</style>
