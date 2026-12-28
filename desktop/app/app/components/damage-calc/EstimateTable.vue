<script setup lang="ts">
import { getActiveLocale } from '#common/utils/i18n'
import { damageReason } from '~/utils/damage'
import type { DamageEvent, DamageLine, TargetResult } from '~/utils/damage/types'
import type { Catalogue } from './scenario'

const props = defineProps<{ result: TargetResult, assumptions: string[], title: string, catalogue: Catalogue }>()
const { t } = useT()
const locale = getActiveLocale()
const formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
const num = (value?: number | null) => value != null && Number.isFinite(value) ? formatter.format(value) : '—'
const reason = (key: string) => damageReason(key, locale)
const types = ['physical', 'magic', 'true'] as const
const lines = computed(() => [...props.result.lines, props.result.combo, props.result.fight])
const notes = computed(() => [...new Set([...props.assumptions, ...lines.value.flatMap(line => line.assumptions)])])
const events = computed(() => props.result.combo.events)
const commonReason = computed(() => {
  const code = props.result.combo.reason
  return code && lines.value.every(line => line.reason === code && line.state === 'unsupported') ? reason(code) : ''
})
const state = computed(() => {
  const rows = lines.value.filter(row => row.state !== 'unlearned')
  const supported = rows.filter(row => row.state !== 'unsupported')
  if (!supported.length) return 'unsupported'
  const whole = supported.length === rows.length && rows.every(row => row.coverage !== 'impact')
  return whole ? 'estimated' : 'partial'
})

function label(line: DamageLine | DamageEvent) {
  return ['fight', 'combo', 'item', 'AA'].includes(line.key) ? t('dc.' + line.key) : line.key
}
function eventLabel(event: DamageEvent) {
  const step = t('dc.step', { n: event.step + 1, key: label(event) })
  if (event.source === event.key) return step
  const id = Number(event.source)
  const name = /^\d+$/.test(event.source)
    ? props.catalogue.items[id]?.name || props.catalogue.runes[id]?.name || '#' + event.source
    : event.source
  return step + ' · ' + name
}
function explanation(line: DamageLine) {
  if (line.reason) return reason(line.reason)
  if (line.coverage === 'impact') return t('dc.impactOnly')
  return line.state === 'estimated' ? '' : t('dc.' + line.state)
}
</script>

