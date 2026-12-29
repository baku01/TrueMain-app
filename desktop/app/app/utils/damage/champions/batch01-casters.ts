import type { Cast, Kit, Rule } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { calculateSpell } from '../formula'
import { critScale, noCrit, physical, premise } from './impacts'
import { attack, count, hit, magic, utility } from './rule'

// CDragon 16.24, champion 45. Phenomenal Evil: an ability that hits a champion gives one stack of 1 AP,
// Event Horizon without any damage, Dark Matter when it lands. Values of the passive: its page on the wiki.
const percentAp = { deathcap: 3089, blackfire: 2503 }

/** Stacks held at this cast, with the Dark Matter that has landed by now. */
function evilStacks(c: Cast) {
  const { counters } = c
  if (counters.evilW != null && !before(c.time, counters.evilW)) {
    counters.evil = (counters.evil ?? 0) + 1
    delete counters.evilW
  }
  return counters.evil ?? 0
}

const owns = (c: Cast, id: number) => c.build.items.some(item => item.id === id)

/** The stacks reach Veigar's own abilities. Items and runes keep reading the ability power of the start. */
function evilNote(c: Cast, held: number) {
  if (!held) return
  premise(c, 'Phenomenal Evil gained in the combo adds AP to abilities', 'O Poder Maligno ganho no combo soma PdH às habilidades')
  if (c.equipped) premise(c, 'Items and runes ignore that gained AP', 'Itens e runas não contam esse PdH ganho')
}

function evilGain(c: Cast) {
  c.counters.evil = (c.counters.evil ?? 0) + 1
}

/** An ability of Veigar with the stacks held at this cast in its ability power. */
function evil(rule: Rule, gains: (c: Cast) => void = evilGain): Rule {
  return (c) => {
    if (c.conditions.evilStacks) refuse('stacks')
    const held = evilStacks(c)
    // Blackfire Torch raises AP by the enemies burning, which is not read here.
    if (held && owns(c, percentAp.blackfire)) refuse('effect')
    premise(c, 'No initial Phenomenal Evil; every ability hits a champion', 'Sem Poder Maligno inicial; toda habilidade acerta um campeão')
    evilNote(c, held)
    const gained = held * (owns(c, percentAp.deathcap) ? 1.3 : 1)
    const stats = { ...c.stats, abilityPower: c.stats.abilityPower + gained }
    const formula = { numbers: c.numbers, base: c.base, level: c.level, stats, bonusMana: c.bonusMana, maxMana: c.maxMana }
    // The cast is changed, not copied: copying it would read a health that may be unknown.
    c.spell = (script, name, rank = c.rank, stacks) => calculateSpell(formula, script, name, rank, stacks)
    const hits = rule(c)
    gains(c)
    return hits
  }
}

export const veigar: Kit = {
  AA: (c) => {
    evilNote(c, evilStacks(c))
    return attack(c)
  },
  Q: evil(magic('VeigarBalefulStrike')),
  W: evil(magic('VeigarDarkMatter'), (c) => {
    if (c.counters.evilW != null) refuse('timing')
    c.counters.evilW = after(c.time, c.value('VeigarDarkMatter', 'ImpactDelay'))
  }),
  E: evil(utility),
  // Primordial Burst: 1.5% more for each 1% of health missing, up to double.
  R: evil((c) => {
    const low = c.spell('VeigarR', 'MinDamage')
    const missing = Math.max(0, 1 - c.currentHealth / c.target.health)
    return [hit('magic', low + (c.spell('VeigarR', 'MaxDamage') - low) * Math.min(1, missing * 1.5))]
  }),
}

// CDragon 16.24, champion 518. NeekoW is the native kit, not NeekoW2.
export const neeko: Kit = {
  AA: (c) => {
    const hits = attack(c)
    if (!c.ranks.W) return hits
    const number = (c.counters.neeko ?? 0) + 1
    if (number === 3) hits.push(hit('magic', c.spell('NeekoW', 'PassiveBonusDamageCalc', c.ranks.W), 'W'))
    c.counters.neeko = number % 3
    premise(c, 'Neeko in native form, W starts at zero', 'Neeko na forma original, W começa em zero')
    return hits
  },
  Q: (c) => {
    const blooms = count(c.conditions.blooms ?? 3, 1, 3)
    const period = c.value('NeekoQ', 'RepeatDelay')
    premise(c, `Q blooms: ${blooms}`, `Explosões do Q: ${blooms}`)
    return Array.from({ length: blooms }, (_, i) => ({
      ...hit('magic', c.spell('NeekoQ', i ? 'SecondDamage' : 'ExplosionDamage')), delay: i * period,
    }))
  },
  W: utility,
  E: magic('NeekoE', 'BaseDamage'),
  R: magic('NeekoR'),
}

