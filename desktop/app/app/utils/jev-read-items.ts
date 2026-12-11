import type { JevAnswer, JevQuestion } from '~/utils/jev'
import type { itemizationOf } from '~/utils/jev-classes'
import type { ChampionText, ItemRead, Request } from '~/utils/jev-read'
import { about, kitOf, noulOf, scoreOf } from '~/utils/jev-read'

/**
 * The second of Jev's three reads (`utils/jev-read`): each candidate item's
 * facts, the item's whoever holds it, and how well it suits our champion.
 */

/** A yes/no statement about one item, `item` the item its question carries (`about`). */
interface ItemFact { says: string, yes: string, no: string }

/** The items' facts, each a yes/no statement about one item. */
const ITEM_FACTS: Record<keyof Omit<ItemRead, 'kit' | 'allyBurst' | 'allyCc'>, ItemFact> = {
  antiHeal: {
    says: 'Does `item` apply Grievous Wounds to the enemies it damages, cutting their healing?',
    yes: 'Its text mentions Grievous Wounds or reduced healing on enemies',
    no: 'Nothing in it reduces enemy healing',
  },
  tenacity: {
    says: 'Does `item` give its holder Tenacity, or remove or shorten crowd control on it?',
    yes: 'Its text gives Tenacity, or cleanses or shortens crowd control',
    no: 'It does nothing against crowd control',
  },
  antiBurst: {
    says: 'Does `item` protect its holder from burst with a shield, a stasis, a spell shield, or a lifeline that triggers at low health?',
    yes: 'Its text gives such a shield, stasis, spell shield or low-health lifeline',
    no: 'It has no such protection',
  },
  vsAutos: {
    says: 'Does `item` counter basic attacks — slowing attackers\' attack speed, reducing critical-strike damage taken, or reflecting damage to attackers?',
    yes: 'Its text does one of those against attackers',
    no: 'It does nothing special against basic attacks',
  },
  vsTanks: {
    says: 'Does `item` help its holder kill tanks with armor or magic penetration, or damage based on the target\'s maximum health?',
    yes: 'Its text gives penetration or maximum-health damage',
    no: 'It has neither',
  },
}

/**
 * What a support's items do for its allies, asked on the support lane only:
 * the five facts ask about the item's holder, and a support's Redemption,
 * Moonstone Renewer or Locket of the Iron Solari answers burst on its carry,
 * Mikael's Blessing crowd control on it — none of which the holder's facts
 * see, so a support's draft answers were mage items (Zhonya's Hourglass on
 * Seraphine) and its own items answered nothing.
 */
const ALLY_FACTS: Record<'allyBurst' | 'allyCc', ItemFact> = {
  allyBurst: {
    says: 'Does `item` protect allies other than its holder from burst — a shield or a heal it gives them, or less damage they take?',
    yes: 'Its text shields, heals or reduces the damage taken by allies',
    no: 'It protects its holder at most',
  },
  allyCc: {
    says: 'Does `item` remove or shorten crowd control on an ally other than its holder?',
    yes: 'Its text cleanses an ally or gives allies Tenacity',
    no: 'It does nothing for allies against crowd control',
  },
}

/** Whether the lane is a support's, whose items are also read for what they do for allies (`ALLY_FACTS`). */
export const asksAllies = (position: string) => position === 'UTILITY'

/** How our champion's class itemizes (`itemizationOf`): what the kit read judges an item against. */
export type Itemization = ReturnType<typeof itemizationOf>

/** The facts asked of an item: those about its holder, and on the support lane those about its allies (`asksAllies`). */
export type FactSet = 'holder' | 'allies'
const FACT_SETS: Record<FactSet, Record<string, ItemFact>> = { holder: ITEM_FACTS, allies: ALLY_FACTS }
export const factSetsOf = (position: string): FactSet[] => (asksAllies(position) ? ['holder', 'allies'] : ['holder'])

/**
 * The items' facts as one request, each question carrying its item alone
 * (`about`) and the state empty: an item cuts healing or gives Tenacity
 * whoever holds it, so its facts are asked once a version and a patch and
 * kept for every champion (`itemFactsKey`) — each item asked only the sets
 * (`sets`) not read yet.
 */
export function itemFactsRequest(items: { id: number, name: string, text: string, sets: FactSet[] }[]): Request {
  const questions: Record<string, JevQuestion> = {}
  for (const item of items) {
    for (const set of item.sets) {
      for (const [fact, statement] of Object.entries(FACT_SETS[set])) {
        questions[`i${item.id}_${fact}`] = { type: 'noul', instructions: about(statement.says, { item: { name: item.name, text: item.text } }), criteria: { true: statement.yes, false: statement.no } }
      }
    }
  }
  return { state: {}, questions }
}

/**
 * How well each candidate item suits our champion, as one request: its kit
 * and how its class itemizes (`itemization`) in the state, shared, and each
 * item in its own question (`about`) — an item its class never builds reads
 * as wrong for it whatever its stats answer: Death's Dance or Randuin's Omen
 * on a marksman, Sterak's Gage on a mage.
 */
export function itemFitRequest(champion: ChampionText, position: string, items: { id: number, name: string, text: string }[], itemization: Itemization): Request {
  const questions: Record<string, JevQuestion> = {}
  for (const item of items) {
    questions[`i${item.id}_kit`] = {
      type: 'score',
      instructions: about('How well does `item` suit ourChampion, given its abilities and how its class builds (ourChampion.itemization)? An item its class never builds is wrong for it, even when its stats answer the enemy team.', { item: { name: item.name, text: item.text } }),
      criteria: [
        'Its stats and effects do nothing for this champion\'s abilities, or its class never builds it',
        'Usable on this champion, but not what its abilities scale with nor how its class builds',
        'Gives what this champion\'s abilities scale with, as its class builds',
      ],
    }
  }
  return {
    state: { ourChampion: { name: champion.name, role: position, ...kitOf(champion), itemization } },
    questions,
  }
}

/** An item's facts of `set` once all of them came back; null else. */
export function readFacts(id: number, answers: Record<string, JevAnswer>, set: FactSet): Partial<ItemRead> | null {
  const read = Object.keys(FACT_SETS[set]).map(fact => [fact, noulOf(answers[`i${id}_${fact}`])] as const)
  return read.some(([, value]) => value === null) ? null : Object.fromEntries(read) as Partial<ItemRead>
}

/** How well an item suits our champion, 0–1; null when it did not come back. */
export const readFit = (id: number, answers: Record<string, JevAnswer>): number | null => scoreOf(answers[`i${id}_kit`])?.value ?? null

/** An item's read once every fact asked came back — on the support lane (`asksAllies`) the allies' too — and its fit; null else. */
export function readItem(id: number, answers: Record<string, JevAnswer>, position = ''): ItemRead | null {
  const kit = readFit(id, answers)
  const facts = factSetsOf(position).map(set => readFacts(id, answers, set))
  if (kit === null || facts.some(read => !read)) return null
  return { ...Object.assign({}, ...facts) as Omit<ItemRead, 'kit'>, kit }
}
