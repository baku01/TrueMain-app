import type { WeightSettings } from '~/utils/draft-weights'
import { DEFAULT_SETTINGS, settingsOf } from '~/utils/draft-weights'

/**
 * The weights the pick suggestions are ranked by (`utils/draft-weights`):
 * always the balanced mix, no mastery floor. They used to be the player's to
 * tune (presets, a slider per category), a calibration that asked the player
 * to know how the score is built — the breakdown on each card still shows it.
 */
const LEGACY_STORAGE_KEY = 'truemain-suggestion-weights'

export function useSuggestionWeights() {
  const settings = useState<WeightSettings>('suggestion-weights', () => {
    // Weights tuned under the old control would keep reordering the picks with no way left to see or undo them.
    try {
      globalThis.localStorage?.removeItem(LEGACY_STORAGE_KEY)
    }
    catch {
      // Storage unavailable: nothing was kept either.
    }
    return settingsOf(DEFAULT_SETTINGS)
  })
  return { settings: readonly(settings) }
}
