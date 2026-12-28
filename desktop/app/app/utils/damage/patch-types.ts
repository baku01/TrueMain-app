/** Ids that match the reviewed patch. Null: the source could not be read, so nothing is vouched for. */
export interface PatchReview {
  /** Patch whose rules a person checked, e.g. 16.24. */
  rules: string
  items: ReadonlySet<number> | null
  runes: ReadonlySet<number> | null
  spells: ReadonlySet<number> | null
}
export interface PatchChoice {
  /** Newest usable patch, e.g. 16.24.1. Every asset of the calculator must come from it. */
  patch: string
  /** Newest patch Data Dragon lists. */
  game: string
  rules: string
  /** Why `patch` is older than `game`. */
  reason: 'patchSeason' | 'patchSources' | null
}
