<script setup lang="ts">
import { getActiveLocale } from '#common/utils/i18n'
import { prefillMarks } from '~/components/damage-calc/defaults'
import { copy, marksKey, minorPatch, resetSpeeds, scenario, type Side, type Trial } from '~/components/damage-calc/scenario'
import { hasBuildSpeed, optionName, startingOptions } from '~/components/damage-calc/starting'
import { manaBudget } from '~/components/damage-calc/mana'
import { whole } from '~/components/damage-calc/results'
import AttackerEditor from '~/components/damage-calc/AttackerEditor.vue'
import InitialFields from '~/components/damage-calc/InitialFields.vue'
import ComboEditor from '~/components/damage-calc/ComboEditor.vue'
import ComboStrip from '~/components/damage-calc/ComboStrip.vue'
import CompareResults from '~/components/damage-calc/CompareResults.vue'
import NumberField from '~/components/damage-calc/NumberField.vue'
import EstimateTable from '~/components/damage-calc/EstimateTable.vue'
import ResultDetails from '~/components/damage-calc/ResultDetails.vue'
import RotationEditor from '~/components/damage-calc/RotationEditor.vue'
import SideNotes from '~/components/damage-calc/SideNotes.vue'
import TargetEditor from '~/components/damage-calc/TargetEditor.vue'
import BuildSearch from '~/components/damage-calc/BuildSearch.vue'
import ScenarioLibrary from '~/components/damage-calc/ScenarioLibrary.vue'
import PatchNotice from '~/components/damage-calc/PatchNotice.vue'

const { t } = useT()
const {
  board, side, current, selected, enemy, catalogue, details, data, results, valid,
  open, compare, discardB, addTarget, removeTarget, retry, failure, pending, rosterError, engineItems,
  catalogueError, cataloguePending, partialData, invalid, championStatic, canShare, verifyMana,
  choice, patchFailed, unchecked,
} = useDamageScenario()
const tabs = ['attacker', 'target', 'combo', 'rotation', 'search'] as const
// The scenario library opens from the header, not from a second button among the tabs.
const tab = ref<typeof tabs[number] | 'library'>('attacker')
const attacker = computed(() => current.value.attacker)
const automaticSpeed = computed(() => hasBuildSpeed(attacker.value, data.value))
const name = (id?: number) => catalogue.value.champions.find(c => c.championId === id)?.name || '#' + id
const diff = computed(() => results.value?.differences?.[selected.value])
const differentMarks = computed(() => !!board.value.b && JSON.stringify(enemy.value.marks ?? []) !== JSON.stringify(enemy.value.marksB ?? []))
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
    const result = output?.targets[selected.value]
    const statics = championStatic(id)
    const mana = manaBudget(trial, result?.mana, data.value?.champions[id], statics)
    const changed = !!data.value?.champions[id]?.changes?.length
    return {
      key, trial, result, statics, mana, changed, spells: trial.attacker.spells, attacker: trial.attacker,
      assumptions: output?.assumptions ?? [], initial: initialSummary(trial, key),
      title: key.toUpperCase() + ' · ' + name(id),
    }
  }
  return b ? [score(a, 'a'), score(b, 'b')] : [score(a, 'a')]
})
const activeMana = computed(() => scores.value[side.value === 'a' ? 0 : 1]?.mana)
const compared = computed(() => {
  const [a, b] = scores.value
  return a?.result && b?.result ? { a: { ...a, result: a.result }, b: { ...b, result: b.result } } : null
})
const source = (score: typeof scores.value[number]) => ({
  catalogue: catalogue.value, statics: score.statics, spells: score.spells, attacker: score.attacker,
})

