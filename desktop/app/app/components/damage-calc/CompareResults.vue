<script setup lang="ts">
import type { ChampionStaticData } from '#shared/types/static-data'
import type { ActionKey, DamageAttacker, DamageComparison, DamageLine, FightResult, RotationResult, TargetResult } from '~/utils/damage/types'
import { startingForm } from './forms'
import ActionIcon from './ActionIcon.vue'
import ResultCell from './ResultCell.vue'
import { action, leftOut, leftOutText, percent, resultState, signed, tenth, timeToKillText, whole } from './results'
import type { Catalogue } from './scenario'

interface ComparedSide {
  attacker?: DamageAttacker
  title: string
  result: TargetResult
  statics?: ChampionStaticData | null
  spells?: number[]
}

const props = defineProps<{
  a: ComparedSide
  b: ComparedSide
  difference?: DamageComparison['differences'][number]
  /** False when the two sides were not measured against the same target. */
  comparable: boolean
  catalogue: Catalogue
}>()
const { t } = useT()
const sides = computed(() => [props.a, props.b])
const order: ActionKey[] = ['P', 'Q', 'W', 'E', 'R', 'AA', 'D', 'F']

const comboMax = computed(() => Math.max(0, ...sides.value.map(side => side.result.combo.total ?? 0)))
const lineMax = computed(() => Math.max(0, ...sides.value.flatMap(side => side.result.lines.map(line => line.total ?? 0))))

// A single impact against a full cast is not a difference.
const alike = (a?: DamageLine, b?: DamageLine) => (a?.coverage === 'impact') === (b?.coverage === 'impact')

function gap(a: DamageLine | undefined, b: DamageLine | undefined) {
  if (!props.comparable || a?.total == null || b?.total == null) return null
  return alike(a, b) ? a.total - b.total : null
}
const comboGap = computed(() => alike(props.a.result.combo, props.b.result.combo) ? props.difference?.combo : null)

/** Who is ahead, in words: never the sign or a colour alone. */
function lead(value: number | null | undefined, digits: number, key: 'ahead' | 'killsFirst' = 'ahead') {
  if (value == null) return t('dc.noComparison')
  const rounded = Number(value.toFixed(digits))
  if (!rounded) return t('dc.tie')
  return t('dc.' + key, { side: (key === 'ahead' ? rounded > 0 : rounded < 0) ? 'A' : 'B' })
}

function kill(value: number | null | undefined, a: FightResult, b: FightResult) {
  if (value != null) return { value: signed(value, 2) + ' s', words: lead(value, 2, 'killsFirst') }
  let words = t('dc.noComparison')
  if (props.comparable && a.duration === b.duration) {
    if (a.timeToKill != null && b.reason === 'horizon') words = t('dc.killsFirst', { side: 'A' })
    else if (b.timeToKill != null && a.reason === 'horizon') words = t('dc.killsFirst', { side: 'B' })
    else if (a.reason === 'horizon' && b.reason === 'horizon') words = t('dc.neither')
  }
  return { value: '', words }
}

// A rotation the engine could not play whole, against a whole one, says nothing of who is ahead.
const cut = (rotation: RotationResult, side: ComparedSide) =>
  rotation.assumptions.includes('rotationPartial') || leftOut(rotation, side.spells).some(row => row.reason)

// Attacks alone, then with abilities once both sides have a rotation.
const fights = computed(() => {
  const { a, b, difference } = props
  const attacks = {
    dps: 'dc.dps', ttk: 'dc.ttk', from: 'dc.fromFirstHit', sides: [a.result.fight, b.result.fight] as const,
    dpsGap: difference?.dps, ttkGap: difference?.timeToKill, notes: ['', ''], uneven: false,
  }
  const [first, second] = [a.result.rotation, b.result.rotation]
  if (!first || !second) return [attacks]
  return [{
    dps: 'dc.rotationDps', ttk: 'dc.rotationTtk', from: 'dc.fromFirstAction', sides: [first, second] as const,
    dpsGap: difference?.rotationDps, ttkGap: difference?.rotationTimeToKill,
    notes: [first, second].map((rotation, i) => leftOutText(rotation, { ...sides.value[i]!, catalogue: props.catalogue })),
    uneven: cut(first, a) !== cut(second, b),
  }, attacks]
})
const compared = computed(() => fights.value.map(row => ({
  ...row,
  dpsGap: !row.uneven && alike(...row.sides) ? row.dpsGap : null,
  kill: row.uneven ? { value: '', words: t('dc.noComparison') } : kill(row.ttkGap, ...row.sides),
})))

