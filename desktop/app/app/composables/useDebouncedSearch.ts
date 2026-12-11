/**
 * A search term as the filter reads it: `ms` after the last keystroke, so a
 * list of hundreds is not filtered and redrawn on every letter. Emptied at
 * once, so clearing the search brings everything back without a wait.
 */
export function useDebouncedSearch(source: Ref<string>, ms = 150): Readonly<Ref<string>> {
  const settled = ref(source.value)
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(source, (value) => {
    clearTimeout(timer)
    if (!value.trim()) settled.value = value
    else timer = setTimeout(() => (settled.value = value), ms)
  })
  onScopeDispose(() => clearTimeout(timer))
  return readonly(settled)
}
