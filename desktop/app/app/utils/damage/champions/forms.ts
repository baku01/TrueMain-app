import type { ActionKey, ChampionNumbers, CombatStats, Conditions } from '../types'
import type { Kit } from './rule'
import { refuse } from '../errors'
import { eliseHuman, eliseSpider } from './forms-elise'
import { gnarBase, gnarMega, gnarMini } from './forms-gnar'
import { jayceCannon, jayceHammer } from './forms-jayce'
import { nidaleeCougar, nidaleeHuman } from './forms-nidalee'

type Place = 0 | 1

/** A champion whose buttons depend on the form. The first of each pair is form 0. */
interface FormSet {
  names: readonly [string, string]
  melee: readonly [boolean, boolean]
  kits: readonly [Kit, Kit]
  /** The button that changes form. It is no ability cast: no Spellblade, no on-cast effect. */
  toggle?: ActionKey
  /** Buttons that may state form 1 while in form 0: the cast itself transforms. */
  enters?: readonly ActionKey[]
  /** One cooldown for both forms of a button, so its repeats are the same button's. */
  shared?: true
  /** Base stats of a form, when they are not the ones of the record. */
  base?: (base: Readonly<CombatStats>, numbers: ChampionNumbers, level: number, second: boolean) => CombatStats
}

export const forms: Readonly<Record<number, FormSet>> = {
  60: { names: ['human', 'spider'], melee: [false, true], kits: [eliseHuman, eliseSpider], toggle: 'R' },
  76: { names: ['human', 'cougar'], melee: [false, true], kits: [nidaleeHuman, nidaleeCougar], toggle: 'R' },
  126: { names: ['hammer', 'cannon'], melee: [true, false], kits: [jayceHammer, jayceCannon], toggle: 'R' },
  // Rage_Gene: at full Rage, Q, W or R transforms him at once. The E page describes a broken shockwave there.
  150: {
    names: ['mini', 'mega'], melee: [false, true], kits: [gnarMini, gnarMega],
    enters: ['Q', 'W', 'R'], shared: true, base: gnarBase,
  },
}

/** The form one action is played in. */
export interface Stance {
  place: Place
  name: string
  melee: boolean
  kit: Kit
  /** This action only changes the form. */
  toggles: boolean
  shared: boolean
}

function placeOf(set: FormSet, name: unknown): Place {
  if (name === set.names[0]) return 0
  if (name === set.names[1]) return 1
  return refuse('form')
}

/** The form declared for the start of every line. Left open, the first action has to state it. */
export function startForm(id: number, conditions: Readonly<Conditions>, counters: Record<string, number>) {
  const set = forms[id]
  if (!set || conditions.form == null) return
  const place = placeOf(set, conditions.form)
  if (conditions.melee != null && conditions.melee !== set.melee[place]) refuse('form')
  counters.form = place
}

/** Before each action. `stated` is what the step alone declares: it may confirm the form, and change it only where the cast does. */
export function stanceOf(
  id: number, key: ActionKey, stated: Readonly<Conditions> | undefined, counters: Record<string, number>,
): Stance | undefined {
  const set = forms[id]
  if (!set) return
  const wanted = stated?.form == null ? undefined : placeOf(set, stated.form)
  if (counters.form == null) counters.form = wanted ?? refuse('form')
  if (wanted === 1 && !counters.form && set.enters?.includes(key)) counters.form = 1
  const place: Place = counters.form === 1 ? 1 : 0
  if (wanted != null && wanted !== place) refuse('form')
  const melee = set.melee[place]
  if (stated?.melee != null && stated.melee !== melee) refuse('form')
  return {
    place, name: set.names[place], melee, kit: set.kits[place],
    toggles: key === set.toggle, shared: set.shared === true,
  }
}

/** After an action that toggles. */
export function changeForm(stance: Stance, counters: Record<string, number>) {
  counters.form = 1 - stance.place
}

/** Rage Gene: Mega Gnar lasts fifteen seconds. Neither sustained mode predicts a transformation. */
export function checkFormWindow(id: number, place: number | undefined, seconds: number) {
  if (forms[id] && (place == null || (id === 150 && place === 1 && seconds > 15))) refuse('form')
}

/** Q in one form and Q in the other are two buttons, each with its own repeats, unless they share a cooldown. */
export function repeatSlot(key: ActionKey, stance?: Stance) {
  return stance && !stance.shared ? `cast:${key}:${stance.place}` : `cast:${key}`
}
