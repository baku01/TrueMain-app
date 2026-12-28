import type { DamageHit } from '../types'

// https://wiki.leagueoflegends.com/en-us/True_damage (V25.S1.3).
// D/F are the sources emitted by castSpell for Ignite and upgraded Smite.
// A proc on the same action has its own source and may still be eligible.
export function amplifiable(hit: Pick<DamageHit, 'type' | 'source'> & { amount?: number }) {
  if (hit.type !== 'true') return true
  return hit.source !== 'D' && hit.source !== 'F'
    && hit.source !== '1101' && hit.source !== '1102' && hit.source !== '1103'
}

// Item damage the wiki calls spell or area damage, so it triggers ability
// effects. Alternator-like damage is a proc and stays out.
export const spellItems = ['3074', '3077', '3107', '3144', '3146', '3152', '4646', '6631', '6698']