const rows = computed(() => order.flatMap((key) => {
  const [a, b] = sides.value.map(side => side.result.lines.find(line => line.key === key))
  if (!a && !b) return []
  const [first, second] = sides.value.map(side => action(key, { ...side, catalogue: props.catalogue }))
  const same = first!.name === second!.name
  return [{
    key, a, b, gap: gap(a, b),
    name: same ? first!.name : first!.short || first!.name,
    icons: same ? [first!] : [first!, second!],
  }]
}))
</script>

<template>
  <section class="dc-panel min-w-0 space-y-2">
    <h2 class="font-display font-semibold">{{ t('dc.comparison') }}</h2>
    <slot name="combo" />
    <table class="compare w-full text-sm">
      <caption class="sr-only">{{ t('dc.split') }}</caption>
      <thead>
        <tr>
          <th scope="col"><span class="sr-only">{{ t('dc.action') }}</span></th>
          <th v-for="(side, i) in sides" :key="i" scope="col">
            {{ side.title }}
            <span v-if="startingForm(side.attacker)"> · {{ t('dc.option.' + startingForm(side.attacker)) }}</span>
            <span class="block text-xs font-normal">{{ t('dc.' + resultState(side.result)) }}</span>
          </th>
          <th scope="col">{{ t('dc.difference') }}</th>
        </tr>
      </thead>
      <tbody class="border-t border-default">
        <tr>
          <th scope="row">{{ t('dc.comboDamage') }}</th>
          <td v-for="(side, i) in sides" :key="i">
            <ResultCell :line="side.result.combo" :max="comboMax" :catalogue="catalogue" big />
          </td>
          <td>
            <strong class="block text-lg tabular-nums">{{ signed(comboGap, 0) }}</strong>
            <span class="text-xs">{{ lead(comboGap, 0) }}</span>
          </td>
        </tr>
        <template v-for="row in compared" :key="row.dps">
          <tr>
            <th scope="row">{{ t(row.dps) }}</th>
            <td v-for="(fight, i) in row.sides" :key="i" class="tabular-nums">
              <strong>{{ tenth(fight.dps) }}</strong>
              <span v-if="fight.coverage === 'impact'" class="block text-xs font-semibold">{{ t('dc.impactOnly') }}</span>
              <span v-if="row.notes[i]" class="block text-xs font-semibold">{{ row.notes[i] }}</span>
              <span v-if="fight.total != null" class="block text-xs">
                {{ t('dc.damageValue', { value: whole(fight.total) }) }}<template v-if="fight.healthLostPercent != null">
                  · {{ t('dc.percentLife', { percent: percent(fight.healthLostPercent) }) }}
                </template>
              </span>
            </td>
            <td>
              <strong class="block tabular-nums">{{ signed(row.dpsGap, 1) }}</strong>
              <span class="text-xs">{{ lead(row.dpsGap, 1) }}</span>
            </td>
          </tr>
          <tr>
            <th scope="row">{{ t(row.ttk) }}</th>
            <td v-for="(fight, i) in row.sides" :key="i" class="tabular-nums">
              {{ timeToKillText(fight, catalogue) }}
              <span v-if="fight.timeToKill != null" class="block text-xs">{{ t(row.from) }}</span>
            </td>
            <td>
              <strong v-if="row.kill.value" class="block tabular-nums">{{ row.kill.value }}</strong>
              <span class="text-xs">{{ row.kill.words }}</span>
            </td>
          </tr>
        </template>
      </tbody>
      <tbody class="border-t-2 border-default">
        <tr>
          <th scope="colgroup" colspan="4" class="!font-normal text-xs">{{ t('dc.isolated') }}</th>
        </tr>
        <tr v-for="row in rows" :key="row.key" class="border-t border-default">
          <th scope="row">
            <span class="flex flex-wrap items-center gap-1">
              <ActionIcon v-for="(icon, i) in row.icons" :key="i" :short="icon.short" :icon-url="icon.iconUrl" :attack="icon.attack" />
              <span class="min-w-0">{{ row.name }}</span>
            </span>
          </th>
          <td><ResultCell :line="row.a" :max="lineMax" :catalogue="catalogue" /></td>
          <td><ResultCell :line="row.b" :max="lineMax" :catalogue="catalogue" /></td>
          <td>
            <strong class="block tabular-nums">{{ signed(row.gap, 0) }}</strong>
            <span class="text-xs">{{ lead(row.gap, 0) }}</span>
          </td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
.compare { table-layout: fixed; overflow-wrap: anywhere; }
th, td { padding: .3rem .25rem; text-align: left; vertical-align: top; }
thead th:first-child { width: 26%; }
thead th:last-child { width: 20%; }
</style>
