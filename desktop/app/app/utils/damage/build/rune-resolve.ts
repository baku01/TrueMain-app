import type { BuildContext, DamageHit, DamageRune, EffectContext } from '../types'
import { after, before } from '../clock'
import { numeric, positive, refuse } from '../errors'
import { adaptive } from './attributes'
import { runeButton, shieldsSelf } from './rune-coverage'
import { enabled, graspHealth, missingRune } from './rune-state'

// 16.24 perks.json. Grasp stacks are previous permanent health gains.
// The separate ready flag describes the charged attack at time zero.
function grasp(cast: EffectContext, rune: DamageRune, contact: boolean, added: DamageHit[]) {
  const { time, counters, attacker, conditions } = cast
  if (counters.graspCharge == null && enabled(rune.active)) {
    counters.graspCharge = 0
    counters.graspWindow = 5
  }
  const charge = counters.graspCharge
  const charged = charge != null && !before(time, charge) && before(time, counters.graspWindow ?? 0)
  if (charged && contact) {
    const hp = graspHealth(conditions.melee)
    added.push({ type: 'magic', amount: attacker.health * (hp === 5 ? 0.035 : 0.014), source: '8437' })
    counters.graspHealth = (counters.graspHealth ?? 0) + hp
  }
  if (charged && !contact) {
    counters.graspWindow = after(time, 5)
    return
  }
  // Combat grants one charge per second for three seconds per contact.
  if (charged || charge == null || before(counters.graspCombat ?? 0, time) || !before(time, charge))
    counters.graspCharge = after(time, 4)
  counters.graspCombat = after(time, 3)
  counters.graspWindow = !before(counters.graspCombat, counters.graspCharge!) ? after(counters.graspCharge!, 5) : 0
}

function bash(owner: BuildContext, cast: EffectContext, rune: DamageRune, contact: boolean, added: DamageHit[]) {
  const { time, attacker, conditions, counters } = cast
  if (cast.step === 0 && enabled(rune.active)) {
    counters.bash = positive(rune.stacks, 'stats')
    const remaining = numeric(conditions.shieldRemaining ?? 0, 'timing')
    if (remaining < 0) refuse('timing')
    counters.bashUntil = after(remaining, 2)
  }
  const spell = cast.key === 'D' ? owner.build.spells[0] : cast.key === 'F' ? owner.build.spells[1] : undefined
  if (owner.build.conditions?.newShield != null) missingRune(
    'Set the final shield on the action that applies it.',
    'Informe o escudo final na ação que o concede.',
  )
  const granted = spell === 21 || conditions.selfShield === true || shieldsSelf(owner, cast)
  if (granted && conditions.newShield == null) missingRune(
    'Shield Bash needs the final shield amount and duration.',
    'Golpe de Escudo exige o valor final e a duração do escudo.',
  )
  if (conditions.newShield != null) {
    counters.bash = positive(conditions.newShield, 'stats')
    counters.bashUntil = after(after(time, positive(conditions.shieldDuration, 'timing')), 2)
  }
  if (!contact || !counters.bash || !before(time, counters.bashUntil ?? 0)) return
  const ad = attacker.attackDamage - owner.base.attackDamage
  const amount = 5 + 25 * (owner.level - 1) / 17 + 0.025 * (attacker.health - owner.base.health) + 0.15 * counters.bash
  added.push({ type: adaptive(ad, attacker.abilityPower, owner), amount, source: '8401' })
  counters.bash = 0
}

// The triggering CC is distinct from a target already immobilized before
// the cast. Only the user can confirm proximity at the explosion.
function shock(owner: BuildContext, cast: EffectContext, rune: DamageRune, added: DamageHit[]) {
  const { time, attacker, conditions, counters } = cast
  // Declared for the whole line it would set Aftershock off on a plain attack.
  if (owner.build.conditions?.immobilizes === true) missingRune(
    'Set Immobilizes the enemy on the action that does it, not on the attacker.',
    'Informe Imobiliza o inimigo na ação que imobiliza, não no atacante.',
  )
  if (before(time, counters.shockReady ?? 0) || conditions.ccImmune) return
  const key = runeButton(owner, cast)
  // Cocoon, Thundering Blow, Wallop and GNAR! immobilize even without hitting terrain.
  const known = ['99Q', '25Q', '103E', '89Q', '113E', '60E:human', '126E:hammer', '150W:mega', '150R:mega'].includes(key)
  const free = ['AA', 'D', 'F', 'item'].includes(cast.key) || ['99E', '99R', '25W', '103Q', '103W', '103R', '51E', '54Q',
    '60Q:human', '60W:human', '60Q:spider', '60W:spider', '60E:spider',
    '76Q:human', '76W:human', '76E:human', '76Q:cougar', '76W:cougar', '76E:cougar',
    '126Q:hammer', '126W:hammer', '126Q:cannon', '126W:cannon', '126E:cannon',
    '150Q:mini', '150W:mini', '150E:mini', '150R:mini', '150Q:mega', '150E:mega'].includes(key)
  if (!known && !free && typeof conditions.immobilizes !== 'boolean') refuse('passive')
  const trigger = known || conditions.immobilizes === true
  if (!trigger) return
  counters.shockUntil = after(time, 2.5)
  counters.shockReady = after(time, 20)
  if (!enabled(rune.active)) return
  added.push({
    type: 'magic', source: '8439', delay: 2.5,
    amount: 25 + 95 * (owner.level - 1) / 17 + 0.08 * (attacker.health - owner.base.health),
  })
}

export function resolveRunes(owner: BuildContext, cast: EffectContext, original: readonly DamageHit[], added: DamageHit[]) {
  // Grasp's health and Aftershock's resistances reach the stats through `runeStatsAt`.
  // What Riftmaker and Overlord's Bloodmail make of health does not follow.
  if (cast.counters.graspHealth && owner.build.items.some(item => item.id === 4633 || item.id === 2501)) missingRune(
    'Health gained from Grasp would change this item’s bonus, which is not updated.',
    'A vida ganha com o Aperto mudaria o bônus deste item, que não é atualizado.',
  )
  const contacts = original.filter(h => h.attack || h.onHit)
  for (const rune of owner.build.runes) {
    if (rune.id === 8401 || rune.id === 8437) {
      if (contacts.length > 1 || contacts.some(h => h.delay)) refuse('timing')
      if (rune.id === 8401) bash(owner, cast, rune, !!contacts.length, added)
      else if ([...original, ...added].some(h => h.amount)) {
        if ([...original, ...added].some(h => h.delay)) refuse('timing')
        grasp(cast, rune, !!contacts.length, added)
      }
    }
    if (rune.id === 8439) {
      if (original[0]?.delay) refuse('timing')
      shock(owner, cast, rune, added)
    }
  }
}
