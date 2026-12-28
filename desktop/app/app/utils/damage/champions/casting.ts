import type { AbilityKey } from '../types'

/**
 * When the cooldown starts. No file carries it: `cdstart` of each ability page
 * or, where the page leaves it out, the general rule of
 * https://wiki.leagueoflegends.com/en-us/Cast_time, whose exceptions hold none of these.
 * `cast`: at the end of the cast time, before any channel. For an empowered attack, when pressed.
 * `hit`: when the empowered attack lands.
 * `channel`: when the channel ends.
 * `spent`: when the last empowered attack lands, or when they expire.
 * `unknown`: after an effect whose end has no source, so a second use has no time.
 */
type Start = 'cast' | 'hit' | 'channel' | 'spent' | 'unknown'

/** How a button is used in a rotation. Cast times, cooldowns and costs come from the champion file. */
export interface Timing {
  /**
   * `file`: the cast time of the file. `instant`: no cast time. `windup`: the attack windup of the moment.
   * Otherwise seconds the file does not carry.
   */
  cast: 'file' | 'instant' | 'windup' | number
  starts: Start
  /** Channel after the cast time, with its effect at the end. */
  channel?: number
  /** From the end of the cast to the damage, whatever the distance. */
  lands?: number
  /** Still unable to act after the effect. */
  locked?: number
  /** The button is an attack: its damage lands after a new attack windup. */
  attack?: true
  /** That attack leaves the attack timer free. */
  free?: true
  resets?: true
  /** One use includes the reactivation that ends it. */
  completes?: true
  role?: 'buff' | 'finisher'
  /** Needs the stacks of its own passive. */
  stacks?: true
}
type Button = Timing | 'idle'

const cast: Timing = { cast: 'file', starts: 'cast' }
const instant: Timing = { cast: 'instant', starts: 'cast' }
const strike: Timing = { cast: 'instant', starts: 'hit', attack: true }

/**
 * Champions whose WHOLE kit was read for rotations: attack speed, cooldowns
 * and attack resets included. A champion outside this table has no rotation.
 * `idle` neither hurts nor changes the damage of another button. A missing
 * button has something the engine cannot time yet and never enters silently.
 * Sources, 16.24: https://wiki.leagueoflegends.com/en-us/Template:Data_{champion}/{ability}
 * for cast types, cooldown starts, locks and resets, against flags and cast times of the file.
 */
export const castings: Readonly<Record<number, Partial<Record<AbilityKey, Button>>>> = {
  1: { Q: cast, W: cast, E: 'idle' },
  12: { Q: cast, W: instant, R: 'idle' },
  18: { Q: { cast: 'instant', starts: 'cast', role: 'buff' }, E: { cast: 'windup', starts: 'cast' }, R: cast },
  21: { W: { cast: 'instant', starts: 'cast', role: 'buff' }, E: cast, R: cast },
  22: { Q: { cast: 'instant', starts: 'cast', resets: true, stacks: true, role: 'buff' }, W: cast, E: 'idle', R: cast },
  25: { Q: cast, E: 'idle', R: cast },
  31: { Q: { cast: 0.5, starts: 'cast', lands: 0.625 }, W: { cast: 0.5, starts: 'cast' }, E: { cast: 'instant', starts: 'spent', resets: true, role: 'buff' }, R: cast },
  51: { Q: { cast: 'file', starts: 'cast', resets: true }, R: { cast: 'file', starts: 'cast', channel: 1 } },
  54: { Q: cast, W: { ...strike, starts: 'cast' }, E: cast, R: instant },
  57: { Q: { cast: 0.3, starts: 'cast', locked: 0.075 }, W: instant, R: { cast: 0.5, starts: 'cast' } },
  61: { Q: instant, W: instant, R: cast },
  75: { Q: strike, W: 'idle' },
  81: { Q: cast, E: cast, R: cast },
  86: { Q: strike, W: 'idle', E: { cast: 'instant', starts: 'channel' }, R: { cast: 'file', starts: 'cast', role: 'finisher' } },
  89: { Q: { ...strike, free: true }, W: instant, R: { cast: 'file', starts: 'cast', lands: 0.625 } },
  99: { Q: cast, W: 'idle', E: { cast: 'file', starts: 'cast', completes: true }, R: { cast: 1, starts: 'cast' } },
  103: { Q: cast, W: { cast: 'instant', starts: 'unknown' }, E: cast },
  111: { E: cast, R: cast },
  201: { Q: cast, W: 'idle', E: 'idle', R: cast },
  267: { Q: { cast: 'file', starts: 'cast', lands: 0.7 }, W: cast, R: cast },
  518: { Q: cast, W: 'idle', E: cast },
}
