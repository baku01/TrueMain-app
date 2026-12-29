import type { Cast, Kit, Rule } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { isolated, noCrit, premise } from './impacts'
import { attack, count, hit, magic, utility } from './rule'

// Tags: `spelleffects` and the notes of https://wiki.leagueoflegends.com/en-us/Template:Data_{champion}/{ability}

// 85. A stun consumes all three marks. R's marking cadence differs from its damage ticks.
function mark(c: Cast) {
  const n = before(c.time, c.counters.markUntil ?? 0) ? c.counters.marks ?? 0 : 0
  c.counters.marks = (n + 1) % 3
  c.counters.markUntil = after(c.time, c.value('KennenPassive', 'MarkDuration', 1))
}

function marks(rule: Rule): Rule {
  return (c) => {
    const hits = rule(c)
    mark(c)
    return hits
  }
}

export const kennen: Kit = {
  AA: (c) => {
    const hits = attack(c)
    if (!c.ranks.W) return hits
    c.counters.surge = ((c.counters.surge ?? 0) + 1) % 5
    if (!c.counters.surge) {
      const normal = c.spell('KennenBringTheLight', 'TotalDamagePassive', c.ranks.W)
      const chance = c.crit === 'always' ? 1 : c.crit === 'never' ? 0 : c.stats.critChance
      const crit = chance ? c.spell('KennenBringTheLight', 'TotalDamagePassiveCrit', c.ranks.W) : normal
      hits.push({ ...hit('magic', normal + chance * (crit - normal), 'W'), canCrit: true, tag: 'ability' })
      mark(c)
    }
    return hits
  },
  Q: marks(magic('KennenShurikenHurlMissile1')),
  W: marks((c) => {
    if (!c.isolated && (before(c.time, c.counters.uncertainUntil ?? 0) || !c.counters.marks
      || !before(c.time, c.counters.markUntil ?? 0))) refuse('passive')
    premise(c, 'W active on a marked enemy', 'W ativo contra alvo marcado')
    return [hit('magic', c.spell('KennenBringTheLight', 'TotalDamageActive'))]
  }),
  E: marks(magic('KennenLightningRush')),
  R: (c) => {
    const script = 'KennenShurikenStorm'
    const period = c.value(script, 'KennenRTickRate')
    const ticks = count(c.value(script, 'KennenRDuration') / period, 1, 20)
    const first = c.spell(script, 'PerTickDamageCalculated')
    c.counters.uncertainUntil = after(c.time, ticks * period + c.value('KennenPassive', 'MarkDuration', 1))
    const amp = c.value(script, 'DamageAmp')
    c.note('zone')
    return Array.from({ length: ticks }, (_, i) => ({ ...hit('magic', first * (1 + i * amp)), delay: i * period }))
  },
}

// 112. The empowered attack replaces normal attack damage with magic.
export const viktor: Kit = {
  AA: (c) => {
    if (!before(c.time, c.counters.siphon ?? 0)) return attack(c)
    noCrit(c)
    c.counters.siphon = 0
    return [{ ...hit('magic', c.spell('ViktorQ', 'AttackTotalDMG', c.ranks.Q)), attack: true, onHit: true, tag: 'both' }]
  },
  Q: (c) => {
    c.counters.siphon = after(c.time, 4) // champion-112 Q, independent of shield duration
    return [hit('magic', c.spell('ViktorQ', 'TotalMissileDamage'))]
  },
  W: utility,
  E: (c) => {
    const hits = [hit('magic', c.spell('ViktorE', 'LaserDamage'))]
    if (c.conditions.upgraded && c.conditions.stays !== false) {
      c.note('zone')
      hits.push({ ...hit('magic', c.spell('ViktorE', 'AftershockDamage')), delay: c.value('ViktorE', 'Delay') })
    }
    else premise(c, 'No E aftershock', 'Sem réplica do E')
    return hits
  },
  R: (c) => {
    // ViktorRGuide moves this storm. Its new coverage is unknown.
    if (before(c.time, c.counters.stormUntil ?? 0)) refuse('timing')
    c.counters.stormUntil = after(c.time, c.value('ViktorR', 'StormDuration'))
    const ticks = count(c.value('ViktorR', 'MaxTicks'), 1, 16)
    const period = c.value('ViktorR', 'TickCadence')
    c.note('zone')
    return [hit('magic', c.spell('ViktorR', 'InitialBurstDamage')),
      ...Array.from({ length: ticks }, (_, i) => ({
        ...hit('magic', c.spell('ViktorR', 'SubsequentBurstDamage')), delay: (i + 1) * period,
      }))]
  },
}

