/**
 * Values the engine takes from https://wiki.leagueoflegends.com/en-us/ or from
 * play because no patch file carries them. No fingerprint can watch these, so
 * in any patch other than `patch` a result that relies on one says so.
 * Checking them again means reading each entry and moving `patch`.
 */
export const unwatched = {
  patch: '16.24',
  items: {
    2015: 'charges per attack', 3087: 'charges per attack', 3094: 'charges per attack', 3095: 'charges per attack',
    2510: 'delay of the second on-hit (0.2 s), Spellblade window (10 s)',
    3057: 'Spellblade window (10 s)', 3078: 'Spellblade window (10 s)', 3508: 'Spellblade window (10 s)',
    3877: 'Spellblade window (10 s)', 6662: 'Spellblade window (10 s)',
    3748: 'window of the active (10 s)',
    4645: 'bonus critical damage scales the amplification',
    6655: 'interval between repeated hits (0.25 s)',
    6665: 'seconds to leave combat (5 s)',
  },
  runes: {
    8005: 'attack window (4 s), end of combat (5 s) and cooldown (6 s)',
    8112: 'delay of the strike (0.25 s)',
    8128: 'flight of the soul (1.75 s)',
    8214: 'flight (0.45 s) and stay (2 s)',
    8229: 'time to land (0.825 s)',
    8437: 'end of combat (3 s) and charged window (5 s)',
    8992: 'tick interval (0.5 s)',
  },
  spells: {
    3: 'slow (3 s)',
    11: 'damage to champions (40) and slow (2 s)',
    14: 'damage per level and tick interval (1.056 s)',
  },
  champions: {
    4: 'attacks per Stacked Deck (4)',
    22: 'slow of W and R (2 s)',
    30: 'pulses of E (4 per second) and channel of R (3 s)',
    32: 'pulses of W (2 per second)',
    40: 'movement speed caps',
    42: 'missiles per empowered R (3)',
    43: 'Mantra window (8 s)',
    45: 'health threshold of the maximum R (33%)',
    51: 'Headshot window (1.8 s)',
    67: 'hits per Silver Bolts (3)',
    85: 'attacks per Electrical Surge (5)',
    111: 'pulses of W (2 in 2 s)',
    112: 'window of the empowered attack (4 s)',
    142: 'missiles of W (3)',
    518: 'attacks per W proc (3)',
  },
} as const

export type Unwatched = 'items' | 'runes' | 'spells' | 'champions'
const codes = { items: 'wikiItem', runes: 'wikiRune', spells: 'wikiSpell', champions: 'wikiChampion' } as const

/** Assumption codes such as `wikiSpell:14`, for the ids that rely on an unwatched value. */
export function unwatchedCodes(kind: Unwatched, ids: readonly (number | null | undefined)[]): string[] {
  return [...new Set(ids)].filter(id => id != null && Object.hasOwn(unwatched[kind], id)).map(id => `${codes[kind]}:${id}`)
}
