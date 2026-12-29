import { expect, it } from 'vitest'
import type { BuildContext, DamageHit, EffectContext } from '~/utils/damage/types'
import { unmarkedDash } from '~/utils/damage/build/rune-coverage'
import { resolveRunes } from '~/utils/damage/build/rune-resolve'
import { axiom, sorcery } from '~/utils/damage/build/rune-sorcery'
import { example } from './form-cases'

const owner = (championId: number) => ({
  championId, level: 11, base: { attackDamage: 80, health: 1000 },
  build: { items: [], runes: [{ id: 8439, active: true }] },
}) as unknown as BuildContext
const cast = (key: string, form: string) => ({
  key, time: 0, counters: {}, conditions: { form }, attacker: { attackDamage: 80, abilityPower: 0, health: 1000 },
}) as unknown as EffectContext

it('asks for Sudden Impact only on the form that can dash', () => {
  for (const [id, key, mobile, still] of [
    [126, 'Q', 'hammer', 'cannon'], [60, 'Q', 'spider', 'human'],
    [60, 'E', 'spider', 'human'], [76, 'W', 'cougar', 'human'],
  ] as const) {
    expect(() => unmarkedDash(owner(id), cast(key, mobile))).toThrow()
    expect(() => unmarkedDash(owner(id), cast(key, still))).not.toThrow()
  }
  for (const form of ['mini', 'mega']) expect(() => unmarkedDash(owner(150), cast('E', form))).toThrow()
})

it('distinguishes the single, area and periodic damage of the same button', () => {
  for (const [id, key, form, ticks] of [
    [76, 'Q', 'cougar', 8], [76, 'Q', 'human', 8], [76, 'W', 'human', 2], [76, 'W', 'cougar', 4],
    [76, 'E', 'cougar', 4], [60, 'Q', 'spider', 8], [60, 'Q', 'human', 8], [60, 'W', 'human', 4],
    [126, 'Q', 'cannon', 4], [126, 'Q', 'hammer', 4], [126, 'E', 'hammer', 8], [126, 'W', 'hammer', 2],
    [150, 'E', 'mini', 8], [150, 'E', 'mega', 4], [150, 'W', 'mega', 4],
  ] as const) {
    const added: DamageHit[] = []
    sorcery(owner(id), cast(key, form), 8992, [{ type: 'magic', amount: 100, tag: 'ability' }], added)
    expect(added, id + key + form).toHaveLength(ticks)
  }
  expect(axiom(owner(150), { key: 'R', source: 'R', conditions: { form: 'mega' } })).toBe(0.08)
})

it('arms Aftershock on Cocoon and Thundering Blow only in their respective forms', () => {
  for (const [id, form, triggers] of [
    [60, 'human', true], [60, 'spider', false], [126, 'hammer', true], [126, 'cannon', false],
  ] as const) {
    const added: DamageHit[] = []
    resolveRunes(owner(id), cast('E', form), [], added)
    expect(added.map(h => h.source)).toEqual(triggers ? ['8439'] : [])
  }
})

it('skips the rune cast on a transformation and reads the new form on the next button', () => {
  const { data, run } = example(76, 'human')
  data.resolveBuild = context => context.side === 'target' ? {} : {
    onCast: (action, hits) => {
      const added: DamageHit[] = []
      if (action.key === 'R') return { reason: 'effect' }
      sorcery(context, action, 8992, hits, added)
      return { hits: added }
    },
  }
  const combo = run('R', 'W').combo
  expect(combo.events.filter(e => e.source === '8992')).toHaveLength(4)
})
