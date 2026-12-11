import type { JevAnswer, JevQuestion } from '~/utils/jev'
import type { ChampionRead, ChampionText, Request } from '~/utils/jev-read'
import { about, championOf, scoreOf } from '~/utils/jev-read'

/** The first of Jev's three reads (`utils/jev-read`): what each enemy champion's kit throws at us. */

/** The enemy champions' facts, as levels of a scale. */
const CHAMPION_SCALES: Record<keyof Omit<ChampionRead, 'confidence'>, { ask: (name: string) => string, levels: string[] }> = {
  cc: {
    ask: name => `How much hard crowd control does ${name} have? Read \`champion\`.`,
    levels: [
      'No hard crowd control: at most slows',
      'One hard crowd-control ability on a normal cooldown: a stun, root, knock-up, pull, fear or charm',
      'Several hard crowd-control abilities, or a long or area lockdown: suppression, chained stuns, area knock-ups',
    ],
  },
  // LoLTheory (blog.loltheory.gg/what-is-cc-league-of-legends): "Airborne, drowsy, nearsight, stasis, and suppression always apply for their full duration."
  ccReducible: {
    ask: name => `How much of ${name}'s hard crowd control can Tenacity shorten? Read \`champion\`.`,
    levels: [
      'None of it: its hard crowd control is airborne (knock-ups, knock-backs, pulls), suppression, stasis, sleep or nearsight — or it has none',
      'Part of it: airborne or suppression beside stuns, roots, fears, charms, taunts or silences',
      'All of it: its hard crowd control is stuns, roots, fears, charms, taunts, silences or blinds',
    ],
  },
  heal: {
    ask: name => `How much does ${name} heal? Read \`champion\`.`,
    levels: [
      'Little or no healing',
      'Heals itself or allies with one ability or passive',
      'Healing or lifesteal is central to how it wins fights: it out-heals damage in long fights',
    ],
  },
  // LoLTheory (blog.loltheory.gg/grievous-wounds-lol): "Skip GW against Garen, Tahm Kench, and Warmog's Armor users."
  healInFight: {
    ask: name => `When does ${name}'s healing happen? Read \`champion\`.`,
    levels: [
      'Out of combat: regeneration that starts once it stops taking damage (Garen\'s passive) — or it barely heals',
      'Both: some healing during fights, some regeneration between them',
      'During fights: lifesteal, omnivamp or heals from its abilities as it trades and fights',
    ],
  },
  burst: {
    ask: name => `How quickly can ${name} kill a squishy champion? Read \`champion\`.`,
    levels: [
      'Deals its damage over several seconds of fighting',
      'Can bring a squishy champion low with a full combo of abilities',
      'Kills a squishy champion in one quick combo, often from stealth, a dash or out of sight (an assassin)',
    ],
  },
  autos: {
    ask: name => `How much of ${name}'s damage comes from basic attacks? Read \`champion\`.`,
    levels: [
      'Deals its damage almost only with abilities',
      'Mixes basic attacks and abilities',
      'Deals most of its damage with basic attacks: on-hit effects, attack speed or critical strikes',
    ],
  },
  tank: {
    ask: name => `How tanky does ${name} play? Read \`champion\`; its classes say how it is usually built.`,
    levels: [
      'Squishy: little health and few resistances',
      'A durable fighter: some health and resistances beside its damage',
      'A tank: builds mostly health and resistances to soak damage at the front',
    ],
  },
}

/** How many questions an enemy's read asks (`enemyRequest`). */
export const CHAMPION_FACTS = Object.keys(CHAMPION_SCALES).length

/**
 * The enemy kits as one request: seven scales per champion, each carrying
 * its champion (`about`) — nothing is shared, the state is empty: a
 * question about Darius reads Darius alone, not the four kits beside him.
 */
export function enemyRequest(enemies: ChampionText[]): Request {
  const questions: Record<string, JevQuestion> = {}
  for (const enemy of enemies) {
    for (const [fact, scale] of Object.entries(CHAMPION_SCALES)) {
      questions[`e${enemy.id}_${fact}`] = { type: 'score', instructions: about(scale.ask(enemy.name), { champion: championOf(enemy) }), criteria: scale.levels }
    }
  }
  return { state: {}, questions }
}

export function readChampion(id: number, answers: Record<string, JevAnswer>): ChampionRead | null {
  const facts = (Object.keys(CHAMPION_SCALES) as (keyof typeof CHAMPION_SCALES)[]).map(fact => [fact, scoreOf(answers[`e${id}_${fact}`])] as const)
  if (facts.some(([, read]) => !read)) return null
  const read = Object.fromEntries(facts.map(([fact, value]) => [fact, value!.value])) as Omit<ChampionRead, 'confidence'>
  return { ...read, confidence: facts.reduce((sum, [, value]) => sum + value!.confidence, 0) / facts.length }
}
