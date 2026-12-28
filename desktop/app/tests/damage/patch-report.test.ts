import { describe, expect, it } from 'vitest'
import { itemContents, runeContents, spellFields } from '~/utils/damage/fingerprint'
import type { Entry } from '../../scripts/damage-patch-report'
import { assemble, championEntries, contentEntries } from '../../scripts/damage-patch-report'
import { stat } from './motor-fixtures'
import { file, rowIn, spellIn } from './patch-fixtures'

const files = 'Files: [before](a), [now](b)'
const literals = new Set(['garene', 'garenq', 'garenr', 'totaldamage'])
const text = (entry?: Entry) => [entry?.title, ...entry?.lines ?? []].join('\n')

describe('champions', () => {
  const garen = () => file('garen.bin.json')

  it('show the button, the formula on both sides and what the app does', () => {
    const after = garen()
    spellIn(after, 'GarenE').mSpellCalculations.TotalDamage.mFormulaParts.push(stat(0.002, 12, 2))
    rowIn(after, 'GarenE', 'BaseDamagePerTick').values[1] = 5
    const [entry, ...rest] = championEntries({
      name: 'Garen', before: garen(), after, literals, files,
      differences: [{ key: 'garene/totaldamage', state: 'changed', accepted: false }],
    })
    expect(rest).toEqual([])
    expect(entry!.priority).toBe(1)
    expect(entry!.title).toBe('Garen · E · `garene/totaldamage` changed')
    expect(entry!.lines).toEqual([
      expect.stringContaining('the app refuses the lines and combos that use it'),
      'Entered: `0.002 × bonus max health`',
      'Before: `BaseDamagePerTick + ADRatioPerTick × AD`',
      'Now: `BaseDamagePerTick + ADRatioPerTick × AD + 0.002 × bonus max health`',
      'Value: `BaseDamagePerTick 4/7/10/13/16 → 5/7/10/13/16`',
      files,
    ])
  })

  it('list a value the app recalculates apart from what waits', () => {
    const after = garen()
    rowIn(after, 'GarenR', 'BaseDamage').values[1] = 150
    const [entry] = championEntries({ name: 'Garen', before: garen(), after, literals, files, differences: [] })
    expect(entry).toEqual({
      priority: 5, title: 'Garen · R · `GarenR` values', lines: ['Value: `BaseDamage 125/200/275 → 150/200/275`', files],
    })
  })

  it('say when the calculator does not read the spell, or there is no earlier file', () => {
    const differences = [{ key: 'garene/totaldamage', state: 'new' as const, accepted: true }]
    const [entry] = championEntries({ name: 'Garen', before: null, after: garen(), literals: new Set(), files, differences })
    expect(entry!.priority).toBe(4)
    expect(text(entry)).toContain('accepted in this file')
    expect(text(entry)).toContain('does not read this spell')
    expect(text(entry)).toContain('Now: `BaseDamagePerTick + ADRatioPerTick × AD`')
  })
})

describe('items and runes', () => {
  it('name the item and each value that moved', () => {
    const after = file('items.cdtb.bin.json')
    after['Items/3153'].mFlatPhysicalDamageMod = 45
    after['{973182a1}'].mMaxGroupOwnable = 2
    const [entry] = contentEntries({
      kind: 'items', names: new Map([['3153', 'Blade of The Ruined King']]), ids: new Set(['3153']), spellFields, files,
      before: itemContents(file('items.cdtb.bin.json')), after: itemContents(after),
      differences: [{ key: '3153', state: 'changed', accepted: false }],
    })
    expect(entry!.priority).toBe(2)
    expect(entry!.title).toBe('Item · Blade of The Ruined King · `3153` changed')
    expect(entry!.lines).toEqual([
      expect.stringContaining('Its numbers are written in our code'),
      'Value: `mFlatPhysicalDamageMod 40 → 45`', 'Value: `purchaseLimit.{973182a1} 1 → 2`', files,
    ])
  })

  it('quote both texts of a rune', () => {
    const after = file('perks.json')
    after[0].longDesc = after[0].longDesc.replace('70 - 240', '60 - 230')
    const [entry] = contentEntries({
      kind: 'runes', names: new Map([['8112', 'Electrocute']]), ids: new Set(), spellFields, files,
      before: runeContents(file('perks.json')), after: runeContents(after),
      differences: [{ key: '8112', state: 'changed', accepted: false }],
    })
    expect(text(entry)).toMatch(/Electrocute[^]*70 - 240[^]* → [^]*60 - 230/)
  })
})

describe('the whole report', () => {
  const entries = Array.from({ length: 40 }, (_, i): Entry =>
    ({ priority: i % 2 ? 1 : 5, title: `Entry ${i}`, lines: ['x'.repeat(100)] }))

  it('puts what needs a decision first', () => {
    const report = assemble(['Intro'], entries)
    expect(report).toContain('- Needs a decision: **20**')
    expect(report.indexOf('### Entry 39')).toBeLessThan(report.indexOf('### Entry 0'))
    expect(report).not.toContain('Cut:')
  })

  it('never cuts in silence', () => {
    const report = assemble(['Intro'], entries, 2000)
    expect(report.length).toBeLessThanOrEqual(2000)
    const shown = report.match(/^### /gm)!.length
    expect(report.split(`Cut: ${40 - shown} of 40 entries`)).toHaveLength(3)
  })
})
