<script setup lang="ts">
/**
 * An ability's rank as the game draws it: a zero, then one dot per point.
 * A radio group like `AppSegmented`: one tab stop, arrows move and wrap,
 * Home and End jump to the ends.
 */
const props = withDefaults(defineProps<{ label: string, min?: number, max: number }>(), { min: 0 })
const model = defineModel<number>({ required: true })
const { t } = useT()
const values = computed(() => Array.from({ length: props.max - props.min + 1 }, (_, i) => i + props.min))

function onKeydown(event: KeyboardEvent) {
  const count = values.value.length
  const index = model.value - props.min
  const next = ({
    ArrowRight: (index + 1) % count,
    ArrowUp: (index + 1) % count,
    ArrowLeft: (index - 1 + count) % count,
    ArrowDown: (index - 1 + count) % count,
    Home: 0,
    End: count - 1,
  } as Record<string, number>)[event.key]
  if (next === undefined) return
  event.preventDefault()
  model.value = values.value[next]!
  const target = (event.currentTarget as HTMLElement).parentElement?.children[next]
  if (target instanceof HTMLElement) target.focus()
}
</script>

<template>
  <div class="flex items-center" role="radiogroup" :aria-label="label">
    <button
      v-for="value in values" :key="value" type="button" role="radio" class="rank"
      :aria-checked="model === value" :aria-label="value ? String(value) : t('dc.rankZero')"
      :title="value ? undefined : t('dc.rankZero')" :tabindex="(values.includes(model) ? model : min) === value ? 0 : -1"
      @click="model = value" @keydown="onKeydown"
    >
      <span v-if="value" aria-hidden="true" class="dot" :class="{ filled: value <= model }" />
      <UIcon v-else name="i-tabler-ban" class="zero size-3.5" :class="{ unset: !model }" />
    </button>
  </div>
</template>

<style scoped>
.rank { display: inline-flex; width: 1.5rem; height: 1.75rem; align-items: center; justify-content: center; cursor: pointer; border-radius: .25rem; }
.rank:hover { background: var(--ui-bg); }
.dot { width: .75rem; height: .75rem; border-radius: 50%; border: 2px solid var(--ui-text-muted); }
.dot.filled { background: var(--ui-primary); border-color: var(--ui-primary); }
.zero { color: var(--ui-text-muted); }
.zero.unset { color: var(--ui-primary); }
</style>
