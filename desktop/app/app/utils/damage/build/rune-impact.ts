import type {
  BuildContext, BuildEffects, ChampionNumbers, DamageHit, DamageRune, EffectContext,
  Impact, ImpactChange, ImpactEffect, ImpactOutcome, Moment, StatChange,
} from '../types'
import { championStat } from '../champion-stats'
import { after, before, elapsed } from '../clock'
import { failure, numeric, refuse } from '../errors'
import { swords } from '../stats'
import { amplifiable } from './amplification'
import { adaptive } from './attributes'
import { swings, uncountedSwing } from './item-stats'
import { aftershock, conqueror, firstStrike, hailOfBlades, lethalTempo } from './rune-keystones'
import { bonePlating, cheapShot, legendHaste, plating, ultimateHunter, unflinched, unflinching } from './rune-reactive'
import { axiom } from './rune-sorcery'
import { findRune as find, missingRune, procSource as proc, stacks } from './rune-state'

// The runes' side of the impact contract (version 3): what build composes with
// the items'. Stacks are read in `runeStatsAt` and `runeOnImpact`, written in
// `runeAfterImpact` and `runeOnCast`, so a hit never gains from itself.

function ranged(conditions: Impact['conditions']) {
  if (typeof conditions.melee !== 'boolean') refuse('form')
  return !conditions.melee
}

/** Lethal Tempo's stacks: at the end one goes, then one every 0.3 s. */
function tempoStacks(counters: Record<string, number>, rune: DamageRune, time: number) {
  const held = counters.tempo ?? stacks(rune.stacks ?? 0, lethalTempo.maxStacks)
  const until = counters.tempoUntil ?? lethalTempo.duration
  return before(time, until) ? held : Math.max(0, held - 1 - Math.floor(elapsed(time, until) / 0.3))
}

function conquerorStacks(counters: Record<string, number>, rune: DamageRune, time: number) {
  if (!before(time, counters.conqUntil ?? conqueror.duration)) return 0
  return counters.conq ?? stacks(rune.stacks ?? 0, conqueror.maxStacks)
}

// wiki.leagueoflegends.com/en-us/Hail_of_Blades: on-attack is not enough to set it off, and the pages disagree on
// the Q of Ezreal and Miss Fortune. None names Volibear's W, on-attack as well.
const unsureHail = ['81Q', '21Q', '106W']

/** Hail of Blades starts with the attack's windup, and that attack already has it. */
function hail(owner: BuildContext, moment: Moment): StatChange | undefined {
  const { counters, time, step, key, phase } = moment
  const boost = () => ({ attackSpeedRatio: hailOfBlades.attackSpeed(ranged(moment.conditions)), uncapped: true })
  if (phase === 'interval') return counters.hailStep === step + 1 ? boost() : undefined
  if ((counters.hailLeft ?? 0) > 0 && before(after(counters.hailLast!, hailOfBlades.duration), time)) {
    counters.hailLeft = 0
    counters.hailEnd = after(counters.hailLast!, hailOfBlades.duration)
  }
  const active = (counters.hailLeft ?? 0) > 0
  // wiki.leagueoflegends.com/en-us/Hail_of_Blades: the cooldown starts when the effect ends.
  const cooling = !active && counters.hailEnd != null && before(time, after(counters.hailEnd, hailOfBlades.cooldown))
  if (!cooling && (uncountedSwing(owner, moment) || unsureHail.includes(owner.championId + key))) missingRune(
    'Whether this sets off Hail of Blades is not known.',
    'Não se sabe se isto aciona a Chuva de Lâminas.',
  )
  // An empowered attack starts it like any attack. While it runs, the button may also reset the attack.
  // The page makes the Q of Yasuo and Yone special cases, which spend it.
  const sword = key === 'Q' && !!swords[owner.championId ?? 0]
  if (key !== 'AA' && !sword && (active || !swings(owner, moment))) {
    if (active && key !== 'D' && key !== 'F') missingRune(
      'This action may reset the attack and give Hail of Blades another one.',
      'Esta ação pode reiniciar o ataque e dar mais um à Chuva de Lâminas.',
    )
    return
  }
  if (!active) {
    // Yone's Q spends a running Hail of Blades and never starts one.
    if (cooling || (sword && owner.championId === 777)) return
    counters.hailLeft = hailOfBlades.attacks
  }
  counters.hailLeft! -= 1
  counters.hailLast = time
  counters.hailStep = step + 1
  if (!counters.hailLeft) counters.hailEnd = time
  return boost()
}

