import type { DamageHit } from '../types'
import type { Cast, Kit, Rule } from './rule'
import { championStat } from '../champion-stats'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { premise } from './impacts'
import { attack, count, hit, magic, utility } from './rule'

// CDragon 16.24, champion 16. Equinox hits again when the field ends.
export const soraka: Kit = {
  AA: attack,
  Q: magic('SorakaQ'),
  W: utility,
  E: (c) => {
    const first = hit('magic', c.spell('SorakaE', 'TotalDamage'))
    if (c.conditions.stays === false) return [first]
    c.note('zone')
    return [first, { ...first, delay: c.value('SorakaE', 'RootDelay') }]
  },
  R: utility,
}

// CDragon 16.24, champion 37. Hymn's on-hit is separate from Power Chord.
function melody(rule: Rule): Rule {
  return (c) => {
    const cap = c.value('SonaPassive', 'PowerChordPassiveCountMax', 1)
    c.counters.chord = Math.min(cap, (c.counters.chord ?? 0) + 1)
    c.counters.staccato = c.key === 'Q' ? 1 : 0
    if (c.key === 'Q') c.counters.hymn = after(c.time, c.value('SonaQ', 'OnHitDuration'))
    return rule(c)
  }
}

export const sona: Kit = {
  AA: (c) => {
    premise(c, 'Sona starts without charges or an aura', 'Sona começa sem cargas ou aura')
    const hits = attack(c)
    if (before(c.time, c.counters.hymn ?? 0)) {
      hits.push(hit('magic', c.spell('SonaQ', 'TotalOnHitDamage', c.ranks.Q), 'Q'))
      c.counters.hymn = 0
    }
    if (c.counters.chord === c.value('SonaPassive', 'PowerChordPassiveCountMax')) {
      const damage = c.counters.staccato
        ? c.spell('SonaQ', 'TotalStaccatoDamage', c.ranks.Q)
        : c.spell('SonaPassive', 'PowerChordDamage')
      hits.push(hit('magic', damage, 'P'))
      c.counters.chord = 0
    }
    return hits
  },
  Q: melody(magic('SonaQ')),
  W: melody(utility),
  E: melody(utility),
  R: magic('SonaR'),
}

// Tags here and in champion 40: `spelleffects` of https://wiki.leagueoflegends.com/en-us/Template:Data_{champion}/{ability}
// CDragon 16.24, champion 267. Assume the selected enemy is W's first target.
function ebb(rule: Rule): Rule {
  return (c) => {
    const hits = rule(c)
    if ((c.counters.tide ?? 0) > 0 && before(c.time, c.counters.tideUntil ?? 0)) {
      // https://wiki.leagueoflegends.com/en-us/Template:Data_Nami/Tidecaller's_Blessing: `AoeMod` of the file only
      // lowers the bonus of area abilities on targets that are not champions.
      hits.push({ ...hit('magic', c.spell('NamiE', 'TotalDamage', c.ranks.E), 'E'), tag: 'proc' })
      c.counters.tide = c.counters.tide! - 1
    }
    return hits
  }
}

export const nami: Kit = {
  AA: ebb(attack),
  Q: ebb(magic('NamiQ', 'TotalDamageTT')),
  W: ebb((c) => {
    c.note('first')
    return [hit('magic', c.spell('NamiW', 'TotalDamage'))]
  }),
  E: (c) => {
    if (c.isolated) {
      premise(c, 'E bonus for one basic attack', 'Bônus de E para um ataque básico')
      return [{ ...hit('magic', c.spell('NamiE', 'TotalDamage')), tag: 'proc' }]
    }
    c.counters.tide = count(c.value('NamiE', 'HitCount'), 1, 3)
    c.counters.tideUntil = after(c.time, c.value('NamiE', 'BuffDuration'))
    return []
  },
  R: ebb(magic('NamiR')),
}

// CDragon 16.24, champion 40. A supplied speed is the final bonus after soft caps.
function tailwind(c: Cast): DamageHit {
  const { moveSpeedFlat: flat, moveSpeedPercent: percent } = c.speed
  let speed: unknown
  if (flat != null && percent != null) {
    const base = championStat(c.numbers, 'movespeed')
    if (base <= 0 || flat < 0 || percent < 0) refuse('stats')
    const passive = c.ranks.W ? c.spell('SowTheWind', 'TotalMS', c.ranks.W) : 0
    const raw = (base + flat) * (1 + percent + passive)
    // https://wiki.leagueoflegends.com/en-us/Movement_speed
    const effective = raw > 490 ? 475 + (raw - 490) * 0.5 : raw > 415 ? 415 + (raw - 415) * 0.8 : raw
    speed = effective - base
  }
  else if (!c.equipped && flat == null && percent == null) speed = c.conditions.bonusMoveSpeed
  if (typeof speed !== 'number' || !Number.isFinite(speed) || speed < 0) refuse('stats')
  return { ...hit('magic', speed * c.value('TailwindSelf', 'MSBonusMagicDamage', 1), 'P'), tag: 'proc' }
}

export const janna: Kit = {
  AA: c => [...attack(c), tailwind(c)],
  Q: (c) => {
    const full = c.conditions.charged === true
    if (full) premise(c, 'Fully charged Q', 'Q totalmente carregado')
    else premise(c, 'Q released immediately', 'Q liberado imediatamente')
    return [hit('magic', c.spell('HowlingGale', full ? 'MaxDamage' : 'MinimumDamage'))]
  },
  W: (c) => {
    const bonus = tailwind(c)
    return [hit('magic', c.spell('SowTheWind', 'TotalDamage')), bonus]
  },
  E: (c) => {
    if (c.conditions.selfShield) {
      c.counters.eyeUntil = after(c.time, c.value('EyeOfTheStorm', 'ShieldDuration'))
      c.counters.eyeAD = c.spell('EyeOfTheStorm', 'TotalAD')
    }
    else premise(c, 'E not cast on Janna', 'E não usado na própria Janna')
    return []
  },
  R: utility,
}

// CDragon 16.24, champion 147. Stop before an Echo requiring two dependent hits.
function echo(rule: Rule): Rule {
  return (c) => {
    const casts = (c.counters.echo ?? 0) + 1
    if (casts >= 3) refuse('passive')
    c.counters.echo = casts
    premise(c, 'No initial Echo charges', 'Sem cargas iniciais de Eco')
    return rule(c)
  }
}

function highNote(c: Cast) {
  const health = c.currentHealth / c.target.health
  if (health === 1) return [hit('magic', c.spell('SeraphineQ', 'ExplosionDamage'))]
  if (health <= c.value('SeraphineQ', 'ExecuteThreshold'))
    return [hit('magic', c.spell('SeraphineQ', 'TotalEmpoweredDamage'))]
  return refuse('variant')
}

export const seraphine: Kit = {
  AA: (c) => {
    if (c.counters.echo || c.counters.encore) refuse('passive')
    c.note('noProc')
    return attack(c)
  },
  Q: echo(highNote),
  W: echo(utility),
  E: echo(magic('SeraphineE', 'FinalDamage')),
  R: (c) => {
    c.counters.encore = 1
    return [hit('magic', c.spell('SeraphineR', 'R1TotalDamage'))]
  },
}