// CDragon 16.24, champion 101. Each R step is one artillery impact.
export const xerath: Kit = {
  AA: attack,
  Q: magic('XerathArcanopulseChargeUp', 'TooltipTotalDamage'),
  W: (c) => {
    const center = c.conditions.center === true
    if (center) premise(c, 'W center hit', 'W no centro')
    else premise(c, 'W outer hit', 'W na borda')
    return [hit('magic', c.spell('XerathArcaneBarrage2', center ? 'SweetSpotTotalDamage' : 'TotalDamage'))]
  },
  E: magic('XerathMageSpear', 'TooltipTotalDamage'),
  R: (c) => {
    const script = 'XerathLocusOfPower2'
    const previous = c.counters.shots ?? 0
    if (previous && c.counters.lastShot !== c.step - 1) refuse('timing')
    c.counters.lastShot = c.step
    c.counters.barrageEnd ??= after(c.time, c.value(script, 'Duration'))
    if (previous >= c.value(script, 'NumberOfShots') || !before(c.time, c.counters.barrageEnd)) refuse('timing')
    c.counters.shots = previous + 1
    premise(c, 'One R shot per step, all on the same champion', 'Um disparo do R por ação, todos no mesmo campeão')
    return [hit('magic', c.spell(script, 'TooltipTotalDamage') + previous * c.spell(script, 'RampDamageCalc'))]
  },
}

// CDragon 16.24, champion 61. Each command assumes the ball hits the selected target.
export const orianna: Kit = {
  AA: (c) => {
    const script = 'OriannaP'
    const stacks = before(c.time, c.counters.clockUntil ?? 0) ? c.counters.clock ?? 0 : 0
    c.counters.clockUntil = after(c.time, c.value(script, 'StackDuration'))
    c.counters.clock = Math.min(c.value(script, 'StackCount'), stacks + 1)
    const damage = c.spell(script, 'TotalDamage') + stacks * c.spell(script, 'StackDamage')
    return [...attack(c), hit('magic', damage, 'P')]
  },
  Q: (c) => {
    c.note('first')
    return [hit('magic', c.spell('OrianaIzunaCommand', 'TotalDamage'))]
  },
  W: magic('OrianaDissonanceCommand'),
  E: magic('OrianaRedactCommand', 'TotalDamageTooltip'),
  R: magic('OrianaDetonateCommand'),
}

// CDragon 16.24, champion 236. No Vigilance without an allied champion.
function lightslinger(rule: Rule): Rule {
  return (c) => {
    c.counters.lightUntil = after(c.time, c.value('LucianPassive', 'PassiveDuration', 1))
    return rule(c)
  }
}

export const lucian: Kit = {
  AA: (c) => {
    const hits = attack(c)
    if (before(c.time, c.counters.lightUntil ?? 0)) {
      noCrit(c)
      hits.push({ ...hit('physical', c.spell('LucianPassive', 'TotalDamage'), 'P'), onHit: true, attack: true })
      c.counters.lightUntil = 0
    }
    return hits
  },
  Q: lightslinger(physical('LucianQ')),
  W: lightslinger(magic('LucianW')),
  E: lightslinger(utility),
  R: (c) => {
    const script = 'LucianR'
    const shots = c.value(script, 'NumShots') * critScale(c, c.value(script, 'CritValueMod'))
    if (!Number.isInteger(shots)) refuse('fractionalShots')
    if (shots < 1 || shots > 128) refuse('formula')
    const duration = c.value(script, 'Duration')
    c.counters.channelUntil = after(c.time, duration)
    c.counters.lightUntil = after(c.time, duration + c.value('LucianPassive', 'PassiveDuration', 1))
    c.note('waves')
    return Array.from({ length: shots }, (_, i) => ({
      ...hit('physical', c.spell(script, 'DamagePerBullet')), delay: i * duration / shots,
    }))
  },
}
