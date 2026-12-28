import { afterEach, describe, expect, it, vi } from 'vitest'
import { optionalValue, spellField, valueAt } from '~/utils/damage/formula'
import type { Bin } from './patch-fixtures'
import { named, stat } from './motor-fixtures'
import { file, play, rowIn, serve, spellIn } from './patch-fixtures'

// Rules that take values from outside a calculation must follow its changes too.
const patch = '16.25.1'
afterEach(() => { vi.unstubAllGlobals() })

/** Serves one champion file after a change in it. */
function change(alias: string, edit: (bin: Bin) => void) {
  const bin = file(`${alias}.bin.json`)
  edit(bin)
  serve({ [`${alias}.bin.json`]: bin })
}
const enter = (script: string, calculation: string, part: unknown) => (bin: Bin) =>
  spellIn(bin, script).mSpellCalculations[calculation].mFormulaParts.push(part)

describe('a calculation that gains a term', () => {
  it.each([
    [18, 'tristana', 'TristanaE', 'ActiveDamage', 'E', 'W'],
    [51, 'caitlyn', 'CaitlynR', 'RTotalDamage', 'R', 'Q'],
    [57, 'maokai', 'MaokaiQ', 'TotalPercentHealth', 'Q', 'W'],
  ] as const)('refuses the line of champion %i (%s, %s %s) and keeps the others', async (id, alias, script, name, key, other) => {
    change(alias, enter(script, name, stat(0.1, 12, 2)))
    const { line } = await play({ id, level: 11, patch, ranks: { Q: 2, W: 2, E: 2, R: 2 } })
    expect(line(key)).toMatchObject({ reason: 'changed', total: null })
    expect(line(other).reason).toBeNull()
  })

  it('refuses the kit values read beside it', async () => {
    // Syndra counts splinters with values of the passive, whatever the spell.
    change('syndra', enter('SyndraPassive', 'StacksPerProc', named('MarkDuration')))
    const { line } = await play({ id: 134, level: 11, patch, ranks: { Q: 5 } })
    expect(line('Q').reason).toBe('changed')
    expect(line('AA').reason).toBeNull()
  })

  it('refuses the stats read beside it, only once the skill is active', async () => {
    change('ashe', enter('AsheQ', 'EmpoweredDamage', named('BonusAS')))
    const focused = { initial: [{ key: 'focus', stacks: 4, remaining: 4 }] }
    const active = await play({ id: 22, level: 11, patch, ranks: { Q: 5, W: 5 }, attacker: focused, combo: ['Q', 'AA'] })
    expect(active.combo.reason).toBe('changed')
    expect(active.line('W').reason).toBeNull()
  })
})

describe('a spell with values and no calculation', () => {
  it('refuses a new value name, which may be a new ratio', async () => {
    change('garen', bin => spellIn(bin, 'GarenR').DataValues.push({ name: 'ADRatio', values: [0, 1, 1, 1] }))
    const { line, data } = await play({ id: 86, level: 11, patch, ranks: { Q: 5, R: 2 } })
    expect(data.champions[86]!.changes).toEqual(['garenr/values'])
    expect(line('R')).toMatchObject({ reason: 'changed', total: null })
    expect(line('Q').reason).toBeNull()
  })

  it('refuses every hit of a learned passive that touches them all', async () => {
    change('darius', bin => spellIn(bin, 'DariusAxeGrabCone').DataValues.push({ name: 'BonusPen', values: [0, 1, 1, 1] }))
    const learned = await play({ id: 122, level: 11, patch, ranks: { W: 5, E: 1 } })
    expect(learned.line('W').reason).toBe('changed')
    const without = await play({ id: 122, level: 11, patch, ranks: { W: 5 } })
    expect(without.line('W').reason).toBeNull()
  })

  it('follows a changed value', async () => {
    change('garen', (bin) => { rowIn(bin, 'GarenR', 'BaseDamage').values[2] = 230 })
    const { line } = await play({ id: 86, level: 11, patch, ranks: { R: 2 } })
    expect(line('R').total).toBeCloseTo(230, 6)
  })
})

describe('Twisted Fate cards', () => {
  const red = (combo: ['W']) => play({
    id: 4, level: 11, patch, ranks: { W: 5 }, combo, attacker: { items: [{ id: 3089 }], conditions: { card: 'Red' } },
  })

  it('take the ratios written in the calculation', async () => {
    serve()
    // 90 + 73.9375 AD + 70% of 169 AP.
    expect((await red(['W'])).combo.total).toBeCloseTo((90 + 73.9375 + 0.7 * 169) / 1.4360125, 3)
    change('twistedfate', (bin) => {
      spellIn(bin, 'PickACard').mSpellCalculations.RedDamage.mFormulaParts[2].mCoefficient = 0.9
    })
    expect((await red(['W'])).combo.total).toBeCloseTo((90 + 73.9375 + 0.9 * 169) / 1.4360125, 3)
  })

  it('refuse only the card whose calculation changed', async () => {
    change('twistedfate', enter('PickACard', 'RedDamage', stat(0.1, 12, 2)))
    expect((await red(['W'])).combo.reason).toBe('changed')
    expect((await play({ id: 4, level: 11, patch, ranks: { W: 5 } })).line('W').reason).toBeNull()
  })
})

it('covers every way to read a loose value', () => {
  const spell = { mScriptName: 'Bolt', mSpell: { cooldownTime: [0, 8], DataValues: [{ name: 'Ratio', values: [0, 2] }] } }
  const readers = [
    (changes: string[]) => valueAt({ stats: {}, bin: { a: spell }, changes }, 'Bolt', 'Ratio', 1),
    (changes: string[]) => optionalValue({ stats: {}, bin: { a: spell }, changes }, 'Bolt', 'Ratio', 1),
    (changes: string[]) => spellField({ stats: {}, bin: { a: spell }, changes }, 'Bolt', 'cooldownTime', 1),
  ]
  expect(readers.map(read => read(['boltstorm/damage']))).toEqual([2, 2, 8])
  for (const read of readers) expect(() => read(['bolt/damage'])).toThrow('changed')
})
