import { describe, expect, it } from 'vitest'
import type { JevAnswer } from '~/utils/jev'
import { REQUEST_TOKENS, batches, tokensOf } from '~/utils/jev-batches'
import { noulOf, scoreOf } from '~/utils/jev-read'
import { hashOf, laneReadKey } from '~/utils/jev-read-cache'
import { enemyRequest, readChampion } from '~/utils/jev-read-champions'
import { itemFactsRequest, itemFitRequest, readItem } from '~/utils/jev-read-items'
import { laneRequest } from '~/utils/jev-read-lane'
import { PICK_DIMENSIONS, PICK_PARTS, pickQuestion, pickRequests, readPick } from '~/utils/jev-read-pick'
import { itemizationOf } from '~/utils/jev-classes'

const darius = { id: 122, name: 'Darius', classes: ['Fighter', 'Tank'], kit: [{ key: 'E', name: 'Apprehend', description: 'Pulls in enemies.' }] }
const lux = { id: 99, name: 'Lux', classes: ['Mage'], kit: [{ key: 'Q', name: 'Light Binding', description: 'Roots two enemies.' }] }
const score = (value: number, confidence = 0.8): JevAnswer => ({ type: 'score', score: value, confidence, probabilities: [] })
const noul = (value: number): JevAnswer => ({ type: 'noul', noul: value })
const juggernaut = itemizationOf('Juggernaut')
/** A question's structured instructions (`about`): the question and its subject. */
const instructionsOf = (question: unknown) => (question as { instructions: Record<string, unknown> }).instructions

