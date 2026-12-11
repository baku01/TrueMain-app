#!/usr/bin/env node
/**
 * Re-measures the constants the app reads Jev's answers through, with real,
 * paid Jev calls asked exactly as the app asks them: the request builders are
 * the app's own (`app/app/utils/jev-read*.ts`, `jev-batches.ts`), loaded
 * through Node's type stripping, so a change to a question is measured as it
 * ships.
 *
 *   cd desktop/app && node ../tools/jev-calibrate.mjs [options]
 *
 * Node 24 or later (type stripping, `module.registerHooks`). A rerun on the
 * same cache and seed reproduces every figure without a paid call.
 *
 *   --cache DIR       where raw answers and fetched game data are kept
 *                     (default: $TMPDIR/truemain-jev-calibrate); a rerun
 *                     asks only what is not there, and pays only for that
 *   --budget N        stop before paid input tokens pass N (default 5000000,
 *                     about $0.21 at $0.042 per million)
 *   --only LIST       phases to run, comma-separated: champions, lane, picks
 *                     (default: all three)
 *   --teams N         teams drawn for `USUAL` (default 20000)
 *   --matchups N      lane matchups read for `DEVIATE.lane` (default 60)
 *   --boards N        champion-select boards read for the pick weights (default 40)
 *   --candidates N    candidates per board (default 4)
 *   --seed N          the draws' seed (default 1)
 *   --concurrency N   requests out at once (default 4)
 *
 * The key is the one the desktop app keeps (`src-tauri/src/jev.rs`):
 * `~/Library/Application Support/gg.truemain.desktop/jev-key`, or the file
 * named by JEV_KEY_FILE. It is read, sent as the bearer and nothing else:
 * never printed, logged nor written.
 *
 * The phases:
 *
 * - champions → `USUAL`, `USUAL_AUTOS` (`utils/jev-needs.ts`). Every champion
 *   of the patch read once (`enemyRequest`, the English Data Dragon kit cut
 *   as `useChampionTexts` cuts it, 420 characters an ability), then teams
 *   drawn one champion per lane, each lane's champion in proportion to its
 *   Emerald+ games there (lolalytics' tier list, the source the app reads;
 *   Meraki's play rates where it fails): a team's usual sum is the median, a
 *   need full at the 97th percentile — `usual` the median, `more` p97 − median,
 *   the method of the first measure (commit 42dfc56a, 16.22). The basic-attack
 *   share is weighed by damage in the app (Blitz's damage per game); these
 *   draws weigh the five alike.
 * - lane → `DEVIATE.lane.margin` (`utils/jev-recommend.ts`). Summoner-spell
 *   pairs read against lane opponents (`laneRequest`); the margin is set so
 *   that as many option pairs pass it, at the same confidence bar, as passed
 *   the old margin through the old scaling (`scoreOf` pulled each value toward
 *   the middle by its confidence) on the same answers.
 * - picks → each pick part's dimension weights (`PICK_DIMENSIONS`,
 *   `utils/jev-read-pick.ts`). Boards drawn as champion select has them (an
 *   opponent, allies, enemies, candidates of the lane), asked both the split
 *   dimensions and the single mixed question each part used to be; each part's
 *   fit is the weighting on the simplex (steps of 0.05) whose weighted mean of
 *   the dimensions correlates best with the mixed answer — the old judgment's
 *   ranking, each dimension's own level aside (least squares reported beside
 *   it) — and what ships is halfway from equal weights to that fit.
 *
 * Writes `report.json` in the cache directory and prints the summary.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const here = dirname(fileURLToPath(import.meta.url))
const APP = resolve(here, '../app/app')
const ROOTS = { '~/': APP, '#shared/': resolve(here, '../../web/shared'), '#common/': resolve(here, '../../web/layers/common/app') }

// The app's `~/` imports, as Nuxt resolves them, for the modules loaded below.
registerHooks({
  resolve(specifier, context, next) {
    for (const [prefix, root] of Object.entries(ROOTS)) {
      if (!specifier.startsWith(prefix)) continue
      const base = join(root, specifier.slice(prefix.length))
      const file = [base, `${base}.ts`, join(base, 'index.ts')].find(path => existsSync(path) && statSync(path).isFile())
      return next(pathToFileURL(file ?? base).href, context)
    }
    return next(specifier, context)
  },
})

const { values: args } = parseArgs({
  options: {
    cache: { type: 'string', default: join(tmpdir(), 'truemain-jev-calibrate') },
    budget: { type: 'string', default: '5000000' },
    only: { type: 'string', default: 'champions,lane,picks' },
    teams: { type: 'string', default: '20000' },
    matchups: { type: 'string', default: '60' },
    boards: { type: 'string', default: '40' },
    candidates: { type: 'string', default: '4' },
    seed: { type: 'string', default: '1' },
    concurrency: { type: 'string', default: '4' },
  },
})
const BUDGET = Number(args.budget)
const PHASES = new Set(args.only.split(',').map(phase => phase.trim()))
const CACHE = resolve(args.cache)
mkdirSync(join(CACHE, 'answers'), { recursive: true })
mkdirSync(join(CACHE, 'data'), { recursive: true })

// The app's reads, from the modules they live in (`utils/jev-read.ts` and its siblings), as one.
const read = Object.assign({}, ...await Promise.all(['jev-read', 'jev-batches', 'jev-read-champions', 'jev-read-lane']
  .map(name => import(pathToFileURL(join(APP, `utils/${name}.ts`)).href))))
const pick = await import(pathToFileURL(join(APP, 'utils/jev-read-pick.ts')).href)
const { JEV_MODEL } = await import(pathToFileURL(join(APP, 'utils/jev.ts')).href)
const { subclassOf } = await import(pathToFileURL(join(APP, 'utils/jev-classes.ts')).href)

// ---------------------------------------------------------------- the calls

const KEY_FILE = process.env.JEV_KEY_FILE || join(homedir(), 'Library/Application Support/gg.truemain.desktop/jev-key')
let key = null
const keyOf = () => (key ??= readFileSync(KEY_FILE, 'utf8').trim())

const spent = { input: 0, calls: 0, cached: 0, cachedInput: 0, models: new Set(), sizes: [] }
const hashOf = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32)
const pause = ms => new Promise(done => setTimeout(done, ms))

class BudgetSpent extends Error {}

/** One request, from the cache when it was asked before; else paid, with 429/529 retried after `retry-after` or a backoff. */
async function ask(request) {
  const body = { model: JEV_MODEL, state: request.state, questions: request.questions }
  const file = join(CACHE, 'answers', `${hashOf(body)}.json`)
  if (existsSync(file)) {
    const kept = JSON.parse(readFileSync(file, 'utf8'))
    spent.cached++
    spent.cachedInput += kept.usage?.input_tokens ?? 0
    spent.models.add(kept.model)
    spent.sizes.push({ chars: JSON.stringify(body).length, questions: Object.keys(body.questions).length, tokens: kept.usage?.input_tokens })
    return kept
  }
  const estimate = read.tokensOf(body) + read.QUESTION_TOKENS * Object.keys(body.questions).length
  if (spent.input + estimate > BUDGET) throw new BudgetSpent(`budget: ${spent.input} tokens spent, this request ~${estimate} more would pass ${BUDGET}`)
  for (let attempt = 1; ; attempt++) {
    let response
    try {
      response = await fetch('https://api.typesafe.ai/v1/systemone', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${keyOf()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    }
    catch (error) {
      if (attempt > 4) throw new Error(`Jev unreachable: ${error.cause?.code ?? error.message}`, { cause: error })
      await pause(2000 * attempt)
      continue
    }
    if (response.status === 429 || response.status === 529) {
      const after = Number(response.headers.get('retry-after'))
      if (attempt > 6) throw new Error(`Jev answered ${response.status} ${attempt} times`)
      await pause(Number.isFinite(after) && after > 0 ? after * 1000 : 1000 * 2 ** attempt * (0.7 + 0.6 * Math.random()))
      continue
    }
    const text = await response.text()
    if (!response.ok) throw new Error(`Jev answered ${response.status}: ${text.slice(0, 300)}`)
    const answer = JSON.parse(text)
    spent.calls++
    spent.input += answer.usage?.input_tokens ?? 0
    spent.models.add(answer.model)
    spent.sizes.push({ chars: JSON.stringify(body).length, questions: Object.keys(body.questions).length, tokens: answer.usage?.input_tokens })
    writeFileSync(file, JSON.stringify(answer))
    if (spent.calls % 10 === 0) console.log(`  … ${spent.calls} paid calls, ${spent.input.toLocaleString('en')} input tokens`)
    return answer
  }
}

/** Every request asked, `concurrency` at a time: each one's answers, in order. */
async function askEach(requests) {
  const out = Array.from({ length: requests.length })
  let next = 0
  const worker = async () => {
    while (next < requests.length) {
      const at = next++
      out[at] = (await ask(requests[at])).answers
    }
  }
  await Promise.all(Array.from({ length: Number(args.concurrency) }, worker))
  return out
}

/** Every request asked (`askEach`), the answers merged: for requests whose question names do not repeat. */
const askAll = async requests => Object.assign({}, ...await askEach(requests))

// ---------------------------------------------------------------- the game's data

async function cached(name, url) {
  const file = join(CACHE, 'data', name)
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  const data = await response.json()
  writeFileSync(file, JSON.stringify(data))
  return data
}

const DDRAGON = 'https://ddragon.leagueoflegends.com/cdn'
const patch = (await cached('versions.json', 'https://ddragon.leagueoflegends.com/api/versions.json'))[0]
const list = (await cached(`champion-${patch}.json`, `${DDRAGON}/${patch}/data/en_US/champion.json`)).data
const summoners = (await cached(`summoner-${patch}.json`, `${DDRAGON}/${patch}/data/en_US/summoner.json`)).data
const runeTrees = await cached(`runesReforged-${patch}.json`, `${DDRAGON}/${patch}/data/en_US/runesReforged.json`)

// `plainAbility` (utils/jev-build.ts), whose module pulls in the whole build pipeline.
const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)
const plainAbility = (text, max) => cut((text ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(), max)

const details = new Map()
async function detailOf(alias) {
  if (!details.has(alias)) details.set(alias, (await cached(`champion-${patch}-${alias}.json`, `${DDRAGON}/${patch}/data/en_US/champion/${alias}.json`)).data[alias])
  return details.get(alias)
}

/** A champion as `useChampionTexts().textOf(id, chars)` gives it: Q, W, E, R then the passive, each cut to `chars`. */
async function textOf(id, chars = 420) {
  const entry = Object.values(list).find(champion => Number(champion.key) === id)
  const detail = await detailOf(entry.id)
  const kit = detail.spells.slice(0, 4).map((spell, index) => ({ key: 'QWER'[index], name: spell.name, description: plainAbility(spell.description, chars) }))
  if (detail.passive) kit.push({ key: 'P', name: detail.passive.name, description: plainAbility(detail.passive.description, chars) })
  return { id, name: detail.name, classes: entry.tags ?? [], kit }
}

const ids = Object.values(list).map(champion => Number(champion.key)).sort((a, b) => a - b)
const nameOf = id => Object.values(list).find(champion => Number(champion.key) === id)?.name ?? String(id)

/** Each lane's champions with their Emerald+ games: lolalytics' tier list, else Meraki's play rates. */
async function laneWeights() {
  const lanes = { TOP: 'top', JUNGLE: 'jungle', MIDDLE: 'middle', BOTTOM: 'bottom', UTILITY: 'support' }
  try {
    const tier = await cached('lolalytics-tier-emerald_plus.json', 'https://a1.lolalytics.com/mega/?ep=tier&lane=all&region=all&tier=emerald_plus')
    const out = Object.fromEntries(Object.keys(lanes).map(lane => [lane, new Map()]))
    for (const group of Object.values(tier.tier)) {
      for (const [lane, position] of Object.entries(lanes)) {
        for (const [cid, row] of Object.entries(group.lane?.[position]?.cid ?? {})) out[lane].set(Number(cid), (out[lane].get(Number(cid)) ?? 0) + row.games)
      }
    }
    return { source: `lolalytics tier list, Emerald+, ${tier.analysed} games`, lanes: out }
  }
  catch {
    const rates = (await cached('meraki-championrates.json', 'https://cdn.merakianalytics.com/riot/lol/resources/latest/en-US/championrates.json')).data
    const out = Object.fromEntries(Object.keys(lanes).map(lane => [lane, new Map()]))
    for (const [cid, row] of Object.entries(rates)) for (const lane of Object.keys(lanes)) if (row[lane]?.playRate > 0) out[lane].set(Number(cid), row[lane].playRate)
    return { source: 'Meraki championrates.json play rates', lanes: out }
  }
}

// ---------------------------------------------------------------- arithmetic

/** A seeded generator (mulberry32): the same draws on every rerun, so the cache answers them. */
function random(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6D2B79F5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
/** Each phase draws from its own generator, started anew from the seed: a phase run alone draws what it draws among the others. */
let rand = random(Number(args.seed))
const reseed = () => void (rand = random(Number(args.seed)))
function draw(weights, exclude = new Set()) {
  const entries = [...weights].filter(([id]) => !exclude.has(id))
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0)
  let at = rand() * total
  for (const [id, weight] of entries) if ((at -= weight) <= 0) return id
  return entries.at(-1)[0]
}
const quantile = (values, q) => {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (sorted.length - 1) * q
  const low = Math.floor(at)
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low)
}
const mean = values => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)
const sd = (values) => {
  const m = mean(values)
  return Math.sqrt(mean(values.map(value => (value - m) ** 2)))
}
const round = (value, step) => Math.round(value / step) * step
const fixed = (value, digits = 3) => Number(value.toFixed(digits))

