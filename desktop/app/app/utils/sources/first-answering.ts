import type { Provider } from '~/utils/sources'

/** An answer that says nothing: no build, no row, no point — the next source is asked. */
function empty(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value !== 'object') return false
  const answer = value as Record<string, unknown>
  if (Array.isArray(answer.builds)) return !answer.builds.length
  if (Array.isArray(answer.tiers)) return !(answer.tiers as { entries: unknown[] }[]).some(group => group.entries.length)
  if (Array.isArray(answer.rows)) return !answer.rows.length
  if (Array.isArray(answer.matchups)) return !answer.matchups.length
  if (Array.isArray(answer.points)) return !answer.points.length
  if ('cores' in answer) return !(answer.cores as unknown[]).length && !(answer.boots as unknown[]).length
  return false
}

/** Each read asked of `sources` in turn, the first that answers something kept. */
export function firstAnswering(sources: Provider[]): Provider {
  const chain = <K extends keyof Provider>(method: K) => (async (...args: unknown[]) => {
    let failure: unknown = null
    for (const source of sources) {
      try {
        const answer = await (source[method] as (...a: unknown[]) => Promise<unknown>)(...args)
        if (!empty(answer)) return answer
      }
      catch (error) {
        failure = error
      }
    }
    if (failure) throw failure
    return (sources[0]![method] as (...a: unknown[]) => Promise<unknown>)(...args)
  }) as Provider[K]
  return { builds: chain('builds'), options: chain('options'), tierList: chain('tierList'), directory: chain('directory'), matchups: chain('matchups'), trend: chain('trend') }
}
