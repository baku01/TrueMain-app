// https://wiki.leagueoflegends.com/en-us/V26.09: modifiers to damage dealt add
// up instead of multiplying. Undocumented by Riot, so every one of them is here.
const adds = 'adds to other damage modifiers (V26.09)'
const starts = 'start of each cooldown'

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
    2523: adds, 3036: adds, 3147: adds, 4628: adds, 4633: adds, 6653: adds,
    3057: 'Spellblade window (10 s)', 3078: 'Spellblade window (10 s)', 3508: 'Spellblade window (10 s)',
    3877: 'Spellblade window (10 s)', 6662: 'Spellblade window (10 s)',
    3107: 'delay of the active (2.5 s)',
    3144: 'cooldown spent per attack (1 s)',
    3748: 'window of the active (10 s)',
    4645: 'bonus critical damage scales the amplification',
    6655: 'interval between repeated hits (0.25 s)',
    6665: 'seconds to leave combat (5 s)',
  },
  runes: {
    8005: `attack window (4 s), end of combat (5 s) and cooldown (6 s), ${adds}`,
    8008: 'values of ranged champions, stacks lost one by one (0.3 s)',
    8010: 'adaptive force between levels 1 and 18, stacks per spell',
    8014: adds, 8017: adds, 8224: adds,
    8112: 'delay of the strike (0.25 s)',
    8128: 'flight of the soul (1.75 s)',
    8214: 'flight (0.45 s) and stay (2 s)',
    8229: 'time to land (0.825 s)',
    8299: `bonus between 60% and 30% health, ${adds}`,
    8369: 'travel of the bonus damage (0.4 s)',
    8437: 'end of combat (3 s) and charged window (5 s)',
    8992: 'tick interval (0.5 s)',
  },
  spells: {
    3: 'slow (3 s)',
    11: 'damage to champions (40) and slow (2 s)',
    14: 'damage per level and tick interval (1.056 s)',
  },
  champions: {
    2: 'extension of Ragnarok (up to 2.5 s)',
    3: 'attack speed of Colossal Smash (40%)',
    4: 'attacks per Stacked Deck (4)',
    5: 'duration of Q (5 s) and thrust of W (0.6 s)',
    8: 'pulses of W (4 in 2 s), and R multiplying every other damage modifier',
    11: 'strikes of Q (every 0.2 s, back after 1.087 s)',
    14: 'full charge of Q (2 s) and R (3 s)',
    18: 'speed of the knockback of R (1500), which delays E',
    19: 'attack speed doubled below 25% health and split of R (2 to 1)',
    22: 'slow of W and R (2 s)',
    23: 'Fury per attack (5, or 10 on a critical strike) and its hold (8 s)',
    24: 'window of Empower (10 s)',
    29: 'stacks of the cloud of W (1 per second, 4 at most)',
    30: 'pulses of E (4 per second) and channel of R (3 s)',
    32: 'pulses of W (2 per second)',
    34: 'pulses of the full storm and duration of its mark (3 s)',
    40: 'movement speed caps',
    42: 'missiles per empowered R (3) and first tick of E (0.25 s)',
    43: 'Mantra window (8 s)',
    45: 'health threshold of the maximum R (33%)',
    50: 'delay of W (1.5 s)',
    51: 'Headshot window (1.8 s)',
    55: 'abilities that apply on-hit effects',
    56: 'parts of E (every 0.5 s) and earliest second R (0.25 s)',
    58: 'maximum Fury (100)',
    59: 'landing of R (0.35 s)',
    67: 'hits per Silver Bolts (3)',
    69: 'delay of Q (0.4 s) and pulses of W (19 in 5 s)',
    79: 'flight of R (0.5 s)',
    80: 'spear and meteor of R (3 s and 4.25 s)',
    82: 'ticks of Darkness Rise (every 0.125 s)',
    84: 'mark of E (3 s), window of the second R (10 s) and its growth with missing health',
    85: 'attacks per Electrical Surge (5)',
    90: 'pulses of the Null Zone (every 0.5 s)',
    91: 'ticks of the bleed (every 0.125 s) and shortest R (0.8 s)',
    92: 'duration of the passive charges (6 s) and growth of Wind Slash with missing health',
    96: 'delay of R (0.6 s)',
    105: 'on-hit effects of Q',
    106: 'maximum passive stacks (5), delay of E (2 s) and landing of R (1 s)',
    111: 'pulses of W (2 in 2 s)',
    112: 'window of the empowered attack (4 s)',
    114: 'Vitals (1.75 s), start of R (0.5 s), duration of E (4 s) and timing of W (0.5 s, locked for 0.75 s)',
    120: 'Rampage stacks lost one a second, movement speed caps',
    127: 'window of the second E (1.5 s)',
    131: 'duration of the passive stacks (5 s)',
    142: 'missiles of W (3)',
    143: 'delay of Q (0.625 s), plant attacks (every 1.25 s) and damage of the plants after the first (50%)',
    163: 'stones of Q (5 in 1.5 s) and delay of W (0.792 s)',
    164: 'earliest second Q (0.25 s) and leap of R (0.5 s)',
    202: 'attack speed of levels, left out of the passive',
    222: 'attack speed of each minigun stack (half of the maximum, then a quarter), kept by the first rocket only',
    234: 'strike of R (after 0.5 s)',
    245: 'duration of the passive stacks (4 s)',
    266: 'double recharge of the passive by the Sweetspot',
    267: 'full bonus of E in area abilities on champions',
    360: 'stacks and duration of Style (6, 6 s), shots of R (10, every 0.2 s, locked for 2.25 s)',
    429: 'duration of the spears (4 s)',
    498: 'lock of R (1.5 s) and weakest feather of E (10%)',
    516: 'starting speed of R (450), which bounds its Brittle',
    518: 'attacks per W proc (3)',
    875: 'right punch after the left one (2 s)',
    887: 'snips of Q (between 0.132 s and 0.5 s), casts of R (0.25 s, then 0.5 s) and their window (8 s)',
    893: 'leap of R (0.4 s) and earliest return of Q (0.1 s)',
  },
  /** Read by the ability rotation alone, on top of the entry above. One per champion of `casting.ts`. */
  rotations: {
    1: starts, 12: starts, 21: starts, 25: starts, 61: starts, 103: starts, 111: starts, 201: starts, 518: starts,
    18: `cast time of E (attack windup), ${starts}`,
    22: `attack reset of Q, ${starts}`,
    31: `cast time of Q and W (0.5 s), delay of Q (0.625 s), attack reset of E, ${starts}`,
    51: `channel of R (1 s), attack reset of Q, ${starts}`,
    54: `attack reset of W, ${starts}`,
    57: `cast time of Q (0.3 s, 0.075 s locked after) and R (0.5 s), ${starts}`,
    75: `attack reset of Q, ${starts}`,
    81: `spells that grant Rising Spell Force, ${starts}`,
    86: `attack reset of Q, ${starts}`,
    89: `attack reset of Q, delay of R (0.625 s), ${starts}`,
    99: `cast time of R (1 s), ${starts}`,
    267: `delay of Q (0.7 s), ${starts}`,
  },
} as const

export type Unwatched = 'items' | 'runes' | 'spells' | 'champions' | 'rotations'
const codes = { items: 'wikiItem', runes: 'wikiRune', spells: 'wikiSpell', champions: 'wikiChampion', rotations: 'wikiChampion' } as const

/** Assumption codes such as `wikiSpell:14`, for the ids that rely on an unwatched value. */
export function unwatchedCodes(kind: Unwatched, ids: readonly (number | null | undefined)[]): string[] {
  return [...new Set(ids)].filter(id => id != null && Object.hasOwn(unwatched[kind], id)).map(id => `${codes[kind]}:${id}`)
}
