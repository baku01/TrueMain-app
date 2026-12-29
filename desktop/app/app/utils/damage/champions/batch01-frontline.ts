import type { DamageHit } from '../types'
import type { Cast, Kit, Rule } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { isolated, noCrit, premise } from './impacts'
import { attack, count, hit, magic, utility } from './rule'

// CDragon 16.24, champion 89. Sunlight requires a different champion.
export const leona: Kit = {
  P: isolated(utility, 'passive'),
  AA: attack,
  Q: (c) => {
    c.note('empowered')
    return [...attack(c), hit('magic', c.spell('LeonaShieldOfDaybreak', 'TotalDamageTooltip'))]
  },
  W: c => [{
    ...hit('magic', c.spell('LeonaSolarBarrier', 'TotalDamageTooltip')),
    delay: c.value('LeonaSolarBarrier', 'ArmorMRDuration'),
  }],
  E: magic('LeonaZenithBlade', 'TotalDamageTooltip'),
  R: magic('LeonaSolarFlare', 'ExplosionCalculatedDamage'),
}

/** https://wiki.leagueoflegends.com/en-us/Template:Data_Malphite/Thunderclap: the main hit is basic
 * damage, and the cone sets off neither spell effects nor what reads basic damage. */
function cone(c: Cast): DamageHit {
  return { ...hit('physical', c.spell('Obduracy', 'ThunderclapSplash', c.ranks.W), 'W'), tag: 'proc' }
}

// CDragon 16.24, champion 54. Armor scaling needs both the shield and W rank.
export const malphite: Kit = {
  AA: (c) => {
    const hits = attack(c)
    if (before(c.time, c.counters.clapUntil ?? 0)) hits.push(cone(c))
    return hits
  },
  Q: magic('SeismicShard', 'QDamageCalc'),
  W: (c) => {
    c.counters.clapUntil = after(c.time, c.value('Obduracy', 'ThunderclapBuffDuration'))
    c.note('empowered')
    premise(c, 'Target inside the cone', 'Alvo dentro do cone')
    return [...attack(c), { ...hit('physical', c.spell('Obduracy', 'TotalBonusDamage')), tag: 'basic' }, cone(c)]
  },
  E: magic('Landslide', 'EDamageCalc'),
  R: magic('UFSlash'),
}

// Tags: notes of Template:Data_Blitzcrank/Power_Fist and Static_Field, on the same wiki.
// CDragon 16.24, champion 53. StaticField.PassiveDamage also uses mana.
function fist(c: Cast) {
  // Once R is cast the passive is on cooldown, and attacks no longer leave a mark.
  const spent = !!c.counters.fieldSpent
  if (c.ranks.R && !spent && typeof c.conditions.staticReady !== 'boolean') refuse('passive')
  const hits = attack(c)
  if (c.key === 'E') {
    noCrit(c)
    c.note('empowered')
    hits[0] = { ...hit('physical', c.spell('PowerFist', 'TotalDamage')), attack: true, onHit: true, tag: 'both' }
  }
  if (c.ranks.R && !spent && c.conditions.staticReady) {
    if (before(c.time, c.counters.shock ?? 0)) refuse('timing')
    const delay = c.value('StaticField', 'ZapCountdown', c.ranks.R)
    c.counters.shock = after(c.time, delay)
    hits.push({ ...hit('magic', c.spell('StaticField', 'PassiveDamage', c.ranks.R), 'R'), delay, tag: 'ability' })
  }
  return hits
}

export const blitzcrank: Kit = {
  AA: fist,
  Q: magic('RocketGrab'),
  W: utility,
  E: fist,
  // The active destroys shields before its damage. With no shield on the target that changes nothing.
  R: (c) => {
    if (c.shield) refuse('effect')
    c.counters.fieldSpent = 1
    premise(c, 'R on a target with no shield', 'R em alvo sem escudo')
    return [hit('magic', c.spell('StaticField', 'ActiveDamage'))]
  },
}

// CDragon 16.24, champion 111. One target. No second Staggering Blow until its timer ends.
export const nautilus: Kit = {
  AA: (c) => {
    const hits = attack(c)
    if (!before(c.time, c.counters.rootReady ?? 0)) {
      hits.push(hit('physical', c.spell('NautilusPassive', 'BonusDamage'), 'P'))
      c.counters.rootReady = after(c.time, c.value('NautilusPassive', 'PerTargetCD'))
      premise(c, 'Staggering Blow starts ready', 'Âncora Impactante disponível no início')
    }
    return hits
  },
  Q: magic('NautilusAnchorDrag', 'QDamageCalc'),
  W: isolated((c) => {
    premise(c, 'W bonus over two seconds from one attack', 'Bônus do W de um ataque ao longo de dois segundos')
    const amount = c.spell('NautilusPiercingGaze', 'DotDamageCalc') / 2
    return [hit('magic', amount), { ...hit('magic', amount), delay: 1 }]
  }),
  E: (c) => {
    const waves = count(c.conditions.waves ?? 1, 1, 3)
    const amount = c.spell('NautilusSplashZone', 'DamageCalc')
    const extra = c.value('NautilusSplashZone', 'ExtraWavePenalty')
    premise(c, `E waves hitting: ${waves}`, `Ondas do E que acertam: ${waves}`)
    return Array.from({ length: waves }, (_, i) => hit('magic', i ? amount * (1 - extra) : amount))
  },
  R: magic('NautilusGrandLine', 'PrimaryTargetDamage'),
}

// CDragon 16.24, champion 32. Curse can convert magic from other sources, including items.
function uncursed(rule: Rule): Rule {
  return (c) => {
    if (c.conditions.cursed) refuse('passive')
    return rule(c)
  }
}

export const amumu: Kit = {
  checkImpact(event, counters, cursed) {
    // Curse also affects items and spells launched before the attack but landing during the debuff.
    if (event.type === 'magic' && event.damage > 0 && (cursed || counters.initialCurse || before(event.time, counters.curseUntil ?? 0)))
      refuse('passive')
  },
  AA: (c) => {
    c.counters.curseUntil = after(c.time, c.value('AmumuP', 'DebuffDuration'))
    return attack(c)
  },
  Q: uncursed(magic('BandageToss')),
  W: isolated(uncursed((c) => {
    // Both unnamed calculations give one pulse: half of the listed base and health damage per second.
    const pulse = hit('magic', c.spell('AuraofDespair', '{c8e45bc3}')
      + c.target.health * c.spell('AuraofDespair', '{8a96509c}'))
    premise(c, 'One second of W on an uncursed target', 'Um segundo de W em alvo sem maldição')
    return [pulse, { ...pulse, delay: 0.5 }]
  })),
  E: uncursed(magic('Tantrum', 'TantrumDamage')),
  R: uncursed(magic('CurseoftheSadMummy', 'RCalculatedDamage')),
}
