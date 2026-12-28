import type { RuneTreeResponse } from '#shared/types/static-data'
import type { BuildContext, BuildEffects, DamageHit, EffectContext, EffectResult, ResolveBuild } from '../types'
import type { BuildRoster } from './attributes'
import type { BuildItems, DamageShop } from './shop'
import { getActiveLocale } from '#common/utils/i18n'
import { after, before } from '../clock'
import { failure, refuse } from '../errors'
import { supportedPatch } from '../patch'
import { amplifiable } from './amplification'
import { attributes } from './attributes'
import { giantSlayer, outgoingItems } from './item-amplifiers'
import { attackModifiers } from './item-attacks'
import { cinderbloom, itemHits, platingEffect, reviewedEffect } from './item-effects'
import { itemTenacity } from './item-tenacity'
import { snapshotGuard } from './progression'
import { resistanceEffects } from './resistances'
import { runeEffects } from './rune-effects'
import { runeTenacity, validRuneSelection } from './runes'
import { buildCost, createDamageShop } from './shop'
import { castSpell, checkSpellSpeed, smiteSlow, validateSpells } from './spells'
import { corruption, defensiveStats } from './sustained'

export { itemTenacity } from './item-tenacity'
export { buildCost, createDamageShop, readItemStats } from './shop'
export type { BuildItems, DamageShop, ShopItem } from './shop'
export { validRuneSelection } from './runes'
export { searchBuilds } from './search'
export type { Search, SearchResult, Suggestion } from './search'

function applyCast(owner: BuildContext, cast: EffectContext, hits: readonly DamageHit[], stats: ReturnType<typeof attributes>, pt: boolean): EffectResult {
  const { items, runes } = owner.build
  if (owner.side === 'target') {
    // Control still uses the full duration. Refuse what a shorter one could change.
    if (cast.counters.runeNeedsControl && (itemTenacity(items) || runeTenacity(runes))) {
      refuse(pt
        ? 'O resultado depende da duração do controle e a tenacidade do alvo ainda não é aplicada.'
        : 'This result depends on control duration and target tenacity is not applied yet.')
    }
    const plating = platingEffect(items, hits)
    const multipliers = defensiveStats(owner, cast, hits)
    for (const type of ['physical', 'magic'] as const)
      multipliers[type] *= plating.multipliers?.[type] ?? 1
    giantSlayer(owner, cast, hits, multipliers)
    return { multipliers }
  }
  if (cast.key === 'item' && !items.some(item => item.id === cast.itemId)) refuse('build')
  checkSpellSpeed(owner, cast, hits, pt)
  const spell = castSpell(owner, cast, stats.summonerHaste, pt)
  const added = [...spell, ...itemHits(owner, cast, [...hits, ...spell], stats.itemHaste)]
  const { counters, time } = cast
  const pending = before(time, counters.pendingBonusHit ?? 0)
  const pressed = before(time, counters.pressUntil ?? 0)
  const focused = before(time, counters.hypershotUntil ?? 0)
  const rune = runeEffects(owner, cast, hits, added)
  smiteSlow(owner, cast)
  const all = [...hits, ...added]
  const critical = cinderbloom(items, cast, all, stats.bonus.critDamage)
  const { scale, horizon } = resistanceEffects(items, cast, hits, all)
  attackModifiers(owner, cast, all, scale, stats.itemHaste)
  // The engine locks a hit's multiplier at cast time. Do not keep an old
  // scale on outstanding echoes when the next action activates a buff.
  if (pending && ((!pressed && before(time, counters.pressUntil ?? 0))
    || (!focused && before(time, counters.hypershotUntil ?? 0)))) refuse('timing')
  for (const hit of all) {
    if (hit.delay && amplifiable(hit))
      counters.pendingBonusHit = Math.max(counters.pendingBonusHit ?? 0, after(time, hit.delay))
  }
  const rift = items.find(item => item.id === 4633)
  const voidBonus = rift ? corruption(rift, cast, all) : 0
  outgoingItems(items, cast, all, scale, rune + horizon + voidBonus, critical)
  return { hits: added, multipliers: scale }
}