describe('what Jev is asked', () => {
  it('asks seven scales of each enemy kit, each question carrying its champion alone, no number', () => {
    const request = enemyRequest([darius, lux])
    expect(Object.keys(request.questions)).toHaveLength(14)
    expect(request.questions.e99_cc).toMatchObject({ type: 'score' })
    expect((request.questions.e99_cc as { criteria: string[] }).criteria).toHaveLength(3)
    // Nothing shared: the state is empty, and a question about Lux reads Lux, not Darius beside her.
    expect(request.state).toEqual({})
    expect(instructionsOf(request.questions.e99_cc)).toEqual({
      question: expect.stringContaining('`champion`'),
      champion: { name: 'Lux', classes: 'Mage', abilities: { 'Q — Light Binding': 'Roots two enemies.' } },
    })
    expect(JSON.stringify(request.questions.e99_tank)).not.toContain('Darius')
    expect(JSON.stringify(request)).not.toMatch(/\d+(\.\d+)?%/)
  })

  it('asks how much of a kit\'s crowd control Tenacity shortens, and how much of its healing is done in fights (LoLTheory)', () => {
    const request = enemyRequest([darius])
    const levels = (key: string) => (request.questions[key] as { criteria: string[] }).criteria
    expect(levels('e122_ccReducible')[0]).toMatch(/airborne.*suppression.*stasis.*sleep.*nearsight/)
    expect(levels('e122_ccReducible')[2]).toMatch(/stuns, roots/)
    expect(levels('e122_healInFight')[0]).toMatch(/Out of combat/)
    expect(levels('e122_healInFight')[2]).toMatch(/During fights/)
  })

  it('asks five yes/no facts of each item about the item alone, and how it suits our champion apart', () => {
    const facts = itemFactsRequest([{ id: 3071, name: 'Black Cleaver', text: 'Armor penetration.', sets: ['holder'] }])
    expect(Object.keys(facts.questions)).toEqual(['i3071_antiHeal', 'i3071_tenacity', 'i3071_antiBurst', 'i3071_vsAutos', 'i3071_vsTanks'])
    expect(facts.questions.i3071_tenacity).toMatchObject({ type: 'noul', criteria: { true: expect.any(String), false: expect.any(String) } })
    // No champion in the facts: they are kept for every champion. The item is in its own questions, not the state.
    expect(facts.state).toEqual({})
    expect(instructionsOf(facts.questions.i3071_tenacity)).toMatchObject({ question: expect.stringContaining('`item`'), item: { name: 'Black Cleaver', text: 'Armor penetration.' } })
    const fit = itemFitRequest(darius, 'TOP', [{ id: 3071, name: 'Black Cleaver', text: 'Armor penetration.' }], juggernaut)
    expect(Object.keys(fit.questions)).toEqual(['i3071_kit'])
    expect(fit.state).toMatchObject({ ourChampion: { name: 'Darius', role: 'TOP' } })
    expect(fit.state).not.toHaveProperty('items')
    expect(instructionsOf(fit.questions.i3071_kit)).toMatchObject({ item: { name: 'Black Cleaver', text: 'Armor penetration.' } })
  })

  it('shows each item\'s question its own item only, never the other candidates', () => {
    const items = [{ id: 3071, name: 'Item One', text: 'Armor penetration.' }, { id: 3075, name: 'Item Two', text: 'Reflects damage.' }]
    const facts = itemFactsRequest(items.map(item => ({ ...item, sets: ['holder' as const] })))
    const fit = itemFitRequest(darius, 'TOP', items, juggernaut)
    for (const [name, question] of [...Object.entries(facts.questions), ...Object.entries(fit.questions)]) {
      const own = name.startsWith('i3071_') ? 'Item One' : 'Item Two'
      const other = own === 'Item Two' ? 'Item One' : 'Item Two'
      expect(JSON.stringify(question)).toContain(own)
      expect(JSON.stringify(question)).not.toContain(other)
    }
    expect(JSON.stringify(fit.state)).not.toMatch(/Item One|Item Two/)
  })

  it('asks an item only the sets of facts not read yet, and nothing of an item read whole', () => {
    const request = itemFactsRequest([
      { id: 3107, name: 'Redemption', text: 'Heals allies.', sets: ['allies'] },
      { id: 3071, name: 'Black Cleaver', text: 'Armor penetration.', sets: [] },
    ])
    expect(Object.keys(request.questions)).toEqual(['i3107_allyBurst', 'i3107_allyCc'])
    expect(JSON.stringify(request)).not.toContain('Black Cleaver')
  })

  it('judges each item\'s fit against how our champion\'s class builds: what it never builds reads as wrong', () => {
    const marksman = itemizationOf('Marksman')
    const request = itemFitRequest(darius, 'BOTTOM', [{ id: 6333, name: 'Death\'s Dance', text: 'Armor.' }], marksman)
    expect(request.state).toMatchObject({ ourChampion: { itemization: { class: 'Marksman', defensiveItemsFrom: 'its fourth completed item' } } })
    expect((request.state.ourChampion as { itemization: typeof marksman }).itemization.neverBuilds).toContain('Death\'s Dance')
    expect(request.questions.i6333_kit).toMatchObject({ type: 'score', instructions: { question: expect.stringContaining('ourChampion.itemization') } })
  })

  it('asks a support\'s items two more facts: what they do for allies against burst and crowd control', () => {
    const request = itemFactsRequest([{ id: 3107, name: 'Redemption', text: 'Heals allies.', sets: ['holder', 'allies'] }])
    expect(Object.keys(request.questions)).toEqual(['i3107_antiHeal', 'i3107_tenacity', 'i3107_antiBurst', 'i3107_vsAutos', 'i3107_vsTanks', 'i3107_allyBurst', 'i3107_allyCc'])
    expect(request.questions.i3107_allyBurst).toMatchObject({ type: 'noul', instructions: { question: expect.stringContaining('allies other than its holder') } })
  })

  it('asks each lane choice against the lane opponent, and the boots\' timing', () => {
    const request = laneRequest({ champion: darius, position: 'TOP', subclass: 'Juggernaut', opponent: lux, runePages: [{ key: 'o0', text: 'Conqueror' }], spells: [{ key: 'o0', text: 'Flash + Ghost' }], starters: [] })
    expect(Object.keys(request.questions)).toEqual(['r_o0', 's_o0', 'bootsTiming'])
    expect(request.state).toHaveProperty('laneOpponent.name', 'Lux')
    expect(request.state).toHaveProperty('ourChampion.subclass', 'Juggernaut')
    // Each option in its own question: the rune page's question reads no spell, the state no option.
    expect(Object.keys(request.state)).toEqual(['ourChampion', 'laneOpponent'])
    expect(instructionsOf(request.questions.r_o0)).toMatchObject({ runePage: 'Conqueror' })
    expect(JSON.stringify(request.questions.r_o0)).not.toContain('Ghost')
    expect(instructionsOf(request.questions.s_o0)).toMatchObject({ spells: 'Flash + Ghost' })
    expect(laneRequest({ champion: darius, position: 'TOP', subclass: 'Juggernaut', opponent: null, runePages: [], spells: [], starters: [] }).state).not.toHaveProperty('laneOpponent')
  })

  it('keys the lane choices by the version, the board and the texts sent: the same options are not asked twice, others are', () => {
    const lane = (text: string) => laneRequest({ champion: darius, position: 'TOP', subclass: 'Juggernaut', opponent: lux, runePages: [{ key: 'o0', text }], spells: [], starters: [] })
    expect(laneReadKey('16.22', 122, 'TOP', 99, lane('Conqueror'))).toBe(laneReadKey('16.22', 122, 'TOP', 99, lane('Conqueror')))
    expect(laneReadKey('16.22', 122, 'TOP', 99, lane('Conqueror'))).not.toBe(laneReadKey('16.22', 122, 'TOP', 99, lane('Grasp')))
    expect(laneReadKey('16.22', 122, 'TOP', 99, lane('Conqueror'))).not.toBe(laneReadKey('16.22', 122, 'TOP', 99, lane('Conqueror'), 'jev-9.9.9'))
    expect(laneReadKey('16.22', 122, 'TOP', 99, lane('Conqueror'))).not.toBe(laneReadKey('16.22', 122, 'TOP', null, lane('Conqueror')))
    expect(hashOf('a')).not.toBe(hashOf('b'))
  })

  it('splits a long request, each part with the whole state', () => {
    const request = itemFactsRequest(Array.from({ length: 36 }, (_, index) => ({ id: index, name: `#${index}`, text: '', sets: ['holder'] })))
    const parts = batches(request, 100)
    expect(parts.map(part => Object.keys(part.questions).length)).toEqual([100, 80])
    expect(parts[1]!.state).toBe(request.state)
    expect(batches(request, 200, Infinity)).toEqual([request])
    expect(batches({ state: {}, questions: {} })).toEqual([])
  })

  it('splits by size too: each question carries its subject, so long texts fill a request before its count does', () => {
    const text = 'x'.repeat(4000)
    const request = itemFactsRequest(Array.from({ length: 40 }, (_, index) => ({ id: index, name: `#${index}`, text, sets: ['holder'] })))
    const parts = batches(request)
    expect(parts.length).toBeGreaterThan(1)
    // Every part under the per-request budget, every question asked once.
    for (const part of parts) expect(tokensOf(part.state) + Object.values(part.questions).reduce((sum, question) => sum + tokensOf(question) + 250, 0)).toBeLessThanOrEqual(REQUEST_TOKENS)
    expect(parts.flatMap(part => Object.keys(part.questions))).toEqual(Object.keys(request.questions))
    // A question too large alone still goes, alone.
    const huge = itemFactsRequest([{ id: 1, name: 'Huge', text: 'x'.repeat(200_000), sets: ['holder'] }])
    expect(batches(huge).map(part => Object.keys(part.questions).length)).toEqual([1, 1, 1, 1, 1])
  })
})