<template>
  <section class="dc-panel estimate min-w-0 space-y-3">
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h3 class="font-display font-semibold">{{ title }}</h3>
      <span class="text-sm">{{ t('dc.' + state) }}</span>
    </div>
    <slot />
    <p v-if="commonReason" role="status" class="font-semibold">{{ commonReason }}</p>
    <dl class="grid grid-cols-3 gap-1 rounded-lg bg-elevated p-2 text-sm tabular-nums">
      <div>
        <dt>{{ t('dc.combo') }}</dt>
        <dd class="text-lg font-semibold">{{ num(result.combo.total) }}</dd>
      </div>
      <div>
        <dt>{{ t('dc.dps') }}</dt>
        <dd class="text-lg font-semibold">{{ num(result.fight.dps) }}</dd>
      </div>
      <div>
        <dt>{{ t('dc.ttk') }}</dt>
        <dd class="text-lg font-semibold">{{ num(result.fight.timeToKill) }}</dd>
      </div>
    </dl>
    <p v-if="result.combo.coverage === 'impact'" class="text-sm font-semibold">{{ t('dc.combo') }} · {{ t('dc.impactOnly') }}</p>
    <p v-if="!commonReason && result.fight.timeToKill == null" class="text-sm">
      {{ t('dc.ttk') }} · {{ explanation(result.fight) || t('dc.noTime') }}
    </p>
    <div>
      <table class="w-full text-sm tabular-nums">
        <caption class="sr-only">{{ t('dc.split') }}</caption>
        <thead>
          <tr>
            <th>{{ t('dc.action') }}</th>
            <th v-for="type in types" :key="type">
              <span class="dot" :class="type" />{{ t('damage.meter.' + type) }}
            </th>
            <th>{{ t('dc.total') }}</th>
            <th>{{ t('dc.lost') }}</th>
            <th>{{ t('dc.percent') }}</th>
          </tr>
        </thead>
        <tbody v-for="(line, i) in lines" :key="i" class="border-t border-default">
          <tr :class="{ 'font-bold bg-elevated': line.key === 'combo' }">
            <th scope="row">{{ label(line) }}</th>
            <td v-for="type in types" :key="type">
              <span class="mini" aria-hidden="true"><span class="dot" :class="type" />{{ t('damage.meter.' + type) }}</span>
              {{ num(line.byType?.[type]) }}
            </td>
            <td><span class="mini" aria-hidden="true">{{ t('dc.total') }}</span>{{ num(line.total) }}</td>
            <td><span class="mini" aria-hidden="true">{{ t('dc.lost') }}</span>{{ num(line.healthLost) }}</td>
            <td><span class="mini" aria-hidden="true">{{ t('dc.percent') }}</span>{{ line.healthLostPercent == null ? '—' : num(100 * line.healthLostPercent) + '%' }}</td>
          </tr>
          <tr v-if="!commonReason && explanation(line) && !(line.key === 'fight' && result.fight.timeToKill == null)">
            <td colspan="7" class="!whitespace-normal !pt-0">
              <span v-if="line.state === 'unsupported' && line.reason">{{ t('dc.unsupported') }} · </span>{{ explanation(line) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <details v-if="events.length">
      <summary class="cursor-pointer text-sm font-semibold">{{ t('dc.events') }}</summary>
      <div>
        <table class="w-full text-sm tabular-nums">
          <thead>
            <tr>
              <th>{{ t('dc.time') }}</th><th>{{ t('dc.action') }}</th><th>{{ t('dc.raw') }}</th>
              <th>{{ t('dc.total') }}</th><th>{{ t('dc.absorbed') }}</th><th>{{ t('dc.lost') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(event, i) in events" :key="i">
              <td><span class="mini">{{ t('dc.time') }}</span>{{ num(event.time) }}</td>
              <td><span class="mini">{{ t('dc.action') }}</span>{{ eventLabel(event) }} · {{ t('damage.meter.' + event.type) }}</td>
              <td><span class="mini">{{ t('dc.raw') }}</span>{{ num(event.raw) }}</td>
              <td><span class="mini">{{ t('dc.total') }}</span>{{ num(event.damage) }}</td>
              <td><span class="mini">{{ t('dc.absorbed') }}</span>{{ num(event.absorbed) }}</td>
              <td><span class="mini">{{ t('dc.lost') }}</span>{{ num(event.healthLost) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
    <div v-if="notes.length" class="space-y-1 text-sm">
      <h4 class="font-semibold">{{ t('dc.assumptions') }}</h4>
      <ul class="list-disc space-y-1 pl-4">
        <li v-for="note in notes" :key="note">{{ reason(note) }}</li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.estimate { container-type: inline-size; overflow-wrap: anywhere; }
.mini { display: none; }
th, td { padding: .4rem .32rem; text-align: right; }
th:first-child, td:first-child { text-align: left; }
.dot { display: inline-block; width: .55rem; height: .55rem; border-radius: 50%; margin-right: .25rem; }
.physical { background: var(--color-stat-ad); }
.magic { background: var(--color-stat-ap); }
.true { background: var(--color-stat-true); }
@container (max-width: 35rem) {
  thead { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; }
  table, tbody { display: block; }
  tr { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
  th, td[colspan] { grid-column: 1 / -1; }
  .mini { display: block; font-size: .8125rem; font-weight: 400; }
  th, td { padding: .25rem; }
  tbody { padding-block: .375rem; }
}
@container (max-width: 18rem) {
  tr { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  dl { grid-template-columns: 1fr; }
}
</style>
