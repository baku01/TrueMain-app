import type { RuneTreeResponse } from '#shared/types/static-data'
import type {
  BuildContext, BuildEffects, DamageHit, EffectContext, EffectResult, Impact, ImpactOutcome, Moment, ResolveBuild,
} from '../types'
import type { BuildRoster } from './attributes'
import type { BuildItems, DamageShop } from './shop'
import { getActiveLocale } from '#common/utils/i18n'
import { failure, refuse } from '../errors'
import { supportedPatch } from '../patch'
import { attributes } from './attributes'
import { composeAfterImpact, composeOnImpact, composeSlotHaste, composeStatsAt } from './impact'
import { attackModifiers } from './item-attacks'
import { itemControls, itemHits, reviewedEffect, timedItems } from './item-effects'
import { itemCooldowns, itemManaRegen } from './item-rotation'
import { itemStacksOnCast } from './item-stats'
import { snapshotGuard } from './progression'
import { runeEffects } from './rune-effects'
import { runeAssumptions } from './rune-impact'
import { runeManaRegen, validRuneSelection } from './runes'
import { buildCost, createDamageShop } from './shop'
import { castSpell, checkSpellSpeed, spellControls, spellCooldowns, validateSpells } from './spells'

export { itemTenacity } from './item-tenacity'
export { buildCost, createDamageShop, readItemStats } from './shop'
export type { BuildItems, DamageShop, ShopItem } from './shop'
export { validRuneSelection } from './runes'
export { searchBuilds } from './search'
export type { Search, SearchResult, Suggestion } from './search'

type Attributes = ReturnType<typeof attributes>

// What happens once per cast. Everything that reads a single impact is in the hooks.
function applyCast(
  owner: BuildContext, cast: EffectContext, hits: readonly DamageHit[], stats: Attributes, roster: BuildRoster, pt: boolean,
): EffectResult {
  const { items } = owner.build
  if (cast.key === 'item' && !items.some(item => item.id === cast.itemId)) refuse('build')
  // Overlord's Bloodmail is read once, so a step cannot move the health it saw.
  if (items.some(item => item.id === 2501)
    && cast.conditions.attackerHealthFraction !== owner.build.conditions?.attackerHealthFraction) refuse('variant')
  checkSpellSpeed(owner, cast, hits, pt)
  const spell = castSpell(owner, cast, stats.summonerHaste, pt)
  const added = [...spell, ...itemHits(owner, cast, [...hits, ...spell], stats.itemHaste)]
  runeEffects(owner, cast, hits, added, owner.championId == null ? undefined : roster[owner.championId])
  const refund = itemStacksOnCast(owner, cast, stats.itemHaste)
  const multipliers = attackModifiers(owner, cast, [...hits, ...added], stats.itemHaste)
  const controls = [...spellControls(owner, cast), ...itemControls(cast)]
  return {
    hits: added,
    ...(multipliers && { multipliers }),
    ...(controls.length && { controls }),
    ...(refund && { refund }),
  }
}

// What only the ability rotation reads.
function rotationInputs(owner: BuildContext, stats: Attributes): Partial<BuildEffects> {
  // Unknown on either side leaves the whole amount unknown.
  const worn = itemManaRegen(owner)
  const page = runeManaRegen(owner)
  const manaRegen = worn && page && { flat: worn.flat + page.flat, percent: worn.percent + page.percent }
  return {
    cooldowns: { ...spellCooldowns(owner, stats.summonerHaste), items: itemCooldowns(owner, stats.itemHaste) },
    ...(manaRegen && { manaRegen }),
  }
}

// Without its stacks a haste has no value. A combo reads no cooldown.
function slotHaste(owner: BuildContext) {
  try {
    return composeSlotHaste(owner)
  }
  catch {
    return undefined
  }
}

/** The hooks of a side that wears items or runes. */
function hooks(owner: BuildContext, stats: Attributes): Partial<BuildEffects> {
  const { items, runes } = owner.build
  if (!items.length && !runes.length) return {}
  const haste = slotHaste(owner)
  const timed = timedItems.filter(id => items.some(item => item.id === id))
  return {
    ...(owner.side === 'attacker' && { statsAt: (moment: Moment) => composeStatsAt(owner, moment, stats) }),
    onImpact: (impact: Impact) => composeOnImpact(owner, impact),
    afterImpact: (outcome: ImpactOutcome) => composeAfterImpact(owner, outcome, stats.itemHaste),
    ...(haste && { slotHaste: haste }),
    ...(timed.length && { timedControls: timed }),
  }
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
  // Haunting Guise builds into Liandry's Torment and they share one passive.
  if (side === 'attacker' && build.items.some(i => i.id === 3147) && build.items.some(i => i.id === 6653)) refuse('effect')
  const stats = attributes(owner, shop, roster)
  if (build.items.length || build.runes.length) {
    assumptions.push(pt
      ? 'Um alvo, sem aliados, cura ou movimento. Efeitos prontos no início, salvo condição informada. Acúmulos iniciais têm duração completa em 0 s.'
      : 'One target, no allies, healing or movement. Effects start ready unless specified. Initial stacks have their full duration at 0 s.')
  }
  if (build.items.some(item => [2526, 3003, 3004, 3070, 3119].includes(item.id))) {
    assumptions.push(pt
      ? 'Nos itens de mana acumulável, informe em acúmulos os pontos de mana já obtidos.'
      : 'For mana-stacking items, enter the mana points already earned as stacks.')
  }
  if (side === 'attacker' && build.items.some(item => item.id === 3032)) {
    assumptions.push(pt
      ? 'Na Yun Tal, informe em acúmulos os pontos de chance de crítico já obtidos, de 0 a 25.'
      : 'For Yun Tal, enter the critical strike chance points already earned as stacks, 0 to 25.')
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
  if (side === 'attacker' && build.items.some(i => i.id === 2501) && build.conditions?.attackerHealthFraction == null) {
    assumptions.push(pt
      ? 'Armadura Sangrenta do Suserano: vida cheia, salvo a fração informada.'
      : 'Overlord\'s Bloodmail: full health unless a fraction is given.')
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
  assumptions.push(...runeAssumptions(owner, pt))
  const checkSnapshot = snapshotGuard(owner, pt)
  return {
    bonus: stats.bonus, bonusMana: stats.bonusMana ?? 0, assumptions,
    ...(side === 'attacker' && {
      itemAttackSpeed: stats.itemAttackSpeed,
      ...rotationInputs(owner, stats),
      ...('moveSpeedFlat' in stats && { moveSpeedFlat: stats.moveSpeedFlat, moveSpeedPercent: stats.moveSpeedPercent }),
      ...('standingSpeed' in stats && { standingSpeed: stats.standingSpeed }),
    }),
    ...hooks(owner, stats),
    onCast(cast, hits) {
      try {
        const result = side === 'attacker' ? applyCast(owner, cast, hits, stats, roster, pt) : {}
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