function statsAt(owner: BuildContext, moment: Moment): StatChange | undefined {
  if (owner.side !== 'attacker') return
  const { counters, time, attacker } = moment
  const change: StatChange = {}
  const bonus: NonNullable<StatChange['bonus']> = {}
  const rune = find(owner, 8010)
  if (rune) {
    const count = conquerorStacks(counters, rune, time)
    // Whether an Ignite tick grants or keeps stacks is not known: refused where it would matter.
    if (before(time, counters.conqIgnite ?? 0) && !(count === conqueror.maxStacks && before(time, counters.conqUntil ?? 0)))
      missingRune('Ignite may or may not grant Conqueror stacks.', 'Não se sabe se o Incendiar concede acúmulos do Conquistador.')
    if (count) {
      const force = count * conqueror.forcePerStack(owner.level)
      const physical = adaptive(attacker.attackDamage - owner.base.attackDamage, attacker.abilityPower, owner) === 'physical'
      if (physical) bonus.attackDamage = 0.6 * force
      else bonus.abilityPower = force
    }
  }
  const tempo = find(owner, 8008)
  if (tempo) {
    const count = tempoStacks(counters, tempo, time)
    if (count) change.attackSpeedRatio = count * lethalTempo.attackSpeedPerStack(ranged(moment.conditions))
  }
  if (find(owner, 9923)) Object.assign(change, hail(owner, moment))
  if (find(owner, 8439) && before(time, counters.shockUntil ?? 0)) {
    bonus.armor = aftershock.resistance(owner.level, attacker.armor - owner.base.armor)
    bonus.magicResist = aftershock.resistance(owner.level, attacker.magicResist - owner.base.magicResist)
  }
  if (find(owner, 8437) && counters.graspHealth) bonus.health = counters.graspHealth
  if (Object.keys(bonus).length) change.bonus = bonus
  return Object.keys(change).length ? change : undefined
}

/** The bolt of Lethal Tempo and the damage of Hail of Blades, and Lethal Tempo's new stack: once per cast. */
export function runeOnCast(owner: BuildContext, cast: EffectContext, added: DamageHit[], numbers?: ChampionNumbers) {
  if (owner.side !== 'attacker') return
  if (find(owner, 8008) && uncountedSwing(owner, cast)) missingRune(
    'Whether this attack counts for Lethal Tempo is not known.',
    'Não se sabe se este ataque conta para o Ritmo Letal.',
  )
  if (!swings(owner, cast)) return
  const { counters, time, attacker, step } = cast
  const bonusAd = attacker.attackDamage - owner.base.attackDamage
  const tempo = find(owner, 8008)
  if (tempo) {
    const count = tempoStacks(counters, tempo, time)
    if (count === lethalTempo.maxStacks) {
      // The bolt grows with all bonus attack speed, level growth included, and the part
      // over the cap too, which the stats no longer show.
      if (!numbers || attacker.attackSpeed >= 3) refuse('stats')
      const bonusSpeed = (attacker.attackSpeed - championStat(numbers, 'attackspeed')) / championStat(numbers, 'attackspeedratio')
      added.push({
        source: '8008', type: adaptive(bonusAd, attacker.abilityPower, owner),
        amount: lethalTempo.bolt(owner.level, ranged(cast.conditions), bonusSpeed),
      })
    }
    counters.tempo = Math.min(lethalTempo.maxStacks, count + 1)
    counters.tempoUntil = after(time, lethalTempo.duration)
  }
  if (find(owner, 9923) && counters.hailStep === step + 1) added.push({
    source: '9923', type: 'true', amount: hailOfBlades.damage(owner.level, bonusAd, attacker.abilityPower),
  })
}