function editCombo(key: Side) {
  side.value = key
  tab.value = 'combo'
}
function editRotation(key: Side) {
  side.value = key
  tab.value = 'rotation'
}
function championChanged() {
  delete current.value.rotation
  for (const opponent of board.value.targets) {
    Reflect.deleteProperty(opponent, marksKey(side.value))
    prefillMarks(opponent, current.value.attacker.championId, side.value)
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
        <strong class="text-sm">{{ t('dc.estimated') }} · {{ t('dc.patch', { patch: choice?.patch || '…' }) }}</strong>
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
      <PatchNotice v-if="choice" :choice="choice" />
      <div v-if="unchecked" class="dc-panel flex flex-wrap items-center justify-between gap-2 text-sm">
        {{ t('dc.unchecked') }}
        <button class="dc-btn" @click="retry">{{ t('dc.retry') }}</button>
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
          <h2 v-if="tab === 'library'" class="font-display font-semibold">{{ t('dc.library') }}</h2>
          <AttackerEditor
            v-if="tab === 'attacker'" :model-value="current" :catalogue="catalogue" :statics="details" :data="data"
            :mana="activeMana" :side="side" :name="name(attacker.championId)" @champion="championChanged"
          />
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
            v-else-if="tab === 'combo'" :key="side" :model-value="current" :catalogue="catalogue" :statics="details"
            :automatic-speed="automaticSpeed"
          />
          <RotationEditor
            v-else-if="tab === 'rotation'" :key="side + selected" :model-value="current" :catalogue="catalogue"
            :statics="details" :data="data" :automatic-speed="automaticSpeed"
            :result="scores[side === 'a' ? 0 : 1]?.result?.rotation"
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
          <div v-if="patchFailed" role="alert" class="dc-panel flex flex-wrap justify-between gap-2">
            {{ t('dc.patchError') }}
            <button class="dc-btn" @click="retry">{{ t('dc.retry') }}</button>
          </div>
          <div v-else-if="!board.patch || pending || cataloguePending" class="dc-panel" role="status">
            {{ t(rosterError ? 'dc.catalogueError' : 'dc.loading') }}
          </div>
          <p v-else-if="invalid" class="dc-panel" role="alert">{{ t('dc.' + invalid) }}</p>
          <div v-else-if="failure || !results" role="alert" class="dc-panel flex flex-wrap justify-between gap-2">
            {{ t('dc.error') }}
            <button class="dc-btn" @click="retry">{{ t('dc.retry') }}</button>
          </div>
          <template v-else>
            <template v-for="score in scores" :key="score.key">
              <p v-if="score.changed" class="dc-panel text-sm font-semibold">
                {{ (board.b ? score.title + ': ' : '') + t('dc.championChanged', { patch: minorPatch(board.patch) }) }}
              </p>
              <p v-if="score.mana?.short" role="alert" class="dc-panel text-sm font-semibold">
                {{ (board.b ? score.title + ': ' : '') + t('dc.manaShort', { cost: whole(score.mana.cost) }) }}
              </p>
            </template>
            <template v-if="board.b">
              <p v-if="differentMarks && diff?.combo == null" class="dc-panel text-sm">{{ t('dc.differentMarks') }}</p>
              <CompareResults
                v-if="compared" :a="compared.a" :b="compared.b" :difference="diff" :comparable="!differentMarks"
                :catalogue="catalogue"
              >
                <template #combo>
                  <div class="flex flex-wrap items-end gap-2">
                    <ComboStrip
                      v-for="score in scores" :key="score.key" :combo="score.trial.combo" :source="source(score)"
                      :label="t('dc.editCombo', { side: score.key.toUpperCase() })" @edit="editCombo(score.key)"
                    />
                    <NumberField v-model="board.duration" :label="t('dc.window')" :min="1" :max="120" class="ml-auto w-32" />
                  </div>
                </template>
              </CompareResults>
              <p v-else class="dc-panel" role="alert">{{ t('dc.error') }}</p>
              <section v-for="score in scores" :key="score.key" class="dc-panel min-w-0 space-y-2">
                <h3 class="font-display font-semibold">{{ score.title }}</h3>
                <SideNotes :trial="score.trial" :catalogue="catalogue" :initial="score.initial" :mana="score.mana" compared />
                <button class="dc-btn" @click="editRotation(score.key)">
                  {{ t('dc.editOrder') }} {{ score.key.toUpperCase() }}
                </button>
                <ResultDetails
                  v-if="score.result" :result="score.result" :assumptions="score.assumptions" :catalogue="catalogue"
                />
              </section>
            </template>
            <template v-for="score in scores" v-else :key="score.key">
              <EstimateTable
                v-if="score.result" :result="score.result" :assumptions="score.assumptions" :title="score.title"
                :attacker="score.attacker"
                :catalogue="catalogue" :statics="score.statics" :spells="score.spells" :custom-order="!!score.trial.rotation"
              >
                <template #combo>
                  <ComboStrip
                    :combo="score.trial.combo" :source="source(score)"
                    :label="t('dc.editCombo', { side: score.key.toUpperCase() })" @edit="editCombo(score.key)"
                  />
                </template>
                <template #rotation>
                  <button class="dc-btn" @click="editRotation(score.key)">{{ t('dc.editOrder') }}</button>
                </template>
                <template #window>
                  <NumberField v-model="board.duration" :label="t('dc.window')" :min="1" :max="120" class="w-32" />
                </template>
                <SideNotes :trial="score.trial" :catalogue="catalogue" :initial="score.initial" :mana="score.mana" />
              </EstimateTable>
              <p v-else class="dc-panel" role="alert">{{ t('dc.error') }}</p>
            </template>
          </template>
        </section>
      </div>
    </div>
  </SharedPage>
</template>

<style>
.dc { container-type: inline-size; color: var(--ui-text-highlighted); }
.dc-layout { display: grid; gap: 1rem; align-items: start; grid-template-columns: minmax(20rem, 31%) minmax(0, 1fr); }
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
/* The arrow keys still step: only the browser's own arrows go. */
.dc input[type=number] { appearance: textfield; }
.dc input[type=number]::-webkit-inner-spin-button, .dc input[type=number]::-webkit-outer-spin-button { appearance: none; margin: 0; }
.dc select.dc-input {
  appearance: none;
  padding-right: 1.75rem;
  background-image: linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%);
  background-position: calc(100% - .9rem) 50%, calc(100% - .6rem) 50%;
  background-size: .3rem .3rem;
  background-repeat: no-repeat;
}
.dc-btn { cursor: pointer; display: inline-flex; justify-content: center; align-items: center; gap: .25rem; }
.dc-btn[aria-pressed=true] { box-shadow: inset 0 -3px var(--ui-primary); font-weight: 700; }
.dc-btn:disabled { cursor: default; border-style: dashed; color: var(--ui-text-muted); }
.dc .text-muted, .dc .text-dimmed { color: var(--ui-text); }
.dc .bg-elevated { background: var(--ui-bg); }
.dc .dc-panel { overflow-wrap: anywhere; }
.dc h1 { white-space: normal; overflow: visible; }
.dc-btn:enabled:hover { border-color: var(--ui-primary); }
.dc :focus-visible { outline: 2px solid var(--ui-primary); outline-offset: 2px; }
@container (max-width: 39rem) {
  .dc-layout { grid-template-columns: minmax(0, 1fr); }
}
</style>