function resolve(owner: BuildContext, shop: DamageShop, tree: RuneTreeResponse | null | undefined, roster: BuildRoster, pt: boolean): BuildEffects {
  const { build, side } = owner
  const assumptions: string[] = []
  validateSpells(build.spells)
  if (buildCost(shop, build.items) == null)
    refuse(pt ? 'Compra inválida na loja do Rift' : 'Invalid Rift shop purchase')
  for (const { id } of build.items) {
    const entry = shop.get(id)!
    if (!entry.stats) refuse((pt ? 'Atributos incompletos do item ' : 'Incomplete stats for item ') + id)
    if (id === 3031 && entry.stats.critDamage == null) refuse('stats')
    if (!reviewedEffect(id, side, entry.effect)) {
      if (id === 4005) refuse(pt
        ? 'Mandato Imperial (4005) exige o instante da imobilização e da marca.'
        : 'Imperial Mandate (4005) requires immobilization and mark timing.')
      refuse((pt ? 'Efeito não verificado do item ' : 'Unverified effect for item ') + id)
    }
  }
  if (build.runes.length) {
    if (!tree) refuse('data')
    if (!validRuneSelection(build.runes, tree)) refuse(pt ? 'Combinação de runas inválida' : 'Invalid rune combination')
  }
  const stats = attributes(owner, shop, roster)
  if (build.items.length || build.runes.length) {
    assumptions.push(pt
      ? 'Um alvo, sem cura ou movimento. Efeitos prontos no início, salvo condição informada. Acúmulos iniciais têm duração completa em 0 s.'
      : 'One target, no healing or movement. Effects start ready unless specified. Initial stacks have their full duration at 0 s.')
  }
  if (build.items.some(item => [3003, 3004, 3070, 3119].includes(item.id))) {
    assumptions.push(pt
      ? 'Nos itens de mana acumulável, informe em acúmulos os pontos de mana já obtidos.'
      : 'For mana-stacking items, enter the mana points already earned as stacks.')
  }
  if (build.items.some(item => item.id === 6657) || build.runes.some(rune => rune.id === 8236)) {
    assumptions.push(pt
      ? 'O intervalo para o próximo acúmulo periódico começa em 0 s.'
      : 'The interval to the next periodic stack starts at 0 s.')
  }
  if (side === 'attacker' && build.items.some(item => item.id === 4628 || item.id === 8020)) {
    assumptions.push(pt
      ? 'Ativo indica alcance válido para o item. Foco do Horizonte exige pelo menos 600 unidades e Máscara Abissal até 700.'
      : 'Active means in range. Horizon Focus requires at least 600 units and Abyssal Mask at most 700.')
  }
  if (side === 'attacker' && build.items.some(i => i.id === 3036 || i.id === 2523)) {
    assumptions.push(pt
      ? 'Vida informada do boneco é base. Para a C44, informe a distância entre as bordas dos campeões.'
      : 'Dummy health is base health. For C44, enter edge-to-edge champion distance.')
  }
  if (side === 'attacker' && build.spells.includes(14)) {
    assumptions.push(pt
      ? 'Dano do Incendiar segundo a League of Legends Wiki, pois os arquivos do patch não o trazem. Começa no instante do uso.'
      : 'Ignite damage is from the League of Legends Wiki, as the patch files do not carry it. It starts on cast.')
  }
  if (side === 'attacker' && build.spells.includes(11)) {
    assumptions.push(pt
      ? 'Dano (40) e lentidão (2 s) de Golpear em campeões segundo a League of Legends Wiki, pois os arquivos do patch não os trazem.'
      : 'Smite damage (40) and slow (2 s) on champions are from the League of Legends Wiki, as the patch files do not carry them.')
  }
  if (side === 'attacker' && build.spells.includes(3)) {
    assumptions.push(pt
      ? 'Exaustão atinge o alvo selecionado no seu passo e a lentidão dura 3 s.'
      : 'Exhaust hits the selected target on its step and the slow lasts 3 s.')
  }
  if (side === 'attacker' && build.spells.includes(12)) {
    assumptions.push(pt ? 'O passo do Teleporte é o instante da chegada.' : 'A Teleport step is the instant of arrival.')
  }
  if (side === 'target' && build.spells.length) {
    assumptions.push(pt ? 'O alvo não usa feitiços de invocador.' : 'The target does not cast summoner spells.')
  }
  const checkSnapshot = snapshotGuard(owner, pt)
  return {
    bonus: stats.bonus, bonusMana: stats.bonusMana ?? 0, assumptions,
    ...(side === 'attacker' && {
      itemAttackSpeed: stats.itemAttackSpeed,
      ...('moveSpeedFlat' in stats && { moveSpeedFlat: stats.moveSpeedFlat, moveSpeedPercent: stats.moveSpeedPercent }),
    }),
    onCast(cast, hits) {
      try {
        const result = applyCast(owner, cast, hits, stats, pt)
        if (checkSnapshot) checkSnapshot(cast, result.hits?.length ? [...hits, ...result.hits] : hits)
        return result
      }
      catch (error) {
        return { reason: failure(error) }
      }
    },
  }
}

/**
 * Bind the static en_US item map for this exact patch once, outside the
 * simulation and search loops. The roster is the same one loadDamageData
 * returned. Only the engine's per-line counters carry mutable combat state.
 */
export function createResolveBuild(
  patch: string, items: BuildItems, runeTree?: RuneTreeResponse | null, roster: BuildRoster = {}, locale = getActiveLocale(),
): ResolveBuild {
  const shop = createDamageShop(items)
  return (owner) => {
    if (patch !== owner.patch || !supportedPatch(patch)) return { reason: 'patch' }
    try {
      return resolve(owner, shop, runeTree, roster, locale.startsWith('pt'))
    }
    catch (error) {
      return { reason: failure(error) }
    }
  }
}