describe('reading the answers', () => {
  it('puts a Score on 0–1 by its levels, its confidence apart', () => {
    expect(scoreOf(score(1))).toEqual({ value: 0.5, confidence: 0.8 })
    expect(scoreOf(score(2, 1))!.value).toBe(1)
    // `score` is already the probability-weighted mean: no second pull toward the middle by the confidence.
    expect(scoreOf(score(2, 0))).toEqual({ value: 1, confidence: 0 })
    expect(scoreOf(score(0.5, 0.2))).toEqual({ value: 0.25, confidence: 0.2 })
    expect(scoreOf(score(1.6, 0.3))!.value).toBeCloseTo(0.8)
    expect(scoreOf(noul(0.9))).toBeNull()
  })

  it('reads a Score over its own levels, from its legend or as the reply counted them, not three by default', () => {
    const legend = { 0: 'a', 1: 'b', 2: 'c', 3: 'd', 4: 'e' }
    expect(scoreOf({ type: 'score', score: 2, confidence: 1, probabilities: {}, legend })!.value).toBe(0.5)
    expect(scoreOf({ type: 'score', score: 4, confidence: 1, probabilities: {}, levels: 5 })!.value).toBe(1)
    // Without either, the three levels every question here has.
    expect(scoreOf({ type: 'score', score: 2, confidence: 1, probabilities: {} })!.value).toBe(1)
    expect(scoreOf({ type: 'score', score: Number.NaN, confidence: 1, probabilities: {} })).toBeNull()
  })

  it('reads a Noul only as a finite probability', () => {
    expect(noulOf(noul(0.8))).toBe(0.8)
    expect(noulOf(noul(Number.NaN))).toBeNull()
    expect(noulOf(score(1))).toBeNull()
  })

  it('reads a champion only when all seven came back, its confidence averaged', () => {
    const answers = { e99_cc: score(2, 1), e99_ccReducible: score(2, 0.8), e99_heal: score(0, 0.5), e99_healInFight: score(2, 0.8), e99_burst: score(2, 1), e99_autos: score(0, 0.5), e99_tank: score(0, 1) }
    expect(readChampion(99, answers)).toMatchObject({ cc: 1, burst: 1, tank: 0 })
    expect(readChampion(99, answers)!.confidence).toBeCloseTo(0.8)
    expect(readChampion(99, answers)!.heal).toBe(0)
    expect(readChampion(99, { ...answers, e99_tank: undefined as unknown as JevAnswer })).toBeNull()
  })

  it('reads an item\'s facts as the probability of yes', () => {
    const answers = { i3111_antiHeal: noul(0.02), i3111_tenacity: noul(0.97), i3111_antiBurst: noul(0.1), i3111_vsAutos: noul(0.05), i3111_vsTanks: noul(0.01), i3111_kit: score(1) }
    expect(readItem(3111, answers)).toEqual({ antiHeal: 0.02, tenacity: 0.97, antiBurst: 0.1, vsAutos: 0.05, vsTanks: 0.01, kit: 0.5 })
    expect(readItem(3111, { i3111_kit: score(1) })).toBeNull()
  })

  it('reads a support\'s item only once its allies\' facts came back too', () => {
    const answers = { i3107_antiHeal: noul(0.01), i3107_tenacity: noul(0.02), i3107_antiBurst: noul(0.1), i3107_vsAutos: noul(0.01), i3107_vsTanks: noul(0.01), i3107_kit: score(2) }
    expect(readItem(3107, answers, 'UTILITY')).toBeNull()
    expect(readItem(3107, { ...answers, i3107_allyBurst: noul(0.95), i3107_allyCc: noul(0.05) }, 'UTILITY')).toMatchObject({ antiBurst: 0.1, allyBurst: 0.95, allyCc: 0.05 })
    // Elsewhere the allies are not asked about.
    expect(readItem(3107, answers, 'MIDDLE')).not.toHaveProperty('allyBurst')
  })
})

