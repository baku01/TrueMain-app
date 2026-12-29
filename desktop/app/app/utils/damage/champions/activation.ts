import type { AbilityKey, EffectContext } from '../types'
import type { Stance } from './forms'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { repeatSlot } from './forms'

/** Reviewed buttons in Q/W/E/R order, 16.24 client descriptions and spell bins.
 * F: fresh independent cast. H: kit handles repeated hits or charges itself.
 * Z: reactivation has no further damage on this target. X: unsupported repeat.
 * One manual step includes release/detonation of charged or placed spells.
 */
export const activations: Readonly<Record<number, string>> = {
  1: 'FFFX', 17: 'FFFH', 21: 'FFFX', 22: 'HFFF', 25: 'FFFX', 31: 'FFHF',
  63: 'XXXX', 67: 'FXFH', 75: 'FFXX', 76: 'FFFH', 81: 'FHFF', 86: 'FFHF',
  99: 'FFZF', 103: 'FFFH', 115: 'FZFF', 122: 'FFFX',
  15: 'FFFF', 16: 'FFFF', 18: 'FFHF', 32: 'HXFF', 37: 'FFFF', 40: 'ZFFX',
  45: 'FFFF', 51: 'FHFF', 53: 'FFFX', 54: 'FHFF', 61: 'FFFF',
  89: 'FFFF', 101: 'XFFH', 110: 'ZXFF', 111: 'FFFF', 147: 'FFFF',
  222: 'HFFF', 236: 'FFFH', 267: 'FFHF', 518: 'FZFF',
  4: 'FXXZ', 12: 'FFHF', 13: 'FFFF', 30: 'FFHH', 42: 'FFFH',
  43: 'FFFH', 57: 'FFFF', 85: 'FHZX', 112: 'HFFH', 113: 'FFHX',
  117: 'FFHF', 134: 'HXFF', 142: 'XXFX', 161: 'FHFX', 201: 'HFFF',
  412: 'ZFFF', 497: 'FFZF', 711: 'FFFH', 888: 'ZFFF', 902: 'FZFF',
  8: 'FFFX', 24: 'FFFF', 34: 'XFFX', 39: 'FFFF', 55: 'FFFF', 58: 'FFHF', 64: 'HZZF', 69: 'FFFF',
  84: 'FFHH', 90: 'FXFX', 91: 'FFFX', 105: 'FFXF', 121: 'FFFF', 131: 'FFFF', 157: 'FFHF',
  238: 'FHFF', 245: 'FFFF', 254: 'FFFF', 777: 'FFFF', 875: 'FFFF',
  14: 'ZZFZ', 82: 'FFFF', 106: 'FFFF', 516: 'FFFX',
  5: 'FFFF', 19: 'FFFF', 59: 'FFFZ', 80: 'FFFF', 92: 'HFFH', 114: 'FFFF', 164: 'HFFF', 266: 'HFFF',
  29: 'FFFF', 96: 'FFFH', 119: 'HFFX', 145: 'FFFF', 202: 'FFHH', 360: 'FFFF', 429: 'FFFF', 498: 'FFFF',
  2: 'FFFF', 11: 'FFHF', 23: 'FFFF', 48: 'FFFF', 56: 'FFFH', 120: 'HFFF', 234: 'FFFF', 887: 'FFFH',
  3: 'FFFF', 7: 'FZFH', 50: 'FFZH', 79: 'ZFFF', 127: 'FFZF', 143: 'FFFF', 163: 'FFFF', 893: 'HFFH',
  60: 'FFFH', 126: 'FHFH', 150: 'FFFF',
}

/**
 * Buttons that are no ability cast, so nothing that waits for one may see them.
 * `passive`: nothing to press. `attack`: a basic attack under another button. `switch`: only changes form.
 * https://wiki.leagueoflegends.com/en-us/Template:Data_Jinx/Switcheroo! does not set off on-cast effects.
 */
export const roles: Readonly<Record<string, 'passive' | 'attack' | 'switch'>> = {
  '4E': 'passive', '17E': 'passive', '222Q': 'attack', '76R': 'switch', '60R': 'switch', '126R': 'switch',
}

// The first activation resolves the selected hit. A command during these
// windows either moves/cancels the effect or completes that same hit.
export const noRepeat: Readonly<Record<string, number>> = {
  '412Q': 1.5, // ThreshQ.TauntLength, ThreshQLeap
  '888Q': 1, // RenataQ.RootDuration, RenataQRecast hits other enemies
  '85E': 2, // KennenLightningRush.DurationAsBall
  '99E': 5, // LuxLightStrikeKugel.SlowZoneDuration
  '115W': 4, // ZiggsW.BombDuration
  '40Q': 3, // HowlingGale.MaxDuration
  '110Q': 4, // VarusQ.MaxChannelDuration
  '518W': 3, // NeekoW.CloneDuration
  '497E': 5, // RakanE.RecastWindow
  '902W': 6, // MilioW.ZoneDuration
  '64W': 3, // LeeSinWOne.W1ReactivateTime
  '64E': 3, // LeeSinEOne.ReactivateTime
  '14Q': 2, // SionQ channel, the step already holds the release
  '14W': 6, // SionW.ShieldDuration, the step already holds the detonation
  '14R': 8, // SionR channel
  '7W': 4, // LeblancW.SnapbackTimeAllowed, the second press returns to the pad
  '50E': 1.5, // SwainE.RootDuration, the second press only pulls
  '79Q': 4, // GragasQ.BarrelMaxDuration, the step already holds the burst
  '127E': 1.5, // Flight of the claw, from its page alone (wiki.ts). The second press only moves her
  '59R': 3.5, // JarvanIVCataclysm.WallDuration, the second press only drops the arena
  '4R': 6, // Destiny.RecastDuration, +2 seconds per additional rank
}

export function activation(id: number, c: EffectContext, rank = 1, stance?: Stance) {
  const { key, counters, time } = c
  if (key !== 'Q' && key !== 'W' && key !== 'E' && key !== 'R') return 'cast'
  // Vel'Koz Q is represented by one connecting bolt, never both sides of
  // a split. Consecutive commands cannot establish another projectile.
  if (id === 161 && key === 'Q') {
    if (counters.lastBolt === c.step - 1) refuse('timing')
    counters.lastBolt = c.step
  }
  const policy = policyFor(id, key)
  const slot = repeatSlot(key, stance)
  const previous = counters[slot]
  if (previous != null && policy === 'X') refuse('timing')
  if (policy === 'Z') {
    const duration = noRepeat[id + key]
    if (duration == null) refuse('timing')
    const window = id === 4 ? duration + 2 * (rank - 1) : duration
    if (previous != null && before(time, after(previous, window))) {
      // A completed leap, throw, or cancel closes the reactivation window.
      if (![518, 902].includes(id)) Reflect.deleteProperty(counters, slot)
      return 'zero'
    }
  }
  counters[slot] = time
  return 'cast'
}

export function policyFor(id: number, key: AbilityKey) {
  const policy = activations[id]?.['QWER'.indexOf(key)]
  if (!policy || !'FHZX'.includes(policy)) refuse('ability')
  return policy
}
