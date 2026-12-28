<script setup lang="ts">
defineProps<{ short: string, iconUrl: string, attack?: boolean }>()
</script>

<template>
  <span aria-hidden="true" class="relative inline-flex size-7 shrink-0 items-center justify-center rounded bg-elevated">
    <img v-if="iconUrl" :src="iconUrl" alt="" class="size-7 rounded">
    <UIcon v-else-if="attack" name="i-tabler-sword" class="size-5" />
    <span v-else class="text-xs font-bold">{{ short || '•' }}</span>
    <span v-if="iconUrl && short" class="badge absolute -right-1 -bottom-1 rounded px-1 text-mini font-bold">{{ short }}</span>
  </span>
</template>

<style scoped>
.badge { background: var(--ui-bg); color: var(--ui-text-highlighted); line-height: 1.2; }
</style>
