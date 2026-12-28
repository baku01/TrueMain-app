import type { AbilityKey } from '../types'

/** How a button is used in a rotation. Cast times, cooldowns and costs come from the champion file. */
export interface Timing {
  /** `file`: the cast time of the file. `instant`: no cast time. Otherwise seconds the file does not carry. */
  cast: 'file' | 'instant' | number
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
  /** The file does not tell when its cooldown starts, so a second use has no time. */
  once?: true
  /** One use includes the reactivation that ends it. */
  completes?: true
  role?: 'buff' | 'finisher'
  /** Needs the stacks of its own passive. */
  stacks?: true
}
type Button = Timing | 'idle'

const cast: Timing = { cast: 'file' }
const instant: Timing = { cast: 'instant' }
const strike: Timing = { cast: 'instant', attack: true }

/**
 * Champions whose WHOLE kit was read for rotations: attack speed, cooldowns
 * and attack resets included. A champion outside this table has no rotation.
 * `idle` neither hurts nor changes the damage of another button. A missing
 * button has something the engine cannot time yet and never enters silently.
 * Sources, 16.24: https://wiki.leagueoflegends.com/en-us/Template:Data_{champion}/{ability}
 * for cast types, locks and resets, against flags and cast times of the file.
 */
export const castings: Readonly<Record<number, Partial<Record<AbilityKey, Button>>>> = {
  1: { Q: cast, W: cast, E: 'idle' },
  12: { Q: cast, W: instant, R: 'idle' },
  21: { W: { cast: 'instant', role: 'buff' }, E: cast, R: cast },
  22: { Q: { cast: 'instant', resets: true, stacks: true, role: 'buff' }, W: cast, E: 'idle', R: cast },
  25: { Q: cast, E: 'idle', R: cast },
  31: { Q: { cast: 0.5, lands: 0.625 }, W: { cast: 0.5 }, E: { cast: 'instant', resets: true, role: 'buff' }, R: cast },
  51: { Q: { cast: 'file', resets: true }, R: { cast: 'file', channel: 1 } },
  54: { Q: cast, W: strike, E: cast, R: instant },
  57: { Q: { cast: 0.3, locked: 0.075 }, W: instant, R: { cast: 0.5 } },
  61: { Q: instant, W: instant, R: cast },
  75: { Q: strike, W: 'idle' },
  81: { Q: cast, E: cast, R: cast },
  86: { Q: strike, W: 'idle', E: instant, R: { cast: 'file', role: 'finisher' } },
  89: { Q: { cast: 'instant', attack: true, free: true }, W: instant, R: { cast: 'file', lands: 0.625 } },
  99: { Q: cast, W: 'idle', E: { cast: 'file', completes: true }, R: { cast: 1 } },
  103: { Q: cast, W: { cast: 'instant', once: true }, E: cast },
  111: { E: cast, R: cast },
  201: { Q: cast, W: 'idle', E: 'idle', R: cast },
  267: { Q: { cast: 'file', lands: 0.7 }, W: cast, R: cast },
  518: { Q: cast, W: 'idle', E: cast },
}
