import type { Conditions } from '~/utils/damage/types'
import { headshotWindow } from '~/utils/damage'
import { canTransform, formNames } from './forms'

export type Choice = readonly (boolean | string)[] | { min: number, max: number, step?: number | 'any' }
type Fields = Record<string, Choice>
type Scope = 'attacker' | 'target' | 'step'
const toggle = [true, false] as const
const count = (max: number, min = 0) => ({ min, max })
const decimal = (max: number, min = 0): Choice => ({ min, max, step: 'any' })

// Empty slot lists are global only. New presets use initialOptions instead.
const champions: Record<number, [string, Fields][]> = {
  1: [['E', { reflect: toggle }]],
  3: [['', { passiveReady: toggle }], ['W', { charged: toggle }]],
  4: [['W', { card: ['Gold', 'Red', 'Blue'] }], ['', { deckStacks: count(3) }]],
  5: [['', { stacks: count(2) }]],
  7: [['R', { mimic: ['Q', 'W', 'E'] }], ['E R', { tether: toggle }]],
  8: [['Q', { crimsonRush: toggle }], ['E', { charged: toggle }]],
  14: [['Q', { charged: toggle }], ['R', { fullCharge: toggle }], ['', { soulHealth: count(100000) }]],
  16: [['E', { stays: toggle }]],
  21: [['AA Q', { sameTarget: toggle }], ['Q', { bounce: toggle }]],
  23: [['', { fury: { min: 0, max: 100, step: 5 } }]],
  24: [['E', { dodges: count(5) }]],
  25: [['R', { tether: toggle }]],
  29: [['W', { caskStacks: count(4, 1) }]],
  30: [['W', { crossed: toggle }], ['E', { seconds: { min: 0.25, max: 120, step: 0.25 } }]],
  31: [['', { feastStacks: count(1000) }]],
  32: [['*', { cursed: toggle }]],
  34: [['R', { fullyFormed: toggle, ticks: count(240, 1) }]],
  39: [['', { fervor: count(4) }], ['W', { charged: toggle }], ['R', { wall: toggle }]],
  40: [['Q', { charged: toggle }], ['E', { selfShield: toggle }], ['AA W', { bonusMoveSpeed: decimal(100000) }]],
  43: [['W', { tether: toggle }]],
  45: [['', { evilStacks: count(100000) }]],
  50: [['Q', { bolts: count(5, 1) }], ['R', { rSeconds: count(60, 1) }]],
  51: [['AA', { brush: toggle }], ['W', { trapped: toggle }], ['W E', { markSeconds: decimal(headshotWindow, Number.MIN_VALUE) }]],
  53: [['AA E', { staticReady: toggle }]],
  54: [['AA W E', { graniteShield: toggle }]],
  55: [['R', { knives: count(15, 1) }]],
  56: [['', { passiveReady: toggle }], ['Q', { trail: toggle }], ['W', { blocked: toggle }], ['E', { tether: toggle }]],
  57: [['E', { brush: toggle }]],
  58: [['Q W E', { empowered: toggle }]],
  63: [['W', { ablaze: toggle }]],
  67: [['E', { wall: toggle }], ['', { silverStacks: count(2) }]],
  69: [['W', { ticks: count(19, 1) }]],
  75: [['', { nasusStacks: count(100000) }], ['R', { rSeconds: count(15, 1) }]],
  76: [['Q', { distance: ['min', 'max'] }]],
  79: [['Q', { charged: toggle }]],
  80: [['', { stacks: count(5) }], ['Q', { charged: toggle }], ['R', { center: toggle }]],
  82: [['Q', { multipleTargets: toggle }], ['', { stacks: count(3) }]],
  84: [['AA', { ring: toggle }]],
  86: [['', { itemAttackSpeed: decimal(3) }]],
  90: [['W', { voidlingHits: count(100, 1) }]],
  91: [['Q', { closeRange: toggle }], ['W R', { returnAfter: decimal(120, Number.MIN_VALUE) }]],
  96: [['AA', { barrage: toggle }]],
  101: [['W', { center: toggle }]],
  103: [['Q', { pass: ['out', 'back', 'both'] }], ['W', { flames: count(3, 1) }]],
  105: [['R', { fish: ['small', 'mid', 'big'] }]],
  106: [['W', { wounded: toggle }], ['', { stacks: count(5) }]],
  110: [['Q', { charged: toggle }]],
  111: [['E', { waves: count(3, 1) }]],
  112: [['E', { upgraded: toggle, stays: toggle }]],
  113: [['R', { maxRange: toggle }]],
  114: [['AA Q W E', { vital: toggle }]],
  115: [['', { shortFuse: toggle }], ['E', { mines: count(11, 1) }], ['R', { center: toggle }]],
  119: [['AA', { spinningAxe: toggle }], ['R', { passes: count(2, 1) }]],
  120: [['', { bonusMoveSpeed: decimal(100000) }], ['AA E', { charged: toggle }]],
  121: [['Q', { isolation: toggle }], ['AA', { unseen: toggle }]],
  122: [['Q', { blade: toggle }], ['AA Q W R', { bleedStacks: count(5) }]],
  126: [['Q', { gate: toggle }]],
  131: [['W', { orbs: count(3, 1) }], ['R', { pulled: count(5, 1) }]],
  134: [['W R', { upgraded: toggle }], ['R', { spheres: count(7, 3) }],
    ['Q W E R', { splinterEligible: toggle }], ['', { splinters: count(120) }]],
  142: [['Q', { maxRange: toggle }]],
  143: [['Q E', { plantHits: count(16), otherPlantHits: count(16), enragedPlants: toggle }]],
  145: [['Q', { evolvedQ: toggle, qMissiles: count(12, 1) }], ['W', { evolvedW: toggle }]],
  150: [['E', { bounce: toggle }], ['R', { wall: toggle }]],
  157: [['E', { dashStacks: count(4) }]],
  161: [['W', { secondHit: decimal(120, Number.MIN_VALUE) }]],
  163: [['Q', { workedGround: toggle, rocks: count(5, 1) }], ['W E', { stones: count(4) }]],
  164: [['W', { edge: toggle }]],
  202: [['AA', { shot: count(4, 1) }], ['Q', { qKills: count(3) }], ['R', { rShot: count(4, 1) }]],
  222: [['R', { maxRange: toggle }]],
  238: [['Q', { shurikens: count(3, 1) }]],
  245: [['Q', { returnAfter: decimal(120, Number.MIN_VALUE) }]],
  254: [['Q', { charged: toggle }]],
  266: [['', { passiveReady: toggle }], ['Q', { edge: toggle }], ['W', { tether: toggle }]],
  360: [['AA Q', { inMelee: toggle }], ['R', { rShots: count(10, 1) }]],
  412: [['AA', { charged: toggle }], ['', { souls: count(100000) }]],
  429: [['AA Q', { soulMark: toggle }]],
  498: [['Q', { behindEnemy: toggle }], ['E', { feathersHit: count(40) }]],
  516: [['E', { wall: toggle }], ['R', { redirected: toggle }]],
  518: [['Q', { blooms: count(3, 1) }]],
  875: [['W', { grit: decimal(100000), center: toggle }]],
  887: [['Q', { center: toggle }]],
}

