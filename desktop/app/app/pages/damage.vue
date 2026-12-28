<script setup lang="ts">
import { getActiveLocale } from '#common/utils/i18n'
import { comboText, copy, gold, marksKey, resetSpeeds, scenario, skills, type Side, type Trial } from '~/components/damage-calc/scenario'
import { explicitZero, hasBuildSpeed, optionName, startingOptions } from '~/components/damage-calc/starting'
import InitialFields from '~/components/damage-calc/InitialFields.vue'
import { manaBudget } from '~/components/damage-calc/mana'
import Equipment from '~/components/damage-calc/Equipment.vue'
import ComboEditor from '~/components/damage-calc/ComboEditor.vue'
import NumberField from '~/components/damage-calc/NumberField.vue'
import EstimateTable from '~/components/damage-calc/EstimateTable.vue'
import TargetEditor from '~/components/damage-calc/TargetEditor.vue'
import BuildSearch from '~/components/damage-calc/BuildSearch.vue'
import ScenarioLibrary from '~/components/damage-calc/ScenarioLibrary.vue'
import AssumptionFields from '~/components/damage-calc/AssumptionFields.vue'

const { t } = useT()
const {
  board, side, current, selected, enemy, catalogue, abilities, details, data, results, valid,
  open, compare, discardB, addTarget, removeTarget, retry, failure, pending, rosterError, engineItems,
  catalogueError, cataloguePending, partialData, invalid, championStatic, canShare, verifyMana,
} = useDamageScenario()
const tabs = ['attacker', 'target', 'combo', 'search', 'library'] as const
const tab = ref<typeof tabs[number]>('attacker')
const attacker = computed(() => current.value.attacker)
const automaticSpeed = computed(() => hasBuildSpeed(attacker.value, data.value))
const sequence = computed(() => comboText(current.value.combo, catalogue.value.items))
const name = (id?: number) => catalogue.value.champions.find(c => c.championId === id)?.name || '#' + id
const diff = computed(() => results.value?.differences?.[selected.value])
const manaNumber = new Intl.NumberFormat(getActiveLocale(), { maximumFractionDigits: 3 })
const manaText = (n: number) => manaNumber.format(n)
const differentMarks = computed(() => !!board.value.b && JSON.stringify(enemy.value.marks ?? []) !== JSON.stringify(enemy.value.marksB ?? []))
const format = new Intl.NumberFormat(getActiveLocale(), { maximumFractionDigits: 2, signDisplay: 'exceptZero' })
const delta = (n?: number | null) => n == null || !Number.isFinite(n) ? '—' : format.format(n)
function loadout(trial: Trial) {
  const { items, runes, spells } = trial.attacker
  return [
    ...items.map(i => catalogue.value.items[i.id]),
    ...runes.map(r => catalogue.value.runes[r.id]),
    ...spells.map(id => catalogue.value.spells[id]),
  ].filter(asset => !!asset)
}
const input = computed(() => {
  const active = copy(scenario(board.value, current.value))
  resetSpeeds(active)
  return { ...active, targets: [active.targets[selected.value]!] }
})
function initialSummary(trial: Trial, key: Side) {
  const locale = getActiveLocale()
  const marks = enemy.value[marksKey(key)]
  return (['attacker', 'target'] as const).flatMap((owner) => {
    const list = owner === 'attacker' ? trial.attacker.initial : marks
    return startingOptions(trial.attacker, owner).flatMap((option) => {
      const effect = list?.find(e => e.key === option.key)
      if (!effect?.stacks) return []
      const time = effect.remaining == null ? '' : ' (' + effect.remaining.toLocaleString(locale, { maximumFractionDigits: 6 }) + ' s)'
      return [optionName(option, locale) + ' × ' + effect.stacks + time]
    })
  }).join(' · ')
}
const scores = computed(() => {
  const { a, b } = board.value
  function score(trial: Trial, key: Side) {
    const id = trial.attacker.championId
    const output = results.value?.[key]
    const pool = output?.targets[selected.value]?.mana
    const mana = manaBudget(trial, pool, data.value?.champions[id], championStatic(id))
    return { title: key.toUpperCase() + ' · ' + name(id), trial, output, initial: initialSummary(trial, key), mana }
  }
  return b ? [score(a, 'a'), score(b, 'b')] : [score(a, 'a')]
})
const activeMana = computed(() => scores.value[side.value === 'a' ? 0 : 1]?.mana)