// 4. The selected card replaces one AA and advances Stacked Deck once.
function deck(rule: Rule): Rule {
  return (c) => {
    const hits = rule(c)
    if (!c.ranks.E) return hits
    const stacks = c.counters.deck ?? count(c.conditions.deckStacks ?? 0, 0, 3)
    c.counters.deck = (stacks + 1) % 4
    if (stacks === 3) hits.push({ ...hit('magic', c.spell('CardmasterStack', 'BonusDamage', c.ranks.E), 'E'), tag: 'proc' })
    return hits
  }
}

const cards = {
  Gold: ['GoldDamage', 'dourada'], Red: ['RedDamage', 'vermelha'], Blue: ['BlueDamage', 'azul'],
} as const

export const twistedfate: Kit = {
  AA: deck(attack),
  Q: magic('WildCards'),
  W: deck((c) => {
    const card = c.conditions.card ?? 'Gold'
    if (card !== 'Gold' && card !== 'Red' && card !== 'Blue') refuse('variant')
    // The ratios are written in the calculation. The ttRedAP rows only repeat them for the tooltip.
    const [damage, name] = cards[card]
    premise(c, `W card: ${card}`, `Carta do W: ${name}`)
    // https://wiki.leagueoflegends.com/en-us/Damage: an attack that is not basic damage.
    return [{ ...hit('magic', c.spell('PickACard', damage)), attack: true, onHit: true, tag: 'ability' }]
  }),
  E: isolated((c) => {
    premise(c, 'Bonus on the fourth attack', 'Bônus do quarto ataque')
    return [{ ...hit('magic', c.spell('CardmasterStack', 'BonusDamage')), tag: 'proc' }]
  }, 'passive'),
  R: utility,
}

// 42. Rapid Reload adds true damage rather than replacing the physical attack.
export const corki: Kit = {
  AA: (c) => {
    const hits = attack(c)
    const ratio = hits[0]!.amount / c.stats.attackDamage
    return [...hits, hit('true', ratio * c.spell('RapidReload', 'BasicAttackTOOLTIP'), 'P')]
  },
  Q: magic('PhosphorusBomb'),
  W: (c) => {
    c.note('zone')
    const n = count(c.value('CarpetBomb', 'MaximumTicks'), 1, 10)
    const rate = c.value('CarpetBomb', 'TicksPerSecond')
    const pulse = c.spell('CarpetBomb', 'MaximumDamage') / n
    return Array.from({ length: n }, (_, i) => ({ ...hit('magic', pulse), delay: i / rate }))
  },
  // GGun. A tick every 0.25 s, the first after that wait: the page has the full reduction at 1 s, on the fourth.
  E: (c) => {
    const read = (name: string) => c.value('GGun', name)
    const rate = read('TicksPerSecond')
    const ticks = count(read('SprayDuration') * rate, 1, 64)
    c.counters.sprayCut = -read('ShredMax') / read('ShredCap')
    c.counters.sprayCap = read('ShredCap')
    c.counters.sprayLasts = read('ShredDuration')
    premise(c, 'The target stays in the whole E, and each tick lands before the resistance reduction it adds',
      'O alvo fica no E inteiro, e cada acerto entra antes da redução de resistências que ele soma')
    if (Math.min(c.target.armor, c.target.magicResist) < -read('ShredMax')) {
      premise(c, 'E takes no resistance below 0', 'O E não leva nenhuma resistência abaixo de 0')
    }
    const amount = c.spell('GGun', 'TotalDamage') / ticks
    return Array.from({ length: ticks }, (_, i) => ({ ...hit('physical', amount), delay: (i + 1) / rate, periodic: true }))
  },
  R: (c) => {
    const shot = (c.counters.missiles ?? 0) + 1
    c.counters.missiles = shot
    premise(c, 'First two missiles normal, third empowered', 'Dois mísseis normais, terceiro fortalecido')
    return [hit('physical', c.spell('MissileBarrage', shot % 3 ? 'RSmallMissileDamage' : 'RBigMissileDamage'))]
  },
  // No source we hold gives the damage against a negative resistance, so the lower number stands.
  onImpact: ({ type, time, counters, target }) => {
    if (type === 'true' || !before(time, counters.sprayUntil ?? 0)) return undefined
    const cut = counters.sprayed! * counters.sprayCut!
    return type === 'physical'
      ? { armor: -Math.min(cut, Math.max(0, target.armor)) }
      : { magicResist: -Math.min(cut, Math.max(0, target.magicResist)) }
  },
  afterImpact: ({ source, time, counters }) => {
    if (source !== 'E') return undefined
    const held = before(time, counters.sprayUntil ?? 0) ? counters.sprayed! : 0
    counters.sprayed = Math.min(counters.sprayCap!, held + 1)
    counters.sprayUntil = after(time, counters.sprayLasts!)
    return undefined
  },
}
