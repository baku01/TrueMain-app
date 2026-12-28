import { afterEach, describe, expect, it, vi } from 'vitest'
import { damageReason } from '~/utils/damage'
import { kits } from '~/utils/damage/champions'
import { noRepeat } from '~/utils/damage/champions/activation'
import { championPrints } from '~/utils/damage/fingerprint'
import { initialOptions } from '~/utils/damage/initial'
import { pins } from '~/utils/damage/pins'
import { reviewChampion } from '~/utils/damage/review'
import reviewed from '~/utils/damage/reviewed.json'
import { unwatched } from '~/utils/damage/wiki'
import { calc, named, setup, stat } from './motor-fixtures'
import { aliases, cutPrints, file, httpError, play, rowIn, serve, spellIn } from './patch-fixtures'

const patch = '16.25.1'
afterEach(() => { vi.unstubAllGlobals() })

describe('a champion in a newer patch', () => {
  it('calculates with a changed value', async () => {
    const garen = file('garen.bin.json')
    rowIn(garen, 'GarenE', 'BaseDamagePerTick').values[1] = 8
    serve({ 'garen.bin.json': garen })
    const { line, data } = await play({ id: 86, level: 1, patch, ranks: { E: 1 } })
    // 1.25 * (8 + 0.4 * 69) a spin, six against 33 armor and one against 24.75.
    const spin = 1.25 * (8 + 0.4 * 69)
    expect(line('E').total).toBeCloseTo(6 * spin / 1.33 + spin / 1.2475, 3)
    expect(data.champions[86]!.changes).toEqual([])
  })

  it('refuses only what reads a changed structure', async () => {
    // The part that the test server of 17.1 adds to Judgment.
    const garen = file('garen.bin.json')
    spellIn(garen, 'GarenE').mSpellCalculations.TotalDamage.mFormulaParts.push(stat(0.002, 12, 2))
    serve({ 'garen.bin.json': garen })
    const spin = await play({ id: 86, level: 11, patch, ranks: { Q: 5, E: 5 }, combo: ['Q', 'AA', 'E'] })
    expect(spin.data.champions[86]!.changes).toEqual(['garene/totaldamage'])
    expect(spin.line('E')).toMatchObject({ state: 'unsupported', reason: 'changed', total: null })
    expect(spin.combo).toMatchObject({ reason: 'changed', total: null })
    // (150 + 1.5 * 108.4875) / 1.33
    expect(spin.line('Q').total).toBeCloseTo(235.136, 2)
    const strike = await play({ id: 86, level: 11, patch, ranks: { Q: 5 }, combo: ['Q', 'AA'] })
    expect(strike.combo.reason).toBeNull()
  })

  it('refuses a ratio that moved into the calculation, as Ryze E had in 16.23', async () => {
    const ryze = file('ryze.bin.json')
    spellIn(ryze, 'RyzeE').mSpellCalculations.EDamageCalc.mFormulaParts[1] = {
      mCoefficient: 0.6, __type: 'StatByCoefficientCalculationPart',
    }
    serve({ 'ryze.bin.json': ryze })
    const { line } = await play({ id: 13, level: 11, patch, ranks: { Q: 5, E: 5 } })
    expect(line('E').reason).toBe('changed')
    expect(line('Q').reason).toBeNull()
  })

  it('never reads a missing spell as zero', async () => {
    const ryze = file('ryze.bin.json')
    for (const [path, { mScriptName }] of Object.entries<{ mScriptName?: string }>(ryze))
      if (mScriptName === 'RyzeE') Reflect.deleteProperty(ryze, path)
    serve({ 'ryze.bin.json': ryze })
    const { line, data } = await play({ id: 13, level: 11, patch, ranks: { W: 5, E: 5 } })
    expect(data.champions[13]!.changes).toEqual(['ryzee/edamagecalc'])
    expect(line('E')).toMatchObject({ state: 'unsupported', total: null })
    expect(line('W').reason).toBeNull()
  })

  it('refuses only the repeats and starting marks whose duration moved', async () => {
    const thresh = file('thresh.bin.json')
    rowIn(thresh, 'ThreshQ', 'TauntLength').values.fill(2)
    const vayne = file('vayne.bin.json')
    rowIn(vayne, 'VayneSilveredBolts', 'DebuffDuration').values.fill(3)
    serve({ 'thresh.bin.json': thresh, 'vayne.bin.json': vayne })
    const hook = (combo: ('Q' | 'AA')[]) => play({ id: 412, level: 11, patch, ranks: { Q: 5 }, combo })
    expect((await hook(['Q', 'AA'])).combo.reason).toBeNull()
    expect((await hook(['Q', 'Q'])).combo.reason).toBe('changed')
    const marks = [{ key: 'vayne', stacks: 2, remaining: 2 }]
    expect((await play({ id: 67, level: 11, patch, ranks: { W: 5 }, target: { marks } })).line('AA').reason).toBe('changed')
    expect((await play({ id: 67, level: 11, patch, ranks: { W: 5 } })).line('W').reason).toBeNull()
  })
})