/** The scaling every constant was measured through before 2026-12-11: the value pulled toward the middle by its confidence. */
function oldScoreOf(answer) {
  const fresh = read.scoreOf(answer)
  if (!fresh) return null
  const trust = 0.4 + 0.6 * Math.min(1, Math.max(0, answer.confidence))
  return { value: 0.5 + (fresh.value - 0.5) * trust, confidence: answer.confidence }
}

// ---------------------------------------------------------------- the phases

const report = { date: new Date().toISOString().slice(0, 10), pinned: JEV_MODEL, patch, budget: BUDGET }

async function champions() {
  console.log(`champions: reading ${ids.length} kits (patch ${patch})`)
  const texts = await Promise.all(ids.map(id => textOf(id)))
  const requests = []
  for (let at = 0; at < texts.length; at += 5) requests.push(...read.batches(read.enemyRequest(texts.slice(at, at + 5))))
  const answers = await askAll(requests)
  const reads = new Map()
  const old = new Map()
  for (const id of ids) {
    const fresh = read.readChampion(id, answers)
    if (fresh) reads.set(id, fresh)
    const facts = ['cc', 'ccReducible', 'heal', 'healInFight', 'burst', 'autos', 'tank'].map(fact => [fact, oldScoreOf(answers[`e${id}_${fact}`])?.value])
    if (facts.every(([, value]) => value !== undefined)) old.set(id, Object.fromEntries(facts))
  }
  const { source, lanes } = await laneWeights()
  const teams = Number(args.teams)
  const sums = { new: { cc: [], heal: [], burst: [], tank: [], autos: [] }, old: { cc: [], heal: [], burst: [], tank: [], autos: [] } }
  let drawn = 0
  for (let tries = 0; drawn < teams && tries < teams * 3; tries++) {
    const team = []
    for (const lane of Object.keys(lanes)) {
      const weights = new Map([...lanes[lane]].filter(([id]) => reads.has(id)))
      team.push(draw(weights, new Set(team)))
    }
    if (new Set(team).size < 5) continue
    drawn++
    for (const [scale, from] of [['new', reads], ['old', old]]) {
      const members = team.map(id => from.get(id))
      for (const fact of ['cc', 'heal', 'burst', 'tank']) sums[scale][fact].push(members.reduce((sum, member) => sum + member[fact], 0))
      sums[scale].autos.push(mean(members.map(member => member.autos)))
    }
  }
  const measure = (values, step) => {
    const median = quantile(values, 0.5)
    const p97 = quantile(values, 0.97)
    return { usual: fixed(round(median, step), 2), more: fixed(round(p97 - median, step), 2), median: fixed(median), p97: fixed(p97), p90: fixed(quantile(values, 0.9)) }
  }
  report.champions = {
    read: reads.size,
    of: ids.length,
    teams: drawn,
    lanes: source,
    usual: Object.fromEntries(['cc', 'heal', 'burst', 'tank'].map(fact => [fact, measure(sums.new[fact], 0.05)])),
    autos: measure(sums.new.autos, 0.01),
    // The same answers through the old scaling: what the scaling alone moves.
    oldScaling: {
      usual: Object.fromEntries(['cc', 'heal', 'burst', 'tank'].map(fact => [fact, measure(sums.old[fact], 0.05)])),
      autos: measure(sums.old.autos, 0.01),
    },
    confidence: fixed(mean([...reads.values()].map(entry => entry.confidence))),
    perChampion: Object.fromEntries([...reads].map(([id, entry]) => [nameOf(id), Object.fromEntries(Object.entries(entry).map(([fact, value]) => [fact, fixed(value, 2)]))])),
  }
}