function setChampion(id: number | null) {
  if (id && id !== attacker.value.championId) {
    attacker.value.championId = id
    delete attacker.value.conditions
    delete attacker.value.initial
    delete attacker.value.mana
    const zeros = startingOptions(attacker.value, 'attacker').filter(o => explicitZero(o.key))
    if (zeros.length) attacker.value.initial = zeros.map(o => ({ key: o.key, stacks: 0 }))
    for (const opponent of board.value.targets) Reflect.deleteProperty(opponent, marksKey(side.value))
    for (const step of current.value.combo) delete step.conditions
  }
}
function apply(ids: number[]) {
  resetSpeeds(current.value)
  attacker.value.items.push(...ids.map(id => ({ id })))
  tab.value = 'attacker'
}
</script>

<template>
  <SharedPage :eyebrow="t('nav.group.champions')" :title="t('nav.damage')">
    <div class="dc mx-auto max-w-[1600px] space-y-4 p-4 md:p-6">
      <PageHeader :title="t('nav.damage')" :description="t('dc.intro')">
        <template #actions>
          <button class="dc-btn" :aria-pressed="tab === 'library'" @click="tab = 'library'">
            <UIcon name="i-tabler-folder-open" /> {{ t('dc.library') }}
          </button>
          <button v-if="!board.b" class="dc-btn" @click="compare">
            <UIcon name="i-tabler-columns" /> {{ t('dc.compare') }}
          </button>
          <button v-else class="dc-btn" @click="discardB">{{ t('dc.closeB') }}</button>
        </template>
      </PageHeader>

      <div class="flex flex-wrap items-center gap-2">
        <strong class="text-sm">{{ t('dc.estimated') }} · {{ t('dc.patch', { patch: board.patch || '…' }) }}</strong>
        <div class="ml-auto flex flex-wrap items-center gap-1">
          <span class="mr-1 text-sm">{{ t('dc.targets') }}</span>
          <button
            v-for="(opponent, i) in board.targets" :key="i" class="dc-btn"
            :aria-pressed="i === selected" @click="selected = i"
          >
            {{ i + 1 }} · {{ opponent.championId ? name(opponent.championId) : t('dc.' + opponent.kind) }}
          </button>
          <button class="dc-btn" :aria-label="t('dc.addTarget')" :disabled="board.targets.length >= 6" @click="addTarget(false); tab = 'target'">
            <UIcon name="i-tabler-plus" />
          </button>
        </div>
      </div>
      <div v-if="catalogueError || rosterError" role="alert" class="dc-panel flex flex-wrap items-center justify-between gap-2">
        {{ t('dc.catalogueError') }}
        <button class="dc-btn" @click="retry">{{ t('dc.retry') }}</button>
      </div>
      <div v-else-if="partialData" class="dc-panel flex flex-wrap items-center justify-between gap-2 text-sm">
        {{ t('dc.partialData') }}
        <button class="dc-btn" @click="retry">{{ t('dc.retry') }}</button>
      </div>

      <div class="dc-layout">
        <section class="dc-panel min-w-0 space-y-3">
          <div v-if="board.b" class="flex flex-wrap gap-1">
            <button class="dc-btn flex-1" :aria-pressed="side === 'a'" @click="side = 'a'">{{ t('dc.edit') }} A</button>
            <button class="dc-btn flex-1" :aria-pressed="side === 'b'" @click="side = 'b'">{{ t('dc.edit') }} B</button>
          </div>
          <div class="flex flex-wrap gap-1">
            <button v-for="key in tabs" :key="key" :aria-pressed="tab === key" class="dc-btn" @click="tab = key">
              {{ t('dc.' + key) }}
            </button>
          </div>
          <div v-if="tab === 'attacker'" class="grid gap-3">
            <ChampionPicker
              :champion-id="attacker.championId" :champions="catalogue.champions" :clearable="false"
              :placeholder="t('dc.champion')" trigger-class="w-full" @update:champion-id="setChampion"
            />
            <div class="dc-fields">
              <NumberField v-model="attacker.level" :label="t('dc.level')" :min="1" :max="18" />
              <label class="grid gap-1 text-sm">
                {{ t('dc.crit') }}
                <select v-model="current.crit" class="dc-input">
                  <option v-for="mode in ['never', 'average', 'always']" :key="mode" :value="mode">{{ t('dc.' + mode) }}</option>
                </select>
              </label>
            </div>
            <p class="text-sm">{{ t('dc.critHint') }}</p>
            <fieldset>
              <legend class="mb-1 text-sm font-semibold">{{ t('dc.ranks') }}</legend>
              <div class="grid grid-cols-4 gap-1">
                <div v-for="key in skills" :key="key" :title="abilities.find(a => a.key === key)?.name">
                  <img v-if="details?.championSpells[key]?.iconUrl" class="mb-1 size-8 rounded" :src="details.championSpells[key]?.iconUrl" alt="">
                  <NumberField v-model="attacker.ranks[key]" :label="key" :max="6" />
                </div>
              </div>
            </fieldset>
            <InitialFields
              :key="side + attacker.championId" v-model="attacker.initial" :attacker="attacker" owner="attacker"
              :context="side.toUpperCase() + ' · ' + name(attacker.championId)"
            />
            <div v-if="activeMana" class="grid gap-1 text-sm">
              <div class="dc-fields">
                <NumberField
                  :key="side" v-model="attacker.mana" :label="t('dc.mana')" :context="t('dc.maxMana') + ' ' + manaText(activeMana.maximum)"
                  :max="activeMana.maximum" optional step="any" :placeholder="t('dc.full')"
                />
                <p class="pb-2 tabular-nums">{{ t('dc.maxMana') }} {{ manaText(activeMana.maximum) }}</p>
              </div>
              <p>{{ t('dc.manaHint') }}</p>
            </div>
            <button v-else-if="attacker.mana != null" class="dc-btn" @click="delete attacker.mana">
              {{ t('dc.resetMana') }} · {{ manaText(attacker.mana) }}
            </button>
            <Equipment :key="side" :model-value="attacker" :catalogue="catalogue" @inventory="resetSpeeds(current)" />
            <AssumptionFields
              v-model="attacker.conditions" :champion-id="attacker.championId" :attacker="attacker" attack
              :automatic-speed="automaticSpeed"
            />
          </div>
          <TargetEditor
            v-else-if="tab === 'target'" :key="selected" v-model="enemy"
            :count="board.targets.length" :catalogue="catalogue" @duplicate="addTarget(true)" @remove="removeTarget"
          >
            <InitialFields
              :key="side + attacker.championId" v-model="enemy[marksKey(side)]" :attacker="attacker" owner="target"
              :context="side.toUpperCase() + ' · ' + name(attacker.championId) + ' · ' + t('dc.target') + ' ' + (selected + 1)"
            />
          </TargetEditor>
          <ComboEditor
            v-else-if="tab === 'combo'" :key="side" :model-value="current" :catalogue="catalogue"
            :automatic-speed="automaticSpeed"
          />
          <BuildSearch
            v-else-if="tab === 'search'" :key="side + selected" :input="input" :valid="valid"
            :catalogue="catalogue" :data="data" :items="engineItems" @apply="apply"
          />
          <ScenarioLibrary
            v-else :board="board" :catalogue="catalogue" :ready="!cataloguePending && !catalogueError && !!catalogue.champions.length"
            :valid="canShare" :verify-mana="verifyMana" @open="open"
          />
        </section>
        <section class="min-w-0 space-y-3">
          <div class="dc-panel flex flex-wrap items-end justify-between gap-2">
            <button class="min-w-0 flex-1 text-left" @click="tab = 'combo'">
              <span class="text-sm">{{ t('dc.combo') }} {{ side.toUpperCase() }} · {{ t('dc.edit') }}</span>
              <strong class="mt-1 block break-words">{{ sequence || t('dc.emptyCombo') }}</strong>
            </button>
            <NumberField v-model="board.duration" :label="t('dc.window')" :min="1" :max="120" class="w-32" />
          </div>
          <div v-if="!board.patch || pending || cataloguePending" class="dc-panel" role="status">
            {{ t(rosterError ? 'dc.catalogueError' : 'dc.loading') }}
          </div>
          <p v-else-if="invalid" class="dc-panel" role="alert">{{ t('dc.' + invalid) }}</p>
          <div v-else-if="failure || !results" role="alert" class="dc-panel flex flex-wrap justify-between gap-2">
            {{ t('dc.error') }}
            <button class="dc-btn" @click="retry">{{ t('dc.retry') }}</button>
          </div>
          <template v-else>
            <p v-if="differentMarks && diff?.combo == null" class="dc-panel text-sm">{{ t('dc.differentMarks') }}</p>
            <p v-else-if="diff" class="dc-panel text-sm tabular-nums">
              <strong>A − B</strong> · {{ t('dc.combo') }} {{ delta(diff.combo) }} · {{ t('dc.dps') }} {{ delta(diff.dps) }}
              · {{ t('dc.ttk') }} {{ delta(diff.timeToKill) }}
            </p>
            <div class="dc-tables" :class="{ paired: board.b }">
              <template v-for="score in scores" :key="score.title">
                <EstimateTable
                  v-if="score.output?.targets[selected]" :result="score.output.targets[selected]!"
                  :assumptions="score.output.assumptions" :title="score.title" :catalogue="catalogue"
                >
                  <p v-if="score.initial" class="text-sm tabular-nums">{{ t('dc.initial') }} · {{ score.initial }}</p>
                  <div v-if="score.mana" class="space-y-1 text-sm tabular-nums">
                    <p>{{ t('dc.manaPool', {
                      available: manaText(score.mana.available), max: manaText(score.mana.maximum),
                      base: manaText(score.mana.base), bonus: manaText(score.mana.bonus),
                    }) }}</p>
                    <p v-if="score.mana.short" role="alert" class="font-semibold">
                      {{ t('dc.manaShort', { cost: manaText(score.mana.cost!) }) }}
                    </p>
                    <p v-else-if="score.mana.cost == null">{{ t('dc.unknownCost') }}</p>
                  </div>
                  <div v-if="board.b" class="grid gap-1 text-sm">
                    <p>
                      {{ t('dc.level') }} {{ score.trial.attacker.level }} ·
                      {{ t('dc.cost', { gold: gold(score.trial.attacker.items, catalogue.items) ?? t('dc.unknown') }) }}
                    </p>
                    <div class="flex flex-wrap gap-1">
                      <img
                        v-for="(asset, i) in loadout(score.trial)" :key="i"
                        :src="asset.iconUrl" :alt="asset.name" :title="asset.name" class="size-6 rounded"
                      >
                    </div>
                    <p>{{ comboText(score.trial.combo, catalogue.items) || '—' }}</p>
                  </div>
                </EstimateTable>
                <p v-else class="dc-panel" role="alert">{{ t('dc.error') }}</p>
              </template>
            </div>
          </template>
        </section>
      </div>
    </div>
  </SharedPage>
