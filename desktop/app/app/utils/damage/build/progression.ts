import type { BuildContext, DamageHit, EffectContext } from '../types'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { ability } from './item-effects'

// The engine snapshots stats once per line. Guard the point where that
// snapshot can no longer describe the cast, including late impacts.
// Sources: named item and rune pages at https://wiki.leagueoflegends.com/en-us/
export function snapshotGuard(owner: BuildContext, pt: boolean) {
  const { items, runes } = owner.build
  const attacker = owner.side === 'attacker'
  const mana = attacker && items.find(item => [3003, 3004, 3119].includes(item.id))
  const ryzeGain = attacker && owner.championId === 13 && (
    items.some(i => i.id === 3070 && i.stacks !== 360)
    || runes.some(r => r.id === 8226 && r.stacks !== 10)
  )
  const basic = attacker && runes.some(r => r.id === 9105 && r.stacks !== 0)
  const ultimate = attacker && runes.some(r => r.id === 8106)
  const expires = Math.min(
    items.some(i => i.id === 6657 && i.stacks !== 10) ? 60 : Infinity, // Rod of Ages
    attacker && items.some(i => i.id === 6697 && i.active) ? 90 : Infinity, // Hubris
    attacker && runes.some(r => r.id === 8236) ? 600 : Infinity, // Gathering Storm
  )
  if (!mana && !ryzeGain && !basic && !ultimate && !Number.isFinite(expires)) return
  return (cast: EffectContext, hits: readonly DamageHit[]) => {
    const { counters, time, key } = cast
    if (!before(time, expires) || hits.some(hit => !before(after(time, hit.delay ?? 0), expires))) refuse('timing')
    if (ability(cast) && (key === 'R' ? ultimate : basic)) {
      const slot = 'haste' + key
      if (counters[slot]) refuse(pt
        ? 'A recarga desta habilidade depende de aceleração específica.'
        : 'This recast depends on slot-specific ability haste.')
      counters[slot] = 1
    }
    if (!mana && !ryzeGain) return
    // Manamune and Winter's Approach charge on contact too. Archangel's
    // Staff and Manaflow Band can change the next spell's scaling.
    const contact = mana && mana.id !== 3003 && (key === 'AA' || hits.some(h => h.attack || h.onHit))
    const charges = ability(cast) || contact || key === 'P'
    if (counters.manaChanged || (charges && hits.length > 1)) refuse(pt
      ? 'Acumular mana ou transformar o item pode alterar os próximos acertos.'
      : 'Mana gains or an item transformation can change later hits.')
    if (charges) counters.manaChanged = 1
  }
}