const SPELL_SETS = {
  TOP: [['Flash', 'Teleport'], ['Flash', 'Ignite'], ['Flash', 'Ghost'], ['Ghost', 'Teleport'], ['Flash', 'Exhaust']],
  JUNGLE: [['Smite', 'Flash'], ['Smite', 'Ghost'], ['Smite', 'Ignite'], ['Smite', 'Exhaust']],
  MIDDLE: [['Flash', 'Ignite'], ['Flash', 'Teleport'], ['Flash', 'Barrier'], ['Flash', 'Cleanse'], ['Flash', 'Exhaust']],
  BOTTOM: [['Flash', 'Heal'], ['Flash', 'Barrier'], ['Flash', 'Cleanse'], ['Flash', 'Ghost'], ['Flash', 'Exhaust']],
  UTILITY: [['Flash', 'Ignite'], ['Flash', 'Exhaust'], ['Flash', 'Heal'], ['Flash', 'Barrier']],
}

/** Rune pages a lane plays (keystone, secondary tree), each tree's usual minor runes: options to read, not a measure of what is played. */
const RUNE_PAGES = {
  TOP: [['Conqueror', 'Resolve'], ['Grasp of the Undying', 'Precision'], ['Press the Attack', 'Resolve'], ['Fleet Footwork', 'Resolve'], ['Aftershock', 'Precision']],
  JUNGLE: [['Conqueror', 'Domination'], ['Dark Harvest', 'Precision'], ['Electrocute', 'Precision'], ['Lethal Tempo', 'Domination'], ['Aftershock', 'Domination']],
  MIDDLE: [['Electrocute', 'Sorcery'], ['Arcane Comet', 'Inspiration'], ['Conqueror', 'Resolve'], ['Summon Aery', 'Inspiration'], ['First Strike', 'Sorcery']],
  BOTTOM: [['Lethal Tempo', 'Resolve'], ['Press the Attack', 'Inspiration'], ['Fleet Footwork', 'Inspiration'], ['Conqueror', 'Domination'], ['Hail of Blades', 'Precision']],
  UTILITY: [['Summon Aery', 'Resolve'], ['Guardian', 'Inspiration'], ['Aftershock', 'Inspiration'], ['Glacial Augment', 'Resolve'], ['Electrocute', 'Sorcery']],
}
const MINOR = {
  Precision: { primary: ['Triumph', 'Legend: Alacrity', 'Last Stand'], secondary: ['Triumph', 'Legend: Alacrity'] },
  Domination: { primary: ['Taste of Blood', 'Grisly Mementos', 'Treasure Hunter'], secondary: ['Taste of Blood', 'Treasure Hunter'] },
  Sorcery: { primary: ['Manaflow Band', 'Transcendence', 'Gathering Storm'], secondary: ['Manaflow Band', 'Transcendence'] },
  Resolve: { primary: ['Demolish', 'Second Wind', 'Overgrowth'], secondary: ['Second Wind', 'Overgrowth'] },
  Inspiration: { primary: ['Magical Footwear', 'Biscuit Delivery', 'Cosmic Insight'], secondary: ['Biscuit Delivery', 'Cosmic Insight'] },
}
/** A page as `useJevBuild` words it: each of its six runes `Name: short description`, joined by ` | `. */
function pageText([keystone, secondary]) {
  const perks = runeTrees.flatMap(tree => tree.slots.flatMap(slot => slot.runes.map(rune => ({ ...rune, tree: tree.name }))))
  const perk = name => perks.find(rune => rune.name === name)
  const primary = perk(keystone).tree
  return [keystone, ...MINOR[primary].primary, ...MINOR[secondary].secondary].map(name => `${name}: ${plainAbility(perk(name)?.shortDesc, 220)}`).join(' | ')
}

