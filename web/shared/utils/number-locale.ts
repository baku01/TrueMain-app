/**
 * The language numbers are written in: `en-US` everywhere until an app that
 * switches language says otherwise (`setActiveLocale`). A module variable, not
 * the environment's locale, so a server and a browser always agree.
 */
let locale = 'en-US'

export const numberLocale = () => locale
export function setNumberLocale(next: string) {
  locale = next === 'en' ? 'en-US' : next
}

/** One formatter per language and precision: building one costs far more than using it. */
const formatters = new Map<string, Intl.NumberFormat>()

/** `toFixed`, with the language's own decimal mark: `50.1` in English, `50,1` in Portuguese. */
export function formatFixed(value: number, digits = 1): string {
  // `toFixed` is the site's rounding, and prints what is not a number as it is.
  if (locale === 'en-US' || !Number.isFinite(value)) return value.toFixed(digits)
  const key = `${locale}:${digits}`
  let formatter = formatters.get(key)
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false })
    formatters.set(key, formatter)
  }
  return formatter.format(value)
}
