import type { PatchChoice } from './types'
import { refuse } from './errors'
import { manifest } from './review'
import { patchRoot, read, readRoster } from './sources'

const VERSIONS = 'https://ddragon.leagueoflegends.com/api/versions.json'

/** `16.24.1` → `16.24`, the folder Community Dragon files a patch under. */
export function patchFolder(patch: string) {
  return /^(\d+\.\d+)(?:\.\d+)?$/.exec(patch)?.[1]
}

function parts(patch: string) {
  const [season = NaN, minor = NaN] = (patchFolder(patch) ?? '').split('.').map(Number)
  return { season, minor }
}

/** The reviewed season, from the reviewed patch on. A new season waits for a person to review its general rules. */
export function supportedPatch(patch: string): boolean {
  const asked = parts(patch)
  const reviewed = parts(manifest.patch)
  return asked.season === reviewed.season && asked.minor >= reviewed.minor
}

/** True for the very patch whose rules were reviewed. */
export function unmovedRules(patch: string) {
  return patchFolder(patch) === manifest.patch
}

/** Data Dragon lists a version hours before Community Dragon exports its files. */
async function published(patch: string) {
  try {
    const [content] = await Promise.all([
      read<{ version?: string }>(`${patchRoot(patch)}/content-metadata.json`),
      readRoster(patch),
    ])
    // A folder can hold another patch under its name for a while.
    return !!content?.version?.startsWith(patchFolder(patch) + '.')
  }
  catch (error) {
    // Only an absent file means "not yet". Anything else is a failure to retry.
    const { status } = error as { status?: number }
    if (status === 403 || status === 404) return false
    throw error
  }
}

/** The newest supported patch present in both sources. Rejects when there is none, never falling back to `latest`. */
export async function chooseDamagePatch(): Promise<PatchChoice> {
  const versions = await read<string[]>(VERSIONS)
  const game = versions[0]
  if (!game) refuse('data')
  const tried = new Set<string>()
  for (const patch of versions) {
    const folder = patchFolder(patch)
    if (!folder || tried.has(folder) || !supportedPatch(patch)) continue
    tried.add(folder)
    if (!await published(patch)) continue
    const reason = patch === game ? null : supportedPatch(game) ? 'patchSources' : 'patchSeason'
    return { patch, game, rules: manifest.patch, reason }
  }
  return refuse('data')
}