/** Bonuses to damage dealt, read as each hit lands. They add to each other and to the items'. */
function amplification(owner: BuildContext, impact: Impact) {
  const { counters, time, step, source, type, raw, conditions } = impact
  if (!amplifiable({ type, source, amount: raw })) return 0
  let total = 0
  // Press the Attack: the triggering hit and its own proc come before the buff.
  const triggering = counters.pressStep === step + 1 && !before(counters.pressAt!, time)
  if (find(owner, 8005) && before(time, counters.pressUntil ?? 0) && !triggering) total += 0.08
  // Coup de Grace below 40% of maximum health, Cut Down above 60%.
  if (find(owner, 8014) && impact.healthBefore / impact.target.health < 0.4) total += 0.08
  if (find(owner, 8017) && impact.healthBefore / impact.target.health > 0.6) total += 0.08
  if (find(owner, 8299)) { // Last Stand, attacker health is not the target's
    const hp = numeric(conditions.attackerHealthFraction, 'stats')
    if (hp <= 0 || hp > 1) refuse('stats')
    // perks.cdtb.bin.json 8299 gives the ends, 5% under 60% health and 11% at 30% and
    // below. wiki.leagueoflegends.com/en-us/Last_Stand (Notes) adds 7% at 50% and 9%
    // at 40%, all on one straight line.
    if (hp < 0.6) total += 0.05 + 0.06 * Math.min(1, (0.6 - hp) / 0.3)
  }
  if (find(owner, 8224)) total += axiom(owner, impact)
  return total
}

function onImpact(owner: BuildContext, impact: Impact): ImpactChange | undefined {
  if (!owner.build.runes.length) return
  const change: ImpactChange = {}
  // A hit born from another one never went through `onCast`.
  if (impact.origin === 'impact') change.multiplier = 1
  if (owner.side === 'attacker') {
    // Glacial Augment's rays outlast an immobilization by three seconds and are not timed.
    // Read here: by `afterImpact` this hit's own root or stun is already running.
    const { counters, time } = impact
    if (find(owner, 8351))
      counters.glacialRays = counters.lockEnd != null && before(time, after(counters.lockEnd, 3)) ? 1 : 0
    const amplify = amplification(owner, impact)
    if (amplify) {
      if (impact.source === '8369') missingRune(
        'Whether First Strike’s true damage is amplified is not known.',
        'Não se sabe se o dano verdadeiro do Primeiro Ataque é amplificado.',
      )
      change.amplify = amplify
    }
  }
  else {
    if (find(owner, 8473)) {
      const flat = plating(owner, impact)
      if (flat) change.flat = flat
    }
    if (find(owner, 8242) && unflinched(impact)) {
      change.armor = unflinching.resist
      change.magicResist = unflinching.resist
    }
  }
  return Object.keys(change).length ? change : undefined
}

function grantConqueror(owner: BuildContext, rune: DamageRune, outcome: ImpactOutcome) {
  const { counters, time, step, source, key, attack } = outcome
  if (source === 'D' || source === 'F') counters.conqIgnite = after(time, conqueror.duration)
  if (proc(source)) return
  const spell = String(owner.championId) + key
  if (spell === '11Q') missingRune('Conqueror stacks of Alpha Strike are not known.', 'Os acúmulos do Conquistador no Ataque Alfa não são conhecidos.')
  const basic = attack && key === 'AA'
  // One grant per cast, again after 4 s; Judgment and Cyclone grant on every tick, three spells grant one.
  const each = spell === '86E' || spell === '62R'
  const last = counters['conq:' + step]
  let count = conquerorStacks(counters, rune, time)
  if (each || last == null || !before(time, after(last, conqueror.sameCastInterval))) {
    const gain = ['67Q', '75Q', '112Q', '901Q'].includes(spell) ? 1 : conqueror.stacksFor(basic, basic && ranged(outcome.conditions))
    count = Math.min(conqueror.maxStacks, count + gain)
    counters['conq:' + step] = time
  }
  counters.conq = count
  counters.conqUntil = after(time, conqueror.duration)
}