/** The same key can name another button on another champion. */
const labels: Record<string, string> = {
  '8charged': 'chargedE', '39charged': 'chargedW', '412charged': 'flayCharged',
  '39wall': 'wallR', '101center': 'centerW', '875center': 'centerW',
  '43tether': 'tetherW', '57brush': 'saplingBrush', '34ticks': 'ticksR', '69ticks': 'ticksW',
  '82stacks': 'riseStacks', '106stacks': 'stormStacks', '5stacks': 'determinationStacks', '80stacks': 'willStacks',
  '3charged': 'chargedW', '7tether': 'etherealTether', '56tether': 'horrorTether',
  '75rSeconds': 'auraSeconds', '79charged': 'fermented', '80charged': 'hurledQ', '120charged': 'fullRush', '887center': 'snipCentre',
  '164edge': 'outerW', '266edge': 'sweetSpot', '266tether': 'chain',
  '150bounce': 'hopOnTarget', '150wall': 'throwIntoWall',
}

export function choices(id: number, scope: Scope, action?: string): Fields {
  const general: Fields = {
    adaptive: ['physical', 'magic'], baseMana: count(100000),
    attackSpeedRatio: { min: 0, max: 10, step: 0.001 },
  }
  if (scope === 'target') return { ...general, melee: toggle }
  const fields: Fields = {
    ...(scope === 'attacker' ? general : {}),
    melee: toggle, impaired: toggle, mobility: toggle, ccImmune: toggle,
    attackerHealthFraction: { min: 0, max: 1, step: 0.01 }, smite: ['unleashed', 'primal'],
    distance: decimal(100000), cometDistance: decimal(100000), aeryReturn: decimal(100000),
    runeDamageKind: ['single', 'area', 'periodic'],
    immobilizes: toggle, newShield: decimal(100000, Number.MIN_VALUE), shieldDuration: decimal(100000, Number.MIN_VALUE),
  }
  if (scope === 'attacker') fields.shieldRemaining = decimal(100000)
  const forms = formNames[id]
  if (forms) {
    delete fields.melee
    if (scope === 'attacker') fields.form = forms
    else if (id === 150 && (!action || canTransform(action))) fields.form = ['mega']
  }
  for (const [slots, options] of champions[id] ?? []) {
    if (scope === 'attacker' || (slots && (!action || slots === '*' || slots.split(' ').includes(action))))
      Object.assign(fields, options)
  }
  return fields
}

export function championField(id: number, key: string, choice: Choice) {
  return champions[id]?.some(([, fields]) => fields[key] === choice) ?? false
}

export function conditionLabel(id: number, key: string, choice: Choice) {
  if (key === 'distance' && 'min' in choice) return 'itemDistance'
  return labels[id + key] ?? key
}

export function validConditions(value: unknown, id: number, scope: Scope, action?: string): value is Conditions | undefined {
  if (value === undefined) return true
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const allowed = choices(id, scope, action)
  return Object.entries(value).every(([key, v]) => {
    // Older Nidalee scenarios could state her form per action and range separately.
    if (id === 76 && scope !== 'target') {
      if (key === 'melee') return typeof v === 'boolean'
      if (key === 'form' && scope === 'step' && (!action || ['AA', 'Q', 'W', 'E'].includes(action)))
        return v === 'human' || v === 'cougar'
    }
    const choice = allowed[key]
    if (!Object.hasOwn(allowed, key) || !choice) return false
    if ('min' in choice) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < choice.min || v > choice.max) return false
      if (choice.step === 0.25 || choice.step === 5) return Number.isInteger((v - choice.min) / choice.step)
      return choice.step !== undefined || Number.isInteger(v)
    }
    return choice.some(item => item === v)
  })
}
