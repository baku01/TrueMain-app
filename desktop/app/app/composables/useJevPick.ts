import type { EnemyAssessment } from '~/composables/useJevEnemies'
import type { Outcome } from '~/utils/jev-answers'
import type { JevReply } from '~/utils/jev'
import type { Asked } from '~/utils/jev-ask'
import type { PickBoard, PickRead } from '~/utils/jev-read-pick'
import type { Request } from '~/utils/jev-read'
import { batches } from '~/utils/jev-batches'
import { hasKit } from '~/utils/jev-read'
import type { RankedPick } from '~/utils/jev-recommend'
import { JEV_MODEL, jevReady } from '~/utils/jev'
import { answeredBy, askBatches, jevStatusForClick, mergeAsked, outcomeOf, textsFailure, useJevLifetime } from '~/utils/jev-ask'
import { judgeable, keepPickRead, knownPickRead, pickBoardKey, pickReadKey, pickRequests, readPick } from '~/utils/jev-read-pick'
import { rankPicks } from '~/utils/jev-recommend'

/** The draft a pick is chosen for. */
export interface PickSubject {
  position: string
  /** Our lane's opponent, whoever's build is on screen: the pick is ours. */
  opponentId: number | null
  allies: number[]
  /** The enemies so far, each on the lane the draft reads it on. */
  enemies: { championId: number, position: string | null }[]
  /** The source's candidates for our lane, best first, with its ranking key. */
  candidates: { championId: number, score: number }[]
}

/**
 * What a pick answer keeps: Jev's reads of the candidates — ranked again on the source's latest scores — and the enemy
 * team as read. The Local mode reads nothing (`statsOnly`): no reads, no enemy team, the source's statistics alone.
 */
interface PickAnswer { reads: Map<number, PickRead>, assessment: EnemyAssessment | null, statsOnly?: boolean }

/** How many of the source's candidates Jev reads: the best of them, a state small enough to read well. */
const ASKED = 8

/** What Jev reads of a pick's draft. */
export const boardOf = (subject: PickSubject): PickBoard => ({
  position: subject.position,
  opponentId: subject.opponentId,
  allies: subject.allies,
  enemyIds: subject.enemies.map(enemy => enemy.championId),
})

/**
 * The board a pick answer was asked on: what Jev read and the candidates it
 * read. Not the source's scores — an ally's hover, the bracket or a ban moves
 * them, and they are ranked again under the answer, not asked again.
 */
export const pickKey = (subject: PickSubject) =>
  `${pickBoardKey(boardOf(subject))}|${subject.candidates.slice(0, ASKED).map(candidate => candidate.championId).sort((a, b) => a - b).join(',')}`

/**
 * Champion select's pick with Jev, on the player's click — its calls are
 * paid. The source's best candidates for our lane are read by Jev against the
 * lane opponent, with our team and against the enemy team
 * (`utils/jev-read-pick`'s `pickRequests`), and ranked with the source's own
 * ranking (`rankPicks`); the enemy kits are read too, for what the enemy team
 * throws at us (`useJevEnemies`). A board that moves leaves the answer
 * `stale` (`useJevAnswer`); a candidate already read on this board is not
 * asked again, and a first pick — nothing to judge against — is not asked.
 *
 * In the Local mode nothing is read or asked: the click orders the candidates
 * by the source's statistics alone, at once.
 */
