<script setup lang="ts">
const props = defineProps<{
  label: string
  options: Record<number, { id: number, name: string, iconUrl: string }>
  disabled?: boolean
}>()
const emit = defineEmits<{ add: [id: number] }>()
const entries = computed(() => Object.values(props.options)
  .map(item => ({ value: item.id, label: item.name, iconUrl: item.iconUrl }))
  .sort((a, b) => a.label.localeCompare(b.label)))
const revision = ref(0)

function choose(option: { value: number } | undefined) {
  if (!option) return
  emit('add', option.value)
  revision.value++
}
</script>

<template>
  <USelectMenu
    :key="revision" :items="entries" :disabled="disabled || !entries.length"
    :aria-label="label" :placeholder="label" class="w-full" icon="i-tabler-plus"
    :search-input="{ placeholder: label }" @update:model-value="choose"
  >
    <template #item-leading="{ item }">
      <SkeletonImage v-if="item.iconUrl" :key="item.iconUrl" :src="item.iconUrl" class="size-6 rounded" alt="" />
    </template>
  </USelectMenu>
</template>