async function lane() {
  const { lanes } = await laneWeights()
  const spell = name => Object.values(summoners).find(entry => entry.name === name)
  const positions = Object.keys(SPELL_SETS)
  const count = Number(args.matchups)
  const boards = []
  for (let at = 0; at < count; at++) {
    const position = positions[at % positions.length]
    const ours = draw(lanes[position])
    const theirs = draw(lanes[position], new Set([ours]))
    boards.push({ position, ours, theirs })
  }
  console.log(`lane: ${count} matchups, ${boards.reduce((sum, board) => sum + SPELL_SETS[board.position].length, 0)} spell pairs, ${boards.reduce((sum, board) => sum + RUNE_PAGES[board.position].length, 0)} rune pages`)
  for (const board of boards) {
    const champion = await textOf(board.ours)
    const spells = SPELL_SETS[board.position].map((pair, index) => ({ key: `o${index}`, text: pair.map(name => `${name}: ${plainAbility(spell(name)?.description, 200)}`).join(' | ') }))
    const opponent = await textOf(board.theirs)
    const subclass = subclassOf(champion, board.position)
    // Spells and runes apart: each question reads the state and itself alone, and the spells' answers stay cached.
    board.request = read.laneRequest({ champion, position: board.position, subclass, opponent, runePages: [], spells, starters: [] })
    board.runes = read.laneRequest({ champion, position: board.position, subclass, opponent, runePages: RUNE_PAGES[board.position].map((page, index) => ({ key: `o${index}`, text: pageText(page) })), spells: [], starters: [] })
  }
  // The same question names (`s_o0`, `r_o0`, `bootsTiming`) come back for every matchup: kept request by request.
  const replies = await askEach(boards.flatMap(board => [board.request, board.runes]))
  const byBoard = boards.map((_, index) => ({ spells: replies[2 * index], runes: replies[2 * index + 1] }))
  const pairs = []
  const confidences = { s: [], r: [] }
  for (const asked of byBoard) {
    for (const [kind, from] of [['s', asked.spells], ['r', asked.runes]]) {
      const options = Object.keys(from).filter(name => name.startsWith(`${kind}_`)).map(name => ({ fresh: read.scoreOf(from[name]), old: oldScoreOf(from[name]) })).filter(option => option.fresh)
      confidences[kind].push(...options.map(option => option.fresh.confidence))
      for (const mine of options) for (const theirs of options) if (mine !== theirs) pairs.push({ kind, confidence: mine.fresh.confidence, fresh: mine.fresh.value - theirs.fresh.value, old: mine.old.value - theirs.old.value })
    }
  }
  const bar = 0.7
  const eligible = pairs.filter(pair => pair.confidence >= bar)
  const passedOld = eligible.filter(pair => pair.old >= 0.3).length
  const sorted = eligible.map(pair => pair.fresh).sort((a, b) => b - a)
  const margin = passedOld ? sorted[passedOld - 1] : null
  report.lane = {
    matchups: boards.length,
    pairs: pairs.length,
    eligible: eligible.length,
    passedOld,
    share: fixed(passedOld / Math.max(1, eligible.length)),
    margin: margin === null ? null : fixed(margin),
    rounded: margin === null ? null : fixed(round(margin, 0.05), 2),
    confidence: { spells: fixed(mean(confidences.s)), runes: fixed(mean(confidences.r)), spellsAtBar: confidences.s.filter(value => value >= bar).length, runesAtBar: confidences.r.filter(value => value >= bar).length, answers: confidences.s.length + confidences.r.length },
    // Where no pair at the bar passed: how the old scaling shrank a difference there (least squares through 0, old on new), the old margin unshrunk by it.
    atBar: (() => {
      const slope = eligible.reduce((sum, pair) => sum + pair.old * pair.fresh, 0) / Math.max(1e-9, eligible.reduce((sum, pair) => sum + pair.fresh ** 2, 0))
      return { slope: fixed(slope), margin: fixed(0.3 / slope), widestFresh: fixed(Math.max(...eligible.map(pair => pair.fresh))), widestOld: fixed(Math.max(...eligible.map(pair => pair.old))) }
    })(),
    // Every pair, whatever its confidence: what the old scaling's pull alone made of the margin.
    unfiltered: (() => {
      const passed = pairs.filter(pair => pair.old >= 0.3).length
      const all = pairs.map(pair => pair.fresh).sort((a, b) => b - a)
      return { passed, margin: passed ? fixed(all[passed - 1]) : null }
    })(),
  }
}