function afterImpact(owner: BuildContext, outcome: ImpactOutcome): ImpactEffect | undefined {
  const { counters, time, step, source, origin } = outcome
  if (origin === 'stored' || !(outcome.raw > 0)) return
  if (owner.side === 'target') {
    if (!find(owner, 8473)) return
    if (before(time, counters.boneUntil ?? 0) && counters.boneLeft! > 0) {
      if (counters['bone:' + step] == null) {
        // Blocked whole: what is left of the block for the cast's next hit is not known.
        counters['bone:' + step] = outcome.damage > 0 ? 1 : 2
        counters.boneLeft! -= 1
      }
    }
    else if (outcome.damage > 0 && !before(time, counters.boneReady ?? 0)) {
      counters.boneStep = step + 1
      counters.boneUntil = after(time, bonePlating.duration)
      counters.boneLeft = bonePlating.casts
      counters.boneReady = after(counters.boneUntil, bonePlating.cooldown)
    }
    return
  }
  if (!(outcome.damage > 0)) return
  const hits: DamageHit[] = []
  const conq = find(owner, 8010)
  if (conq) grantConqueror(owner, conq, outcome)
  if (find(owner, 8369) && source !== '8369') {
    counters.strikeStart ??= time
    if (before(time, after(counters.strikeStart, firstStrike.duration)))
      hits.push({ source: '8369', type: 'true', amount: firstStrike.amplification * outcome.damage, delay: firstStrike.travel })
  }
  const cheap = find(owner, 8126)
  const shot = cheap && cheapShot(owner, cheap, outcome)
  if (shot) hits.push(shot)
  return hits.length ? { hits } : undefined
}

function told<T extends { reason?: string }>(read: () => T | undefined): T | { reason: string } | undefined {
  try {
    return read()
  }
  catch (error) {
    return { reason: failure(error) }
  }
}

export const runeStatsAt = (owner: BuildContext, moment: Moment): StatChange | undefined => told(() => statsAt(owner, moment))
export const runeOnImpact = (owner: BuildContext, impact: Impact): ImpactChange | undefined => told(() => onImpact(owner, impact))
export const runeAfterImpact = (owner: BuildContext, outcome: ImpactOutcome): ImpactEffect | undefined => told(() => afterImpact(owner, outcome))

/** Legend: Haste and Ultimate Hunter, for the rotation's cooldowns. Throws where the stacks are missing. */
export function runeSlotHaste(owner: BuildContext): BuildEffects['slotHaste'] {
  if (owner.side !== 'attacker') return
  const basic = find(owner, 9105)
  const ultimate = find(owner, 8106)
  if (!basic && !ultimate) return
  return {
    ...(basic && { basic: legendHaste.basicHaste(stacks(basic.stacks, 10)) }),
    ...(ultimate && { ultimate: ultimateHunter.ultimateHaste(stacks(ultimate.stacks, 5)) }),
  }
}

/** What a result with these runes takes for granted. */
export function runeAssumptions(owner: BuildContext, pt: boolean): string[] {
  if (owner.side !== 'attacker') return []
  const notes: string[] = []
  if (find(owner, 8369)) notes.push(pt
    ? 'Primeiro Ataque: o atacante começa a luta.'
    : 'First Strike: the attacker starts the fight.')
  const cheap = find(owner, 8126)
  const impaired = owner.build.conditions?.impaired
  if (cheap && (impaired === true || (impaired === undefined && cheap.active === true))) notes.push(pt
    ? 'Golpe Desleal: o alvo está sob controle de grupo durante a luta toda.'
    : 'Cheap Shot: the target is under crowd control for the whole fight.')
  if (find(owner, 8299)) notes.push(pt
    ? 'Último Recurso: 5, 7, 9 e 11% com 60, 50, 40 e 30% de vida (League of Legends Wiki), em linha reta entre os pontos.'
    : 'Last Stand: 5, 7, 9 and 11% at 60, 50, 40 and 30% health (League of Legends Wiki), straight between the points.')
  return notes
}
