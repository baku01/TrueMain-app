<script setup lang="ts">
import type { DamageEvent, TargetResult } from '~/utils/damage/types'
import { reasonText } from './reasons'
import { seconds, whole } from './results'
import type { Catalogue } from './scenario'

const props = defineProps<{ result: TargetResult, assumptions: string[], catalogue: Catalogue }>()
const { t } = useT()
const tables = computed(() => [
  { title: 'dc.events', events: props.result.combo.events },
  { title: 'dc.rotationEvents', events: props.result.rotation?.events ?? [] },
].filter(table => table.events.length))
const codes = computed(() => {
  const { lines: each, combo, fight, rotation } = props.result
  const lines = [...each, combo, fight, ...rotation ? [rotation] : []]
  return [...new Set([...props.assumptions, ...lines.flatMap(line => line.assumptions)])]
})
// A value no patch file carries is a caveat about these numbers: it never starts collapsed.
const text = (wiki: boolean) => codes.value.filter(code => code.startsWith('wiki') === wiki)
  .map(code => reasonText(code, props.catalogue))
const caveats = computed(() => text(true))
const notes = computed(() => text(false))

// An execution is not damage, so it has no type. A stored share has its own tag.
function eventKind(event: DamageEvent) {
  if (event.execute) return t('dc.execute')
  const type = t('damage.meter.' + event.type)
  return event.stored ? type + ' · ' + t('dc.stored') : type
}

function eventLabel(event: DamageEvent) {
  const key = ['item', 'AA'].includes(event.key) ? t('dc.' + event.key) : event.key
  const step = t('dc.step', { n: event.step + 1, key })
  if (event.source === event.key) return step
  const id = Number(event.source)
  const name = /^\d+$/.test(event.source)
    ? props.catalogue.items[id]?.name || props.catalogue.runes[id]?.name || '#' + event.source
    : event.source
  return step + ' · ' + name
}
</script>

<template>
  <div class="details space-y-2 text-sm">
    <ul v-if="caveats.length" class="list-disc space-y-1 pl-4 font-semibold">
      <li v-for="note in caveats" :key="note">{{ note }}</li>
    </ul>
    <details v-for="table in tables" :key="table.title">
      <summary class="cursor-pointer font-semibold">{{ t(table.title) }}</summary>
      <table class="w-full tabular-nums">
        <thead>
          <tr>
            <th>{{ t('dc.time') }}</th><th>{{ t('dc.action') }}</th><th>{{ t('dc.raw') }}</th>
            <th>{{ t('dc.total') }}</th><th>{{ t('dc.absorbed') }}</th><th>{{ t('dc.lost') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(event, i) in table.events" :key="i">
            <td><span class="mini">{{ t('dc.time') }}</span>{{ seconds(event.time) }}</td>
            <td><span class="mini">{{ t('dc.action') }}</span>{{ eventLabel(event) }} · {{ eventKind(event) }}</td>
            <td><span class="mini">{{ t('dc.raw') }}</span>{{ whole(event.execute ? null : event.raw) }}</td>
            <td><span class="mini">{{ t('dc.total') }}</span>{{ whole(event.execute ? null : event.damage) }}</td>
            <td><span class="mini">{{ t('dc.absorbed') }}</span>{{ whole(event.absorbed) }}</td>
            <td><span class="mini">{{ t('dc.lost') }}</span>{{ whole(event.healthLost) }}</td>
          </tr>
        </tbody>
      </table>
    </details>
    <details v-if="notes.length">
      <summary class="cursor-pointer truncate">
        <span class="font-semibold">{{ t('dc.assumptions') }} ({{ notes.length }})</span> · {{ notes[0] }}
      </summary>
      <ul class="mt-1 list-disc space-y-1 pl-4">
        <li v-for="note in notes" :key="note">{{ note }}</li>
      </ul>
    </details>
  </div>
</template>

<style scoped>
.details { container-type: inline-size; min-width: 0; overflow-wrap: anywhere; }
.mini { display: none; }
th, td { padding: .3rem; text-align: right; }
th:nth-child(2), td:nth-child(2) { text-align: left; }
@container (max-width: 35rem) {
  thead { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; }
  table, tbody { display: block; }
  tr { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); padding-block: .25rem; }
  .mini { display: block; font-size: .8125rem; font-weight: 600; }
}
</style>
