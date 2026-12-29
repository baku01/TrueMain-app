import type { Cast, Kit } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { critMultiplier } from '../stats'
import { premise } from './impacts'
import { attack, hit, utility } from './rule'

/**
 * Sources for every button, keyed by the ID and lower-case name below:
 * https://raw.communitydragon.org/16.24/plugins/rcp-be-lol-game-data/global/default/v1/champions/{id}.json
 * https://raw.communitydragon.org/16.24/game/data/characters/{name}/{name}.bin.json
 * https://wiki.leagueoflegends.com/en-us/Template:Data_{champion}/{ability}
 * Each rule names the second's mScriptName and calculation or data values.
 */

const running = (c: Cast, mark: string) => before(c.time, c.counters[mark] ?? 0)

// 266. Deathbringer Stance recharges, and hits shorten the wait. Two ends are
// kept, for the reductions the sources do not settle.
function stance(c: Cast) {
  if (c.counters.stanceLate != null) return
  let wait = 0
  if (c.conditions.passiveReady === true) premise(c, 'Deathbringer Stance is ready', 'Postura do Arauto da Morte pronta')
  else {
    wait = c.spell('AatroxPassive', 'PCooldown', 1)
    premise(c, 'Deathbringer Stance was just spent', 'Postura do Arauto da Morte acabou de ser usada')
  }
  c.counters.stanceSoon = c.counters.stanceLate = after(c.time, wait)
}

// Each hit takes PChargeRate seconds off the wait and a Sweetspot Q twice as much. The
// doubling: https://wiki.leagueoflegends.com/en-us/Template:Data_Aatrox/Deathbringer_Stance
function recharge(c: Cast, certain: number, possible = certain) {
  const step = c.value('AatroxPassive', 'PChargeRate', 1)
  c.counters.stanceLate = after(c.counters.stanceLate!, -certain * step)
  c.counters.stanceSoon = after(c.counters.stanceSoon!, -possible * step)
}

export const aatrox: Kit = {
  AA: (c) => {
    stance(c)
    const hits = attack(c)
    if (!before(c.time, c.counters.stanceLate!)) {
      const wait = c.spell('AatroxPassive', 'PCooldown', 1)
      c.counters.stanceSoon = c.counters.stanceLate = after(c.time, wait)
      // Nothing says whether this hit already shortens the wait it starts.
      recharge(c, 0, 1)
      hits.push({ ...hit('magic', c.spell('AatroxPassive', 'PDamage', 1) * c.target.health, 'P'), tag: 'proc' })
    }
    else if (!before(c.time, c.counters.stanceSoon!)) refuse('timing')
    else recharge(c, 1)
    return hits
  },
  Q: (c) => {
    stance(c)
    const value = (name: string) => c.value('AatroxQ', name)
    const cast = running(c, 'darkinUntil') ? c.counters.darkin ?? 0 : 0
    c.counters.darkin = cast < 2 ? cast + 1 : 0
    c.counters.darkinUntil = cast < 2 ? after(c.time, value('QExtensionTime')) : 0
    const edge = c.conditions.edge === true
    if (edge) premise(c, 'Q hits with the Sweetspot', 'O Q acerta com o ponto ideal')
    else premise(c, 'Q hits outside the Sweetspot', 'O Q acerta fora do ponto ideal')
    if (c.isolated) premise(c, 'Q: first cast of the three', 'Q: primeiro dos três usos')
    recharge(c, edge ? 2 : 1)
    const amount = c.spell('AatroxQ', edge ? 'QEdgeDamage' : 'QDamage')
    return [hit('physical', amount * (1 + value('QRampBonus') * cast))]
  },
  W: (c) => {
    stance(c)
    // The chain's second hit is the same damage again, only if the tether holds.
    const tether = c.conditions.tether
    if (typeof tether !== 'boolean') refuse('variant')
    const first = hit('physical', c.spell('AatroxW', 'WDamage'))
    recharge(c, 1)
    if (!tether) {
      premise(c, 'W: the target breaks the chain', 'W: o alvo quebra a corrente')
      return [first]
    }
    premise(c, 'W pulls the target back', 'O W puxa o alvo de volta')
    recharge(c, 0, 1)
    return [first, { ...first, delay: c.value('AatroxW', 'WSlowDuration') }]
  },
  E: utility,
  R: (c) => {
    stance(c)
    // A share of total attack damage, which the engine applies last.
    c.counters.kitAttackRatio = c.value('AatroxR', 'RTotalADAmp')
    c.counters.kitAttackUntil = after(c.time, c.value('AatroxR', 'RDuration'))
    return []
  },
}

/**
 * 92. Charges of Runic Blade left. A cast keeps them for 6 s and so does spending one (ability
 * page and its notes; the file holds no duration). Charges held before the line are an initial
 * mark with its time left.
 */
function runic(c: Cast) {
  if (c.counters.runicUntil == null) {
    premise(c, 'No Runic Blade charge at the start', 'Sem carga da Lâmina Rúnica no início')
    c.counters.runic = 0
    c.counters.runicUntil = 0
  }
  return running(c, 'runicUntil') ? c.counters.runic ?? 0 : 0
}

/** Every ability cast charges the blade once. */
function charge(c: Cast) {
  c.counters.runic = Math.min(c.value('RivenPassive', 'Charges', 1), runic(c) + 1)
  c.counters.runicUntil = after(c.time, 6)
}

export const riven: Kit = {
  AA: (c) => {
    const left = runic(c)
    const hits = attack(c)
    if (!left) return hits
    c.counters.runic = left - 1
    c.counters.runicUntil = after(c.time, 6)
    const bonus = c.spell('RivenPassive', 'TotalDamage', 1) * critMultiplier(c.stats, c.crit)
    return [...hits, { ...hit('physical', bonus, 'P'), canCrit: true, tag: 'proc' }]
  },
  Q: (c) => {
    charge(c)
    return [hit('physical', c.spell('RivenTriCleave', 'FirstSlashDamage'))]
  },
  W: (c) => {
    charge(c)
    return [hit('physical', c.spell('RivenMartyr', 'TotalDamage'))]
  },
  E: (c) => {
    charge(c)
    return []
  },
  R: (c) => {
    charge(c)
    const script = 'RivenFengShuiEngine'
    if (!running(c, 'exileUntil')) {
      c.counters.exileUntil = after(c.time, c.value(script, 'Duration'))
      c.counters.windSlash = 0
      // Fixed at the cast, never recalculated (Riven/Blade of the Exile).
      c.counters.kitAD = c.value(script, 'PercentBonusAD') * c.stats.attackDamage
      c.counters.kitADUntil = c.counters.exileUntil
      if (c.isolated) premise(c, 'Wind Slash is the second press of R', 'A Lâmina de Vento é o segundo toque do R')
      else {
        premise(c, 'R: the next actions already have its bonus, which arrives 0.5 s after the cast',
          'R: as próximas ações já têm o bônus, que chega 0,5 s depois do uso')
      }
      return []
    }
    if (c.counters.windSlash) refuse('timing')
    c.counters.windSlash = 1
    // Wind Slash: 2.667% more per 1% of missing health, three times as much at 75% (Riven/Wind Slash).
    const missing = Math.min(1, Math.max(0, 1 - c.currentHealth / c.target.health) / 0.75)
    return [hit('physical', c.spell(script, 'MinDamage') * (1 + 2 * missing))]
  },
}
