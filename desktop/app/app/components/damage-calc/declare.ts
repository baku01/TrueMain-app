import { tr } from '#common/utils/i18n'
import type { ActionKey, Conditions, DamageLine, DamageResult, DamageScenario } from '~/utils/damage/types'
import { choices, conditionLabel } from './conditions'

/** What a kit cannot guess, by champion and button: each condition with the refusal it raises while unstated. */
const needed: Record<number, Partial<Record<ActionKey, Record<string, string>>>> = {
  7: { R: { mimic: 'variant' } },
  8: { E: { charged: 'variant' } },
  14: { Q: { charged: 'variant' }, R: { fullCharge: 'variant' } },
  34: { R: { fullyFormed: 'variant', ticks: 'stacks' } },
  55: { R: { knives: 'stacks' } },
  69: { W: { ticks: 'stacks' } },
  84: { AA: { ring: 'passive' } },
  90: { W: { voidlingHits: 'stacks' } },
  91: { Q: { closeRange: 'variant' }, W: { returnAfter: 'timing' } },
  105: { R: { fish: 'variant' } },
  119: { AA: { spinningAxe: 'passive' } },
  121: { Q: { isolation: 'variant' }, AA: { unseen: 'passive' } },
  131: { W: { orbs: 'variant' } },
  145: { Q: { evolvedQ: 'variant' }, W: { evolvedW: 'variant' } },
  163: { Q: { workedGround: 'variant' }, W: { stones: 'stacks' }, E: { stones: 'stacks' } },
  202: { AA: { shot: 'passive' } },
  238: { Q: { shurikens: 'variant' } },
  245: { Q: { returnAfter: 'timing' } },
  266: { W: { tether: 'variant' } },
  498: { E: { feathersHit: 'stacks' } },
  516: { R: { redirected: 'variant' } },
}

interface Press { key: ActionKey, conditions: Conditions }

/** The first press whose unstated condition explains the refusal puts its name in the reason. */
function explain<Line extends DamageLine>(line: Line, championId: number, presses: Press[]): Line {
  for (const { key, conditions } of presses) {
    const missing = Object.entries(needed[championId]?.[key] ?? {}).filter(([name]) => conditions[name] === undefined)
    if (missing.some(([, reason]) => reason === line.reason))
      return { ...line, reason: `declare:${championId}:${missing.map(([name]) => name).join(',')}` }
  }
  return line
}

export function declared(result: DamageResult, { attacker, combo }: DamageScenario): DamageResult {
  const id = attacker.championId
  const own = attacker.conditions ?? {}
  const sequence = combo.map(step => ({ key: step.key, conditions: { ...own, ...step.conditions } }))
  return {
    ...result,
    targets: result.targets.map(target => ({
      ...target,
      lines: target.lines.map(line => explain(line, id, [{ key: line.key as ActionKey, conditions: own }])),
      combo: explain(target.combo, id, sequence),
      fight: explain(target.fight, id, [{ key: 'AA', conditions: own }]),
    })),
  }
}

/** The text of a `declare:` code, naming each condition as its field does. Null for any other code. */
export function declareText(code: string) {
  const [kind, id, names] = code.split(':')
  if (kind !== 'declare' || !id || !names) return null
  const fields = choices(Number(id), 'attacker')
  const labels = names.split(',').map(name => tr('dc.' + conditionLabel(Number(id), name, fields[name]!)))
  return tr('dc.declare', { names: labels.join(', ') })
}
