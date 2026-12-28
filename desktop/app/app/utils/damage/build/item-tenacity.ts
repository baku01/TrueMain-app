import type { DamageItem } from '../types'

// Data Dragon 16.24.1 item.json: Mercury's Treads, Wit's End, Sterak's Gage
// and Endless Hunger. All four are Group A on
// https://wiki.leagueoflegends.com/en-us/Tenacity and stack multiplicatively.
const fractions: Record<number, number> = { 3111: 0.3, 3091: 0.2, 3053: 0.2, 2517: 0.2 }

/** Group A fraction from items. Only control.ts may shorten a disable with it. */
export function itemTenacity(items: readonly DamageItem[]) {
  return 1 - items.reduce((left, item) => left * (1 - (fractions[item.id] ?? 0)), 1)
}