/** The single question each part was before the split (git: jev-read-pick.ts at eac7673b), candidates in the state. */
const MIXED = {
  lane: { ask: name => `How does candidates["${name}"] fare laning against laneOpponent?`, levels: ['laneOpponent wins the lane: its kit punishes this champion in lane', 'An even lane: neither kit has the edge', 'This champion wins the lane: its kit punishes laneOpponent'] },
  team: { ask: name => `How well does candidates["${name}"] complete ourTeam?`, levels: ['Doubles what ourTeam already has and leaves its gaps open', 'Fits ourTeam without filling a gap', 'Gives ourTeam what it lacks: a frontline, engage, the other damage type, or the range it misses'] },
  enemy: { ask: name => `How does candidates["${name}"] fare against enemyTeam as a whole?`, levels: ['enemyTeam shuts it down: its crowd control, burst or range beats this champion', 'Neither side has the edge', 'This champion punishes what enemyTeam relies on'] },
}
function mixedRequest(input) {
  const questions = {}
  for (const candidate of input.candidates) for (const [part, scale] of Object.entries(MIXED)) questions[`m${candidate.id}_${part}`] = { type: 'score', instructions: scale.ask(candidate.name), criteria: scale.levels }
  return {
    state: {
      ourRole: input.position,
      laneOpponent: { name: input.opponent.name, ...read.kitOf(input.opponent) },
      ourTeam: Object.fromEntries(input.allies.map(ally => [ally.name, read.kitOf(ally)])),
      enemyTeam: Object.fromEntries(input.enemies.map(enemy => [enemy.name, read.kitOf(enemy)])),
      candidates: Object.fromEntries(input.candidates.map(candidate => [candidate.name, read.kitOf(candidate)])),
    },
    questions,
  }
}