describe('the pick', () => {
  const ahri = { id: 103, name: 'Ahri', classes: ['Mage'], kit: [{ key: 'E', name: 'Charm', description: 'Charms an enemy.' }] }

  const syndra = { id: 134, name: 'Syndra', classes: ['Mage'], kit: [{ key: 'E', name: 'Scatter the Weak', description: 'Stuns enemies.' }] }
  const every = (id: number, part: 'lane' | 'team' | 'enemy', value: (dimension: string) => JevAnswer) =>
    Object.fromEntries(Object.keys(PICK_DIMENSIONS[part]).map(name => [pickQuestion(id, part, name), value(name)]))

  it('asks each candidate only what the draft has someone to judge against, a request a part', () => {
    const requests = pickRequests({ position: 'MIDDLE', opponent: null, allies: [darius], enemies: [lux], candidates: [ahri] })
    expect(requests).toHaveLength(2)
    expect(Object.keys(requests[0]!.questions)).toEqual(['p103_team_frontline', 'p103_team_engage', 'p103_team_damage', 'p103_team_range'])
    expect(Object.keys(requests[1]!.questions)).toEqual(['p103_enemy_crowdControl', 'p103_enemy_burst', 'p103_enemy_range', 'p103_enemy_punish'])
    // Each part's state holds what its questions read, and nothing of the candidates.
    expect(requests[0]!.state).toEqual({ ourRole: 'MIDDLE', ourTeam: { Darius: expect.objectContaining({ classes: 'Fighter, Tank' }) } })
    expect(requests[1]!.state).toEqual({ ourRole: 'MIDDLE', enemyTeam: { Lux: expect.objectContaining({ classes: 'Mage' }) } })
    const lane = pickRequests({ position: 'MIDDLE', opponent: lux, allies: [], enemies: [], candidates: [ahri] })
    expect(lane.map(request => Object.keys(request.questions))).toEqual([['p103_lane_trades', 'p103_lane_spacing', 'p103_lane_allIn']])
    expect(lane[0]!.state).toMatchObject({ laneOpponent: { name: 'Lux' } })
    expect(pickRequests({ position: 'MIDDLE', opponent: lux, allies: [], enemies: [], candidates: [] })).toEqual([])
  })

  it('asks one dimension a question, the candidate in its own question, never beside the others', () => {
    const [request] = pickRequests({ position: 'MIDDLE', opponent: lux, allies: [], enemies: [], candidates: [ahri, syndra] })
    expect(Object.keys(request!.questions)).toHaveLength(6)
    expect(instructionsOf(request!.questions.p103_lane_trades)).toEqual({
      question: expect.stringContaining('`candidate`'),
      candidate: { name: 'Ahri', classes: 'Mage', abilities: { 'E — Charm': 'Charms an enemy.' } },
    })
    expect(JSON.stringify(request!.questions.p103_lane_allIn)).not.toContain('Syndra')
    expect(JSON.stringify(request!.state)).not.toMatch(/Ahri|Syndra/)
    for (const part of PICK_PARTS) {
      for (const dimension of Object.values(PICK_DIMENSIONS[part])) expect(dimension.levels).toHaveLength(3)
    }
  })

  it('weighs each part\'s dimensions to a whole, as much in the pick as the single question was', () => {
    for (const part of PICK_PARTS) {
      expect(Object.values(PICK_DIMENSIONS[part]).reduce((sum, dimension) => sum + dimension.weight, 0)).toBeCloseTo(1)
    }
  })

  it('reads a part as its dimensions\' weighted mean, null where nothing was asked', () => {
    expect(readPick(103, { ...every(103, 'lane', () => score(2, 1)), ...every(103, 'enemy', () => score(0, 1)) })).toEqual({ lane: 1, team: null, enemy: 0, confidence: 1 })
    // Wins the trades and the all-in, loses the spacing: the lane reads by the dimensions' weights.
    const { trades, spacing, allIn } = PICK_DIMENSIONS.lane
    const lane = every(103, 'lane', name => score(name === 'spacing' ? 0 : 2, 0.5))
    expect(readPick(103, lane)!.lane).toBeCloseTo((trades.weight + allIn.weight) / (trades.weight + spacing.weight + allIn.weight))
    expect(readPick(103, lane)!.confidence).toBeCloseTo(0.5)
    // A dimension that did not come back gives its weight to the others of its part.
    const { p103_lane_spacing: _, ...without } = lane
    expect(readPick(103, without)!.lane).toBe(1)
    expect(readPick(103, {})).toBeNull()
  })
})
