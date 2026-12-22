import { formatFixed, numberLocale } from './number-locale'

/**
 * Thousands-separated integer, in the app's number language (`numberLocale`).
 *
 * The locale is not a per-call-site decision. A bare `toLocaleString()` reads
 * the *environment's* locale, so a server configured differently from the
 * browser renders `1,204` on one side and `1 204` on the other — a hydration
 * mismatch on every server-rendered count. Routing every count through here
 * makes that impossible: the site never leaves `en-US`, and the desktop app says
 * which language it speaks (`setActiveLocale`).
 */
export function formatCount(value: number): string {
  return value.toLocaleString(numberLocale())
}

/**
 * A headline count, rounded down to a short form: `490365` → `490k`,
 * `1204886` → `1.2M`. For the figures whose job is to say *how much* rather than
 * *exactly how much* — the homepage hero chips. A precise 490,365 invites the
 * reader to treat it as a live counter and to notice it moving; the site's real
 * claim is the order of magnitude.
 *
 * Always rounds **down**, never to nearest, so the number is a floor the data
 * genuinely clears — a stats site that promises honest sample sizes should not
 * round 999,600 up to "1M". One decimal below 10 (`4.1k`, `1.2M`) because
 * dropping it there loses a tenth of the value; none above it (`41k`, `490k`),
 * where it would only add noise. Under 1,000 the exact number is short enough to
 * print as is.
 *
 * One fixed grouping: the homepage chip is server-rendered, so SSR and the
 * browser must format identically or hydration mismatches.
 */
export function formatCompactCount(value: number): string {
  if (!Number.isFinite(value) || value < 1000) {
    return Math.max(0, Math.floor(value || 0)).toLocaleString(numberLocale())
  }

  const [divisor, suffix] = value < 1_000_000 ? [1_000, 'k'] : [1_000_000, 'M']
  const scaled = value / divisor

  return scaled < 10
    ? `${formatFixed(Math.floor(scaled * 10) / 10)}${suffix}`
    : `${Math.floor(scaled)}${suffix}`
}
