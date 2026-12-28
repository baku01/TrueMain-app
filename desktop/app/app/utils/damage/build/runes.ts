import type { RuneTreeResponse } from '#shared/types/static-data'
import type { BuildContext, DamageRune } from '../types'
import type { DamageShop, ItemStats } from './shop'
import { refuse } from '../errors'
import { inspiration } from './rune-inspiration'
import { enabled, graspHealth, missingRune, stacks } from './rune-state'

export { enabled, stacks } from './rune-state'

/** Group A fraction. Only control.ts may shorten an eligible disable. */
export function runeTenacity(runes: readonly DamageRune[]) {
  return runes.some(r => r.id === 5013) ? 0.15 : 0
}

// CommunityDragon perkstyles.json. A partial page is legal if some complete
// page contains it. In particular, two identical adaptive shards can fit.
function assign(ids: number[], rows: number[][]): boolean {
  if (!ids.length) return true
  return rows.some((row, i) => row.includes(ids[0]!)
    && assign(ids.slice(1), rows.filter((_, j) => j !== i)))
}

export function validRuneSelection(runes: DamageRune[], tree: RuneTreeResponse): boolean {
  if (runes.length > 9) return false
  const ids = runes.map(r => r.id)
  const shard = (id: number) => tree.shardSlots.some(row => row.includes(id))
  if (!assign(ids.filter(shard), tree.shardSlots)) return false
  const perks = ids.filter(id => !shard(id))
  if (!perks.length) return true
  return tree.styles.some((primary) => {
    const rows = [primary.keystones, ...primary.subRows]
    const first = (id: number) => rows.some(row => row.includes(id))
    const secondary = perks.filter(id => !first(id))
    if (secondary.length > 2 || !assign(perks.filter(first), rows)) return false
    return !secondary.length || tree.styles.some(style =>
      style.styleId !== primary.styleId && assign(secondary, style.subRows))
  })
}

// Numeric sources here and in rune-effects.ts are the named rune pages
// under https://wiki.leagueoflegends.com/en-us/ (Rift, 16.24 rules).
// IDs are the patch's CommunityDragon perks.json, not localized names.
export function runeStats(context: BuildContext, bonus: ItemStats, shop: DamageShop) {
  const { build, level, side } = context
  let force = 0
  let conditioning = false
  let overgrowth = false
  for (const rune of build.runes) {
    const { id, active } = rune
    switch (id) {
      // Rune_shard
      case 5008: force += 9; break
      case 5005: bonus.speedRatio = (bonus.speedRatio ?? 0) + 0.1; break
      case 5007: bonus.abilityHaste = (bonus.abilityHaste ?? 0) + 8; break
      case 5001: bonus.health = (bonus.health ?? 0) + 10 * level; break
      case 5011: bonus.health = (bonus.health ?? 0) + 65; break
      case 5010: break // movement
      case 5013: break // target duration checks use runeTenacity
      case 8210: // Transcendence
        bonus.abilityHaste = (bonus.abilityHaste ?? 0) + (level >= 8 ? 10 : level >= 5 ? 5 : 0)
        break
      case 8236: { // Gathering Storm, stacks = completed ten-minute intervals
        const n = stacks(rune.stacks)
        force += 8 * n * (n + 1) / 2
        break
      }
      case 8233: // Absolute Focus
        if (side === 'attacker' && enabled(active)) force += 3 + 27 * (level - 1) / 17
        break
      case 8232: // Waterwalking, fixed river position
        if (side === 'attacker' && enabled(active)) force += 12 + level
        break
      case 8226: // Manaflow Band
        bonus.mana = (bonus.mana ?? 0) + 25 * stacks(rune.stacks, 10)
        break
      case 9104: // Legend: Alacrity
        bonus.speedRatio = (bonus.speedRatio ?? 0) + 0.03 + 0.015 * stacks(rune.stacks, 10)
        break
      case 9103: // Legend: Bloodline
        if (stacks(rune.stacks, 15) === 15) bonus.health = (bonus.health ?? 0) + 85
        break
      case 8347: // Cosmic Insight
        bonus.summonerHaste = (bonus.summonerHaste ?? 0) + 18
        bonus.itemHaste = (bonus.itemHaste ?? 0) + 10
        break
      case 8345: case 8313: case 8316:
        force += inspiration(context, rune, bonus, shop)
        break
      case 8429: conditioning = enabled(active); break // Conditioning
      case 8437: {
        const gains = stacks(rune.stacks)
        if (gains) bonus.health = (bonus.health ?? 0) + gains * graspHealth(build.conditions?.melee)
        break
      }
      case 8451: { // Overgrowth, stacks = groups of eight units
        const n = stacks(rune.stacks)
        bonus.health = (bonus.health ?? 0) + 3 * n
        overgrowth = n >= 15
        break
      }
      case 8005: case 8014: case 8017: case 8299: case 8112: case 8126: case 8237: case 8143:
      case 8128: case 8214: case 8229: case 8992: case 8224:
      case 8401: case 8439:
        break // cast effects
      case 8008: case 9923:
        if (side === 'attacker') missingRune(
          'This rune needs variable attack speed and attack timing.',
          'Esta runa exige velocidade e intervalos variáveis entre ataques.',
        )
        break
      case 8010:
        if (side === 'attacker') missingRune(
          'Conqueror needs adaptive force updates between hits.',
          'Conquistador exige atualizar a força adaptativa entre acertos.',
        )
        break
      case 8369:
        if (side === 'attacker') missingRune(
          'First Strike needs each hit’s damage after mitigation.',
          'Primeiro Ataque exige o dano de cada acerto após a mitigação.',
        )
        break
      case 8473:
        if (side === 'target') missingRune(
          'Bone Plating needs damage reduction after mitigation and a shield check.',
          'Osso Revestido exige redução após a mitigação e verificação do escudo.',
        )
        break
      case 8242:
        if (side === 'target') missingRune(
          'Unflinching needs resistance updates during crowd control.',
          'Inabalável exige atualizar as resistências durante o controle de grupo.',
        )
        break
      case 8137: case 8140: case 8141: case 8321: case 8021: case 8230:
      case 8351: case 8465: case 8360:
        break // no wards, shopping, healing, movement, allies or spell swaps
      case 9105: case 8106:
        break // progression.ts rejects affected recasts until haste is per slot
      case 8135: case 8009: case 9111: case 9101: case 8139: case 8105:
      case 8304: case 8275: case 8234: case 8446: case 8444:
      case 8453: case 8463: case 8410: case 8352: case 8306:
        break // movement, recovery, vision or cooldowns outside the rotation
      default: refuse('effect')
    }
  }
  return { force, overgrowth, conditioning }
}
