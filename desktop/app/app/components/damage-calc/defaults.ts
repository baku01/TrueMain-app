import { tr } from '#common/utils/i18n'
import type { Conditions, DamageAttacker, InitialEffect } from '~/utils/damage/types'
import { choices, conditionLabel } from './conditions'
import { marksKey, startingRanks, type BoardTarget, type Side } from './scenario'
import { explicitZero, startingOptions } from './starting'

interface Prefill {
  conditions?: Conditions
  initial?: InitialEffect[]
  marks?: InitialEffect[]
}

/**
 * What the screen states when a champion is picked, so that its abilities calculate before the player
 * says anything. Each value is the one the button alone already assumes in the kit, else the reading that
 * asks the least of the player and of the target, else the full effect where that is what the button does.
 * An ability that needs stacks to exist starts with them.
 */
const prefills: Record<number, Prefill> = {
  8: { conditions: { charged: false } },
  14: { conditions: { charged: false, fullCharge: false } },
  22: { initial: [{ key: 'focus', stacks: 4, remaining: 4 }] },
  25: { conditions: { tether: true } },
  29: { marks: [{ key: 'venom', stacks: 6, remaining: 6 }] },
  30: { conditions: { seconds: 1 } },
  // Six ticks, one each 0.5 s.
  34: { conditions: { fullyFormed: true, ticks: 6 } },
  54: { conditions: { graniteShield: true } },
  // The fight starts with the passive ready.
  53: { conditions: { staticReady: true } },
  // All of them: six a second for 2.5 s.
  55: { conditions: { knives: 15 } },
  60: { conditions: { form: 'human' } },
  67: { conditions: { wall: false } },
  // Her combo starts in human form; the near javelin is the smaller number.
  76: { conditions: { form: 'human', distance: 'min' } },
  91: { conditions: { closeRange: false } },
  105: { conditions: { fish: 'small' } },
  113: { marks: [{ key: 'freeze', stacks: 4, remaining: 5 }] },
  115: { conditions: { mines: 1, center: false } },
  121: { conditions: { isolation: false } },
  // Q lands with the blade, its usual use.
  122: { conditions: { blade: true } },
  126: { conditions: { form: 'cannon' } },
  134: { conditions: { spheres: 3 } },
  150: { conditions: { form: 'mini', bounce: true } },
  // The earliest his Q can be back: ExpandDuration in the game file.
  245: { conditions: { returnAfter: 1.75 } },
  360: { initial: [{ key: 'style', stacks: 6, remaining: 6 }] },
  498: { conditions: { feathersHit: 2 } },
  516: { conditions: { redirected: true } },
}

const own = (effects: InitialEffect[]) => effects.map(effect => ({ ...effect }))

/** For a champion just picked, whose conditions and starting state were cleared. */
export function prefill(attacker: DamageAttacker, previousId?: number) {
  startingRanks(attacker, previousId)
  const { conditions, initial } = prefills[attacker.championId] ?? {}
  if (conditions) attacker.conditions = { ...conditions }
  const zeros = startingOptions(attacker, 'attacker').filter(o => explicitZero(o.key))
  if (zeros.length || initial) {
    attacker.initial = [...zeros.map(o => ({ key: o.key, stacks: 0 })), ...own(initial ?? [])]
  }
}

export function prefillMarks(target: BoardTarget, championId: number, side: Side) {
  const marks = prefills[championId]?.marks
  if (marks) target[marksKey(side)] = own(marks)
}

/** The conditions still as the screen stated them. Starting state and marks are listed on their own. */
export function prefilledText(attacker: DamageAttacker) {
  const id = attacker.championId
  const fields = choices(id, 'attacker')
  return Object.entries(prefills[id]?.conditions ?? {}).flatMap(([key, value]) => {
    if (attacker.conditions?.[key] !== value) return []
    if (id === 150 && key === 'bounce' && attacker.conditions?.form === 'mega') return []
    const shown = typeof value === 'number' ? String(value) : tr('dc.option.' + value)
    return [tr('dc.' + conditionLabel(id, key, fields[key]!)) + ': ' + shown]
  }).join(' · ')
}
