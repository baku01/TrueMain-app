import type { DamageHit } from '../types'
import type { Cast, Kit } from './rule'
import { after, before } from '../clock'
import { refuse } from '../errors'
import { critMultiplier } from '../stats'
import { frenzy, premise } from './impacts'
import { attack, count, hit } from './rule'

// 126. Values: 16.24 jayce.bin.json, by mScriptName and value name. Behaviour the file does not carry:
// the Jayce ability pages on wiki.leagueoflegends.com.

const running = (c: Cast, mark: string) => before(c.time, c.counters[mark] ?? 0)

/** To_the_Skies: only Lightning Field can be cast during the leap. */
function landed(c: Cast) {
  if (running(c, 'leapUntil')) refuse('timing')
}

/** Neither Q can be cast for 0.4 s after Thundering_Blow. */
function steady(c: Cast) {
  if (running(c, 'blowUntil')) refuse('timing')
}

/** The reduction outlives a change of stance, so both kits read it. The attack that applies it comes before. */
const onImpact: Kit['onImpact'] = ({ counters, time, step }) => {
  if (counters.gripStep === step + 1 || !before(time, counters.gripUntil ?? 0)) return
  const share = counters.grip!
  return { armorReductionPercent: share, magicReductionPercent: share }
}

export const jayceHammer: Kit = {
  AA: (c) => {
    landed(c)
    const { counters } = c
    // No page says whether the charged shots survive the change.
    if (counters.charged && running(c, 'chargedUntil')) refuse('form')
    const hits = attack(c)
    if (!counters.mercury) return hits
    counters.mercury = 0
    return [...hits, { ...hit('magic', c.spell('JayceStanceHtG', 'Damage', 1), 'R'), tag: 'proc' }]
  },
  Q: (c) => {
    landed(c)
    steady(c)
    const delay = 0.5
    // `castUntil` makes a step without a delay wait.
    c.counters.leapUntil = c.counters.castUntil = after(c.time, delay)
    return [{ ...hit('physical', c.spell('JayceToTheSkies', 'Damage')), delay }]
  },
  // Lightning_Field: one part each second.
  W: (c) => {
    const script = 'JayceStaticField'
    premise(c, 'The target stays inside W, which goes on in the other stance',
      'O alvo fica dentro do W, que continua na outra forma')
    const parts = count(c.value(script, 'Duration'), 1, 8)
    const each = c.spell(script, 'Damage') / parts
    return Array.from({ length: parts }, (_, i): DamageHit => ({ ...hit('magic', each), delay: i + 1, periodic: true }))
  },
  E: (c) => {
    landed(c)
    const script = 'JayceThunderingBlow'
    c.counters.blowUntil = c.counters.castUntil = after(c.time, 0.4)
    return [hit('magic', c.spell(script, 'FlatDamage') + c.value(script, 'PercHPDamage') * c.target.health)]
  },
  // To the cannon: the next attack shreds. What the last change left unused is lost.
  R: (c) => {
    landed(c)
    c.counters.mercury = 0
    c.counters.shred = 1
    return []
  },
  onImpact,
}

/** Hyper_Charge: attacks that deal a share of attack damage, critical strike included. */
function charged(c: Cast): DamageHit {
  const amount = c.spell('JayceHyperCharge', 'ActualDamage', c.ranks.W) * critMultiplier(c.stats, c.crit)
  return { ...hit('physical', amount, 'W'), attack: true, onHit: true }
}

export const jayceCannon: Kit = {
  AA: (c) => {
    const { counters } = c
    const left = running(c, 'chargedUntil') ? counters.charged ?? 0 : 0
    const hits = left ? [charged(c)] : attack(c)
    if (left) {
      counters.charged = left - 1
      if (left === 1) counters.kitSpeedUntil = 0
    }
    if (counters.shred) {
      counters.shred = 0
      counters.grip = c.spell('JayceStanceHtG', 'RangedFormShred', 1)
      counters.gripStep = c.step + 1
      counters.gripUntil = after(c.time, c.value('JayceStanceHtG', 'ShredDuration', 1))
      premise(c, 'The attack after R does not gain from the reduction it applies',
        'O ataque depois do R não aproveita a redução que ele aplica')
    }
    return hits
  },
  // Shock_Blast through the gate deals 40% more. A gate laid in this line counts while it stands.
  Q: (c) => {
    steady(c)
    const laid = running(c, 'gateUntil')
    const gate = c.stated?.gate ?? (laid || c.conditions.gate === true)
    if (gate === true) premise(c, 'Q goes through the gate of E', 'O Q passa pelo portal do E')
    else premise(c, 'Q does not go through the gate of E', 'O Q não passa pelo portal do E')
    return [hit('physical', c.spell('JayceShockBlast', gate === true ? 'EmpoweredDamage' : 'Damage'))]
  },
  // The file gives 3.6 s and the page 4 s.
  W: (c) => {
    const script = 'JayceHyperCharge'
    const shots = count(c.value(script, 'NumAttacks'), 1, 8)
    // In isolation the timeline follows W with one basic attack per charge.
    if (c.isolated) premise(c, `W: its ${shots} attacks`, `W: os ${shots} ataques dele`)
    const seconds = c.value(script, 'Duration')
    c.counters.charged = shots
    c.counters.chargedUntil = after(c.time, seconds)
    frenzy(c, c.value(script, 'PercentIncreasedAS'), seconds)
    return []
  },
  // Acceleration_Gate deals nothing.
  E: (c) => {
    c.counters.gateUntil = after(c.time, c.value('JayceAccelerationGate', 'Duration'))
    return []
  },
  // To the hammer: the next attack deals more.
  R: (c) => {
    c.counters.shred = 0
    c.counters.mercury = 1
    return []
  },
  onImpact,
}