describe('items, runes and spells in a newer patch', () => {
  const ruined = { items: [{ id: 3153 }], conditions: { melee: true } }

  it('keeps the ones that did not move', async () => {
    serve()
    const attacker = { ...ruined, runes: [{ id: 8112 }], spells: [4, 14] }
    const { line, data } = await play({ id: 86, level: 18, patch, attacker })
    expect(data.review).toMatchObject({ rules: '16.24', items: new Set([3047, 3089, 3115, 3153]) })
    expect(line('AA').reason).toBeNull()
  })

  it('refuses an item by name when a value or its purchase limit moves', async () => {
    const price = file('items.cdtb.bin.json')
    price['Items/3153'].price += 25
    const limit = file('items.cdtb.bin.json')
    limit['{973182a1}'].mMaxGroupOwnable = 2
    for (const items of [price, limit]) {
      serve({ 'items.cdtb.bin.json': items })
      const changed = await play({ id: 86, level: 18, patch, attacker: ruined })
      expect(changed.line('AA')).toMatchObject({ reason: 'changedItem:3153', total: null })
      const worn = await play({ id: 86, level: 18, patch, target: { items: [{ id: 3153 }] } })
      expect(worn.line('AA').reason).toBe('changedItem:3153')
      const other = await play({ id: 103, level: 18, patch, attacker: { items: [{ id: 3089 }] } })
      expect(other.line('AA').reason).toBeNull()
    }
  })

  it('refuses a rune and a summoner spell by name', async () => {
    const perks = file('perks.json')
    perks[0].longDesc = perks[0].longDesc.replace('70 - 240', '60 - 230')
    const spells = file('summoner-spells.json')
    spells[1].cooldown = 210
    serve({ 'perks.json': perks, 'summoner-spells.json': spells })
    const shock = await play({ id: 81, level: 11, patch, attacker: { runes: [{ id: 8112 }] } })
    expect(shock.line('AA').reason).toBe('changedRune:8112')
    const burn = await play({ id: 81, level: 11, patch, attacker: { spells: [4, 14] } })
    expect(burn.line('F').reason).toBe('changedSpell:14')
    expect(damageReason('changedRune:8112', 'en')).toContain('Rune 8112')
  })

  it('refuses builds, not champions, while the item file is unreachable', async () => {
    serve({ 'items.cdtb.bin.json': new Error('offline') })
    expect((await play({ id: 86, level: 18, attacker: ruined })).line('AA').reason).toBe('data')
    expect((await play({ id: 86, level: 18 })).line('AA').reason).toBeNull()
  })

  it('says which numbers have no file to compare', async () => {
    serve()
    const attacker = { runes: [{ id: 8112 }], spells: [4, 14] }
    const premises = async (version: string) =>
      (await play({ id: 81, level: 11, patch: version, attacker })).line('F').assumptions.filter(code => code.startsWith('wiki'))
    expect(await premises('16.24.1')).toEqual([])
    expect(await premises(patch)).toEqual(['wikiRune:8112', 'wikiSpell:14'])
    expect(damageReason('wikiSpell:14', 'pt-BR')).toContain('Feitiço 14')
  })
})