/** Every weighting of `count` dimensions on the simplex, in steps of `step`. */
function simplex(count, step = 0.05) {
  const units = Math.round(1 / step)
  const out = []
  const walk = (left, prefix) => {
    if (prefix.length === count - 1) return void out.push([...prefix, left].map(unit => unit / units))
    for (let unit = 0; unit <= left; unit++) walk(left - unit, [...prefix, unit])
  }
  walk(units, [])
  return out
}

async function picks() {
  const { lanes } = await laneWeights()
  const positions = Object.keys(lanes)
  const count = Number(args.boards)
  const per = Number(args.candidates)
  const rows = { lane: [], team: [], enemy: [] }
  const confidence = { mixed: [], split: [] }
  let boardsRead = 0
  console.log(`picks: ${count} boards × ${per} candidates`)
  for (let at = 0; at < count; at++) {
    const position = positions[at % positions.length]
    const opponentId = draw(lanes[position])
    const others = positions.filter(other => other !== position)
    const taken = new Set([opponentId])
    const allyIds = others.slice(0, 1 + Math.floor(rand() * 4)).map((other) => {
      const id = draw(lanes[other], taken)
      taken.add(id)
      return id
    })
    const enemyIds = others.slice(0, 1 + Math.floor(rand() * 4)).map((other) => {
      const id = draw(lanes[other], taken)
      taken.add(id)
      return id
    })
    const candidateIds = Array.from({ length: per }, () => {
      const id = draw(lanes[position], taken)
      taken.add(id)
      return id
    })
    const input = {
      position,
      opponent: await textOf(opponentId, 360),
      allies: await Promise.all(allyIds.map(id => textOf(id, 260))),
      enemies: await Promise.all(enemyIds.map(id => textOf(id, 260))),
      candidates: await Promise.all(candidateIds.map(id => textOf(id, 320))),
    }
    let answers
    try {
      answers = await askAll([...pick.pickRequests(input).flatMap(request => read.batches(request)), ...read.batches(mixedRequest(input))])
    }
    catch (error) {
      if (error instanceof BudgetSpent) {
        console.log(`  ${error.message}: stopping the picks at ${boardsRead} boards`)
        break
      }
      throw error
    }
    boardsRead++
    for (const id of candidateIds) {
      for (const part of pick.PICK_PARTS) {
        const mixed = read.scoreOf(answers[`m${id}_${part}`])
        const dims = Object.keys(pick.PICK_DIMENSIONS[part]).map(name => read.scoreOf(answers[pick.pickQuestion(id, part, name)]))
        if (!mixed || dims.some(dim => !dim)) continue
        rows[part].push({ y: mixed.value, x: dims.map(dim => dim.value), c: dims.map(dim => dim.confidence), old: oldScoreOf(answers[`m${id}_${part}`]).value })
        confidence.mixed.push(mixed.confidence)
        confidence.split.push(...dims.map(dim => dim.confidence))
      }
    }
  }
  report.picks = { boards: boardsRead, candidates: per, confidence: { mixed: fixed(mean(confidence.mixed)), split: fixed(mean(confidence.split)) }, parts: {} }
  for (const part of pick.PICK_PARTS) {
    const names = Object.keys(pick.PICK_DIMENSIONS[part])
    const data = rows[part]
    if (!data.length) continue
    const ys = data.map(row => row.y)
    const combine = weights => data.map(row => row.x.reduce((sum, value, index) => sum + weights[index] * value, 0))
    const correlationOf = (xs) => {
      const mx = mean(xs)
      const my = mean(ys)
      return mean(ys.map((y, index) => (y - my) * (xs[index] - mx))) / (sd(ys) * sd(xs) || 1)
    }
    const error = weights => mean(combine(weights).map((value, index) => (ys[index] - value) ** 2))
    // Ranked as the mixed question ranked the candidates: the correlation, blind to each dimension's own level
    // (frontline reads low on most boards, as most teams have one), not the squared error, which pays for it.
    const grid = simplex(names.length)
    const best = grid.reduce((winner, weights) => {
      const value = correlationOf(combine(weights))
      return value > winner.correlation ? { weights, correlation: value } : winner
    }, { weights: null, correlation: -Infinity })
    const leastSquares = grid.reduce((winner, weights) => {
      const value = error(weights)
      return value < winner.error ? { weights, error: value } : winner
    }, { weights: null, error: Infinity })
    const equal = names.map(() => 1 / names.length)
    const combined = combine(best.weights)
    // What ships: halfway from equal weights to the fit, in steps of 0.05 summing to 1 — a few hundred answers against a
    // target Jev answered at a confidence near 0.1 do not carry a corner of the simplex (a dimension at 0 or 0.05).
    const shipped = best.weights.map((weight, index) => round((weight + equal[index]) / 2, 0.05))
    const off = 1 - shipped.reduce((sum, weight) => sum + weight, 0)
    shipped[shipped.indexOf(Math.max(...shipped))] += off
    report.picks.parts[part] = {
      rows: data.length,
      shipped: Object.fromEntries(names.map((name, index) => [name, fixed(shipped[index], 2)])),
      shippedCorrelation: fixed(correlationOf(combine(shipped))),
      weights: Object.fromEntries(names.map((name, index) => [name, fixed(best.weights[index], 2)])),
      correlation: fixed(best.correlation),
      equalCorrelation: fixed(correlationOf(combine(equal))),
      leastSquares: { weights: Object.fromEntries(names.map((name, index) => [name, fixed(leastSquares.weights[index], 2)])), rmse: fixed(Math.sqrt(leastSquares.error)), equalRmse: fixed(Math.sqrt(error(equal))) },
      // How far the part's values spread among candidates: the old mixed answer through the old scaling, against the split read now.
      spread: { old: fixed(sd(data.map(row => row.old))), split: fixed(sd(combined)) },
      mean: { mixed: fixed(mean(ys)), split: fixed(mean(combined)) },
      dimensions: Object.fromEntries(names.map((name, index) => {
        const xs = data.map(row => row.x[index])
        const r = mean(ys.map((y, at) => (y - mean(ys)) * (xs[at] - mean(xs)))) / (sd(ys) * sd(xs) || 1)
        return [name, { confidence: fixed(mean(data.map(row => row.c[index]))), correlation: fixed(r), mean: fixed(mean(xs)), spread: fixed(sd(xs)) }]
      })),
    }
  }
}

