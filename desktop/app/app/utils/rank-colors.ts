/**
 * Riot's rank colours in the app, one palette: the `--color-rank-*` custom
 * properties in `main.css`, deepened on the light theme, so a component names
 * the tier and the theme picks the shade. The layer's `utils/tiers.ts` keeps
 * its own Tailwind classes for the pages it shares with the site.
 */

const TIERS = new Set(['iron', 'bronze', 'silver', 'gold', 'platinum', 'emerald', 'diamond', 'master', 'grandmaster', 'challenger'])

/** A tier's colour as a CSS value (`IRON`, `gold`…); a tier the palette does not know reads as dimmed text, never a guessed rank. */
export function rankColor(tier: string | null | undefined): string {
  const key = tier?.toLowerCase()
  return key && TIERS.has(key) ? `var(--color-rank-${key})` : 'var(--ui-text-dimmed)'
}

/** The tier's colour at `percent` opacity: the fill behind a tier's chip. */
export function rankTint(tier: string | null | undefined, percent: number): string {
  return `color-mix(in oklch, ${rankColor(tier)} ${percent}%, transparent)`
}