describe('the patch in use', () => {
  async function choose(versions: string[], changed: Record<string, unknown> = {}) {
    serve({ 'versions.json': versions, ...changed })
    const { chooseDamagePatch } = await import('~/utils/damage')
    return chooseDamagePatch()
  }
  const only24 = (answer: unknown) => (url: string) => url.includes('/16.25') ? answer : undefined
  const reserve = { patch: '16.24.1', game: '16.25.1', rules: '16.24', reason: 'patchSources' }

  it('is the newest one, and the reviewed season after a turn', async () => {
    expect(await choose(['16.25.1', '16.24.1'])).toEqual({ patch, game: patch, rules: '16.24', reason: null })
    expect(await choose(['17.1.1', '16.25.1', '16.24.1']))
      .toEqual({ patch, game: '17.1.1', rules: '16.24', reason: 'patchSeason' })
  })

  it('waits until both sources have the new one', async () => {
    const versions = ['16.25.1', '16.24.1']
    expect(await choose(versions, { 'content-metadata.json': only24(httpError(404)) })).toEqual(reserve)
    expect(await choose(versions, { 'champion.json': only24(httpError(403)) })).toEqual(reserve)
    // The folder of the new patch still holds the previous one.
    expect(await choose(versions, { 'content-metadata.json': only24({ version: '16.24.1+branch' }) })).toEqual(reserve)
  })

  it('fails on a network error instead of quietly using an older patch', async () => {
    await expect(choose(['16.25.1', '16.24.1'], { 'content-metadata.json': only24(new Error('offline')) })).rejects.toThrow('offline')
    await expect(choose(['17.1.1'])).rejects.toThrow('data')
  })

  it('refuses unreviewed numbers and patches outside the season', () => {
    const { scenario, data, run } = setup(99)
    for (const [version, reason] of [['16.24.1', null], [patch, 'patch'], ['16.23.1', 'patch'], ['17.1.1', 'patch']] as const) {
      scenario.patch = data.patch = version
      expect(run().line('AA').reason, version).toBe(reason)
    }
  })
})

describe('fingerprints', () => {
  const prints = (mSpellCalculations: object) => championPrints({ a: { mScriptName: 'Bolt', mSpell: { mSpellCalculations } } })

  it('ignore values and display, and follow cited calculations', () => {
    const cite = { __type: 'GameCalculationModified', mModifiedGameCalculation: 'Base' }
    const known = prints({ Base: calc(named('Damage'), stat(0.5, 2)), Total: cite })
    expect(prints({ Base: { mPrecision: 1, ...calc(named('damage'), stat(0.7, 2)) }, Total: cite })).toEqual(known)
    const moved = prints({ Base: calc(named('Damage'), stat(0.5, 1)), Total: cite })
    expect(moved['bolt/base']).not.toBe(known['bolt/base'])
    expect(moved['bolt/total']).not.toBe(known['bolt/total'])
  })

  it('cover every calculated champion', () => {
    expect(Object.keys(reviewed.champions).sort()).toEqual(Object.keys(kits).sort())
  })

  it('agree with the durations our code repeats', () => {
    const first = new Map(pins.map(([id, , , seconds, use]) => [id + use, typeof seconds === 'number' ? seconds : seconds[0]]))
    // The flight of Lissandra's claw is in no file, so it is a value of the wiki instead.
    expect(unwatched.champions[127]).toContain(`(${noRepeat['127E']} s)`)
    for (const [button, seconds] of Object.entries(noRepeat))
      if (button !== '127E') expect(first.get(button), button).toBe(seconds)
    for (const [id, , , seconds, use] of pins) {
      if (/^[QWER]$/.test(use)) expect(noRepeat[id + use], id + use).toBeDefined()
      else expect(initialOptions(id).find(({ key }) => key === use)?.seconds, id + use).toBe(seconds)
    }
  })

  it('watch the channel of a spell, which is not one of its named values', () => {
    const seconds = (value: number) => Array<number>(7).fill(value)
    const sion = (q: number) => reviewChampion(14, {
      q: { mScriptName: 'SionQ', mSpell: { mChannelDuration: seconds(q) } },
      w: { mScriptName: 'SionW', mSpell: { DataValues: [{ name: 'ShieldDuration', values: seconds(6) }] } },
      r: { mScriptName: 'SionR', mSpell: { mChannelDuration: seconds(8) } },
    }, {}).stale
    expect(sion(2)).toEqual(new Set())
    expect(sion(2.5)).toEqual(new Set(['Q']))
  })

  // Fails until the file written by the "Damage patch" workflow is committed.
  it('match the cut files these tests rely on', () => {
    const cut = cutPrints()
    expect(reviewed.patch).toBe(cut.patch)
    for (const id of Object.keys(aliases) as unknown as (keyof typeof reviewed.champions)[])
      expect(reviewed.champions[id], id).toMatchObject(cut.champions[id]!)
    expect(reviewed.items).toMatchObject(cut.items)
    expect(reviewed.runes).toMatchObject(cut.runes)
    expect(reviewed.spells).toMatchObject(cut.spells)
  })
})