</template>

<style>
.dc { container-type: inline-size; color: var(--ui-text-highlighted); }
.dc-layout { display: grid; gap: 1rem; align-items: start; grid-template-columns: minmax(18rem, 29%) minmax(0, 1fr); }
.dc-tables { display: grid; gap: .75rem; grid-template-columns: minmax(0, 1fr); }
.dc-tables.paired { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.dc-panel { background: var(--tm-pane); border: 1px solid var(--ui-border); border-radius: .875rem; padding: .875rem; }
.dc-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(6rem, 1fr)); gap: .5rem; align-items: end; }
.dc-input, .dc-btn {
  padding: .35rem .5rem;
  font-size: .875rem;
  line-height: 1.35;
  min-height: 2.25rem;
  color: var(--ui-text-highlighted);
  background: var(--ui-bg);
  border-radius: .5rem;
  border: 1px solid var(--ui-border-accented);
}
.dc-input { min-width: 0; max-width: 100%; }
.dc-input::placeholder { color: var(--ui-text-muted); opacity: 1; }
.dc-btn { cursor: pointer; display: inline-flex; justify-content: center; align-items: center; gap: .25rem; }
.dc-btn[aria-pressed=true] { box-shadow: inset 0 -3px var(--ui-primary); font-weight: 700; }
.dc-btn:disabled { cursor: default; border-style: dashed; color: var(--ui-text-muted); }
.dc .text-muted, .dc .text-dimmed { color: var(--ui-text); }
.dc .bg-elevated { background: var(--ui-bg); }
.dc .dc-panel { overflow-wrap: anywhere; }
.dc h1 { white-space: normal; overflow: visible; }
.dc-btn:enabled:hover { border-color: var(--ui-primary); }
.dc :focus-visible { outline: 2px solid var(--ui-primary); outline-offset: 2px; }
@container (max-width: 66rem) {
  .dc-layout:has(.paired) { grid-template-columns: minmax(0, 1fr); }
}
@container (max-width: 39rem) {
  .dc-layout { grid-template-columns: minmax(0, 1fr); }
}
@container (max-width: 34rem) {
  .dc-tables.paired { grid-template-columns: minmax(0, 1fr); }
}
</style>
