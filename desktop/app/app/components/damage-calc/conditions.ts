import type { Conditions } from '~/utils/damage/types'
import { headshotWindow } from '~/utils/damage'

export type Choice = readonly (boolean | string)[] | { min: number, max: number, step?: number | 'any' }
type Fields = Record<string, Choice>
type Scope = 'attacker' | 'target' | 'step'
const toggle = [true, false] as const
const count = (max: number, min = 0) => ({ min, max })
const decimal = (max: number, min = 0): Choice => ({ min, max, step: 'any' })

// Empty slot lists are global only. New presets use initialOptions instead.
const champions: Record<number, [string, Fields][]> = {
  1: [['E', { reflect: toggle }]],
  4: [['W', { card: ['Gold', 'Red', 'Blue'] }], ['', { deckStacks: count(3) }]],
  16: [['E', { stays: toggle }]],
  21: [['AA Q', { sameTarget: toggle }], ['Q', { bounce: toggle }]],
  25: [['R', { tether: toggle }]],
  30: [['W', { crossed: toggle }], ['E', { seconds: { min: 0.25, max: 120, step: 0.25 } }]],
  31: [['', { feastStacks: count(1000) }]],
  32: [['*', { cursed: toggle }]],
  40: [['Q', { charged: toggle }], ['E', { selfShield: toggle }], ['AA W', { bonusMoveSpeed: decimal(100000) }]],
  43: [['W', { tether: toggle }]],
  45: [['', { evilStacks: count(100000) }]],
  51: [['AA', { brush: toggle }], ['W', { trapped: toggle }], ['W E', { markSeconds: decimal(headshotWindow, Number.MIN_VALUE) }]],
  53: [['AA E', { staticReady: toggle }]],
  54: [['AA W E', { graniteShield: toggle }]],
  57: [['E', { brush: toggle }]],
  63: [['W', { ablaze: toggle }]],
  67: [['E', { wall: toggle }], ['', { silverStacks: count(2) }]],
  75: [['', { nasusStacks: count(100000) }]],
  76: [['AA Q W E', { form: ['human', 'cougar'] }], ['Q', { distance: ['min', 'max'] }]],
  86: [['', { itemAttackSpeed: decimal(3) }]],
  101: [['W', { center: toggle }]],
  103: [['Q', { pass: ['out', 'back', 'both'] }], ['W', { flames: count(3, 1) }]],
  110: [['Q', { charged: toggle }]],
  111: [['E', { waves: count(3, 1) }]],
  112: [['E', { upgraded: toggle, stays: toggle }]],
  113: [['R', { maxRange: toggle }]],
  115: [['', { shortFuse: toggle }], ['E', { mines: count(11, 1) }], ['R', { center: toggle }]],
  122: [['Q', { blade: toggle }], ['AA Q W R', { bleedStacks: count(5) }]],
  134: [['W R', { upgraded: toggle }], ['R', { spheres: count(7, 3) }],
    ['Q W E R', { splinterEligible: toggle }], ['', { splinters: count(120) }]],
  142: [['Q', { maxRange: toggle }]],
  161: [['W', { secondHit: decimal(120, Number.MIN_VALUE) }]],
  222: [['R', { maxRange: toggle }]],
  412: [['AA', { charged: toggle }], ['', { souls: count(100000) }]],
  518: [['Q', { blooms: count(3, 1) }]],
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
  if (key === 'charged' && id === 412) return 'flayCharged'
  if (key === 'center' && id === 101) return 'centerW'
  if (key === 'tether' && id === 43) return 'tetherW'
  if (key === 'brush' && id === 57) return 'saplingBrush'
  return key
}

export function validConditions(value: unknown, id: number, scope: Scope, action?: string): value is Conditions | undefined {
  if (value === undefined) return true
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const allowed = choices(id, scope, action)
  return Object.entries(value).every(([key, v]) => {
    const choice = allowed[key]
    if (!Object.hasOwn(allowed, key) || !choice) return false
    if ('min' in choice) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < choice.min || v > choice.max) return false
      if (choice.step === 0.25) return Number.isInteger(v * 4)
      return choice.step !== undefined || Number.isInteger(v)
    }
    return choice.some(item => item === v)
  })
}