export function useJevPick(subject: Ref<PickSubject | null>) {
  const lifetime = useJevLifetime()
  const { patch } = useChampionStatics()
  const { textOf, loadAll } = useChampionTexts()
  const reader = useJevEnemies()
  const jev = useJevAnswer<PickAnswer>(() => (subject.value ? { id: `pick:${subject.value.position}`, key: pickKey(subject.value) } : null))
  const memo = new Map<string, JevReply>()
  /** Whether Jev has anything to judge: an opponent, a locked ally or an enemy. */
  const canAsk = computed(() => !!subject.value && judgeable(boardOf(subject.value)))
  const statsOnly = computed(() => !!jev.answer.value?.statsOnly)
  const ranked = computed<RankedPick[]>(() => {
    const answer = jev.answer.value
    if (!answer || !subject.value) return []
    // With nothing read, every candidate is ranked: the cut is for what Jev reads.
    return rankPicks(answer.statsOnly ? subject.value.candidates : subject.value.candidates.slice(0, ASKED), answer.reads)
  })
  const assessment = computed(() => jev.answer.value?.assessment ?? null)

  const ask = () => jev.run(async (): Promise<Outcome<PickAnswer>> => {
    const current = subject.value!
    const board = boardOf(current)
    const candidates = current.candidates.slice(0, ASKED)
    if (!candidates.length) return { status: 'noCandidates' }
    if (!judgeable(board)) return { status: 'nothing' }
    const signal = lifetime()
    const status = await jevStatusForClick(signal)
    if (!status || !jevReady(status)) return { status: 'noKey' }
    if (status.provider === 'local') return { status: 'ready', answer: { reads: new Map(), assessment: null, statsOnly: true } }
    const version = patch.value || 'live'
    const keyOf = (id: number) => pickReadKey(version, board, id)
    const unread = candidates.map(candidate => candidate.championId).filter(id => !knownPickRead(keyOf(id)))
    await Promise.all([loadAll([...unread, ...current.allies, ...board.enemyIds]), reader.load()])
    const texts = (ids: number[], chars: number) => ids.map(id => textOf(id, chars)).filter(text => !!text)
    const opponent = current.opponentId ? textOf(current.opponentId, 360) : null
    const allies = texts(current.allies, 260)
    const enemies = texts(board.enemyIds.filter(id => id !== current.opponentId), 260)
    // A candidate whose English kit did not come in is not asked (`hasKit`), its questions told as not answered.
    const asking = texts(unread, 320)
    const readable = asking.filter(hasKit)
    const blank = asking.filter(text => !hasKit(text))
    const requests = pickRequests({ position: current.position, opponent, allies, enemies, candidates: readable })
    const perCandidate = readable.length ? requests.reduce((sum, request) => sum + Object.keys(request.questions).length, 0) / readable.length : 0
    const unreadable: Asked[] = blank.length && perCandidate
      ? [{ answers: {}, models: [], coverage: { asked: blank.length * perCandidate, answered: 0 }, failure: textsFailure(blank.map(text => text.name).join(', ')) }]
      : []
    // The enemy kits too, the ones not read this patch: what the team throws at us is half of the screen.
    const askAll = (parts: Request[]) => askBatches(parts, { memo, signal })
    const asked = mergeAsked(...await Promise.all([askAll(requests.flatMap(request => batches(request))), reader.read(board.enemyIds, askAll)]), ...unreadable)
    const { failure, partial } = outcomeOf(asked)
    if (failure && !partial) return { status: 'error', failure }
    // Kept for the session only when read against every kit of the board in English, under the version that answered;
    // read beside a missing kit, the memo keeps the batches for an ask on the same texts.
    const model = answeredBy(asked, JEV_MODEL)
    const whole = [opponent, ...allies, ...enemies].every(text => !text || hasKit(text))
    if (!partial && whole) memo.clear()
    const fresh = new Map<number, PickRead>()
    for (const { id } of readable) {
      const picked = readPick(id, asked.answers)
      if (!picked) continue
      fresh.set(id, picked)
      if (model && whole) keepPickRead(pickReadKey(version, board, id, model), picked)
    }
    const reads = new Map(candidates.flatMap(({ championId }) => {
      const picked = knownPickRead(keyOf(championId)) ?? fresh.get(championId)
      return picked ? [[championId, picked] as [number, PickRead]] : []
    }))
    return { status: 'ready', partial, failure, answer: { reads, assessment: reader.assess(current.enemies, current.opponentId) } }
  })

  return { status: jev.status, failure: jev.failure, partial: jev.partial, stale: jev.stale, canAsk, statsOnly, ranked, assessment, ask }
}
