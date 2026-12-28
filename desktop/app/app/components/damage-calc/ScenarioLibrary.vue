<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import { boardLink, inspectBoard, maxBytes } from './exchange'
import { comboText, copy, knownIds, type Board, type Catalogue } from './scenario'

const props = defineProps<{
  board: Board
  valid: boolean
  catalogue: Catalogue
  ready: boolean
  verifyMana?: (value: Board) => Promise<string | undefined>
}>()
const emit = defineEmits<{ open: [value: Board] }>()
const { t } = useT()
const key = 'truemain.damage.library.v1'
const library = ref<{ name: string, value: Board }[]>([])
const name = ref('')
const input = ref('')
const message = ref('')
const preview = ref<Board | null>(null)
let revision = 0
onBeforeUnmount(() => { revision++ })
const file = ref<HTMLInputElement>()
const available = computed(() => preview.value && props.ready && knownIds(preview.value, props.catalogue))
const champion = (id: number) => props.catalogue.champions.find(c => c.championId === id)?.name ?? '#' + id

onMounted(() => {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]')
    if (!Array.isArray(saved) || saved.length > 25) throw new Error('Invalid library')
    for (const entry of saved) {
      const value = inspectBoard(JSON.stringify(entry?.value) ?? '')
      if (typeof value === 'string') message.value = value
      else if (typeof entry?.name === 'string') library.value.push({ name: entry.name.slice(0, 60), value })
    }
  }
  catch {
    message.value = 'storageError'
  }
})

function write(next: typeof library.value, status: string) {
  try {
    localStorage.setItem(key, JSON.stringify(next))
    library.value = next
    message.value = status
  }
  catch {
    message.value = 'storageError'
  }
}

function save() {
  if (!props.valid || !name.value.trim() || library.value.length >= 25) return
  write([{ name: name.value.trim(), value: copy(props.board) }, ...library.value], 'saved')
}

function selectPreview(value: Board | null, status = '') {
  revision++
  preview.value = value
  message.value = status
}

function inspect(raw: string) {
  const value = inspectBoard(raw)
  if (typeof value === 'string') selectPreview(null, value)
  else selectPreview(value)
}

async function readFile(event: Event) {
  const element = event.target as HTMLInputElement
  const source = element.files?.[0]
  element.value = ''
  if (!source) return
  selectPreview(null)
  const request = revision
  try {
    const raw = source.size <= maxBytes ? await source.text() : ''
    if (revision === request) inspect(raw)
  }
  catch {
    if (revision === request) inspect('')
  }
}

async function apply() {
  if (!available.value || !preview.value) return
  const value = { ...preview.value, patch: props.board.patch }
  if (props.verifyMana && (value.a.attacker.mana != null || value.b?.attacker.mana != null)) {
    const request = ++revision
    message.value = 'loading'
    const issue = await props.verifyMana(value).catch(() => 'verifyMana')
    if (revision !== request) return
    if (issue) {
      message.value = issue
      return
    }
  }
  emit('open', value)
  selectPreview(null, 'opened')
  input.value = ''
}

async function share() {
  const link = boardLink(props.board)
  const request = revision
  try {
    await navigator.clipboard.writeText(link)
    if (revision === request) message.value = 'copied'
  }
  catch {
    if (revision !== request) return
    input.value = link
    selectPreview(null, 'manualCopy')
  }
}

function download() {
  try {
    const url = URL.createObjectURL(new Blob([JSON.stringify(props.board)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'truemain-damage-' + props.board.patch + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  catch {
    message.value = 'fileError'
  }
}
</script>

<template>
  <div class="grid gap-3 text-sm">
    <div class="flex flex-wrap gap-2">
      <input v-model="name" class="dc-input min-w-0 flex-1" :placeholder="t('dc.name')" :aria-label="t('dc.name')" maxlength="60">
      <button class="dc-btn" :disabled="!valid || !name.trim() || library.length >= 25" @click="save">
        {{ t('dc.save') }} {{ library.length }}/25
      </button>
    </div>
    <ul v-if="library.length" class="max-h-48 space-y-1 overflow-auto">
      <li v-for="(entry, i) in library" :key="i" class="flex gap-1">
        <button class="dc-btn min-w-0 flex-1 break-words" @click="selectPreview(entry.value)">{{ entry.name }}</button>
        <button class="dc-btn" :aria-label="t('dc.removeName', { name: entry.name })" @click="write(library.filter((_, j) => j !== i), 'removed')">
          <UIcon name="i-tabler-trash" />
        </button>
      </li>
    </ul>
    <p>{{ t('dc.shareHint') }}</p>
    <div class="flex flex-wrap gap-2">
      <button class="dc-btn" :disabled="!valid" @click="share">{{ t('dc.copy') }}</button>
      <button class="dc-btn" :disabled="!valid" @click="download">{{ t('dc.export') }}</button>
      <button class="dc-btn" @click="file?.click()">{{ t('dc.import') }}</button>
      <input ref="file" hidden type="file" accept=".json,application/json" :aria-label="t('dc.import')" @change="readFile">
    </div>
    <textarea
      v-model="input" class="dc-input" :placeholder="t('dc.paste')" :aria-label="t('dc.paste')"
      :maxlength="maxBytes + 1" @input="selectPreview(null)"
    />
    <button class="dc-btn" :disabled="!input" @click="inspect(input)">{{ t('dc.preview') }}</button>
    <p v-if="message" role="status">{{ t('dc.' + message) }}</p>
    <div v-if="preview" class="grid gap-2 rounded-lg bg-elevated p-3">
      <strong>{{ t('dc.preview') }} · {{ t('dc.patch', { patch: preview.patch }) }}</strong>
      <p>A · {{ champion(preview.a.attacker.championId) }} · {{ comboText(preview.a.combo, catalogue.items) }}</p>
      <p v-if="preview.b">B · {{ champion(preview.b.attacker.championId) }} · {{ comboText(preview.b.combo, catalogue.items) }}</p>
      <p>{{ t('dc.targets') }} · {{ preview.targets.length }}</p>
      <p v-if="!ready">{{ t('dc.needCatalogue') }}</p>
      <p v-else-if="!available">{{ t('dc.unknownIds') }}</p>
      <p v-else-if="preview.patch !== board.patch">{{ t('dc.migrate', { patch: board.patch }) }}</p>
      <button class="dc-btn" :disabled="!available || message === 'loading'" @click="apply">{{ t('dc.replace') }}</button>
    </div>
  </div>
</template>