/**
 * How the requests' sizes came to their `usage.input_tokens`: tokens ≈ chars / a + b × questions,
 * by least squares — what `CHARS_PER_TOKEN` and `QUESTION_TOKENS` (`jev-batches.ts`) estimate.
 */
function sizesOf(sizes) {
  const rows = sizes.filter(size => Number.isFinite(size.tokens))
  if (rows.length < 3) return null
  const [sxx, sxq, sqq, sxy, sqy] = rows.reduce((sum, { chars, questions, tokens }) => [sum[0] + chars * chars, sum[1] + chars * questions, sum[2] + questions * questions, sum[3] + chars * tokens, sum[4] + questions * tokens], [0, 0, 0, 0, 0])
  const det = sxx * sqq - sxq * sxq
  const perChar = (sxy * sqq - sqy * sxq) / det
  const perQuestion = (sqy * sxx - sxy * sxq) / det
  const worst = Math.max(...rows.map(row => row.tokens / (row.chars / read.CHARS_PER_TOKEN + row.questions * read.QUESTION_TOKENS)))
  return { requests: rows.length, charsPerToken: fixed(1 / perChar, 2), tokensPerQuestion: fixed(perQuestion, 1), worstOfEstimate: fixed(worst) }
}

// ---------------------------------------------------------------- run

try {
  for (const [phase, run] of [['champions', champions], ['lane', lane], ['picks', picks]]) {
    if (!PHASES.has(phase)) continue
    reseed()
    await run()
  }
}
catch (error) {
  console.error(`stopped: ${error.message}`)
  process.exitCode = 1
}
finally {
  report.models = [...spent.models]
  report.sizes = sizesOf(spent.sizes)
  report.tokens = { paid: spent.input, calls: spent.calls, cachedCalls: spent.cached, cachedInput: spent.cachedInput, costUsd: fixed(spent.input * 0.042 / 1e6, 4) }
  const out = { ...report, champions: report.champions && { ...report.champions, perChampion: undefined } }
  writeFileSync(join(CACHE, 'report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(out, null, 2))
}
