import { appendFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import {
  championPrints, itemContents, itemPrints, runeContents, runePrints, spellContents, spellFields, spellPrints,
} from '../app/utils/damage/fingerprint.ts'
import { pins } from '../app/utils/damage/pins.ts'
import { assemble, championEntries, contentEntries } from './damage-patch-report.ts'

/**
 * Compares a patch with what a person reviewed for the damage calculator
 * (`app/utils/damage/reviewed.json`). Run by `.github/workflows/damage-patch.yml`:
 * `node scripts/damage-patch.mjs [--patch reviewed|newest|pbe|16.25] [--accept all|garen,item:3153] [--rules] [--strict] [--out folder]`.
 * It writes `report.md`, `issue.md` (the same, cut to what an issue holds, saying so) and the
 * `reviewed.json` a person may commit. See docs/damage-patch.md.
 */
const { values: options } = parseArgs({
  options: {
    patch: { type: 'string', default: 'reviewed' },
    accept: { type: 'string', default: '' },
    rules: { type: 'boolean', default: false },
    strict: { type: 'boolean', default: false },
    out: { type: 'string', default: 'damage-patch' },
  },
})
const manifest = JSON.parse(await readFile(new URL('../app/utils/damage/reviewed.json', import.meta.url), 'utf8'))
const HOST = 'https://raw.communitydragon.org'
const VERSIONS = 'https://ddragon.leagueoflegends.com/api/versions.json'

async function read(url, attempts = 3) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(120000) })
    if (response.status === 403 || response.status === 404) return null
    if (!response.ok) throw new Error(`${response.status} ${url}`)
    return await response.json()
  }
  catch (error) {
    if (attempts < 2) throw error
    return read(url, attempts - 1)
  }
}

async function need(url) {
  const file = await read(url)
  if (!file) throw new Error(`Missing ${url}`)
  return file
}

async function newest() {
  for (const version of await need(VERSIONS)) {
    const folder = version.split('.').slice(0, 2).join('.')
    const content = await read(`${HOST}/${folder}/content-metadata.json`)
    if (content?.version?.startsWith(`${folder}.`)) return folder
  }
  throw new Error('No published patch')
}

const folder = options.patch === 'reviewed' ? manifest.patch : options.patch === 'newest' ? await newest() : options.patch
if (folder !== 'pbe' && !/^\d+\.\d+$/.test(folder)) throw new Error(`Unknown patch ${folder}`)
if (folder === 'pbe' && (options.accept || options.rules)) throw new Error('The test server only warns. Accept a published patch.')
const root = `${HOST}/${folder}`
const client = `${root}/plugins/rcp-be-lol-game-data/global/default/v1`
const { version: build } = await need(`${root}/content-metadata.json`)
const version = build.split('.').slice(0, 2).join('.')
if (folder !== 'pbe' && version !== folder) throw new Error(`Folder ${folder} holds ${build}`)

/** `{ name, key }` of every print that is not the reviewed one. */
function differences(now, known) {
  return [...new Set([...Object.keys(known), ...Object.keys(now)])]
    .filter(key => now[key] !== known[key])
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map(key => ({ key, state: !(key in now) ? 'gone' : !(key in known) ? 'new' : 'changed' }))
}

function rowOf(bin, script, name) {
  for (const entry of Object.values(bin)) {
    if (entry?.mScriptName?.toLowerCase() !== script.toLowerCase() || !entry.mSpell) continue
    const rows = [...entry.mSpell.DataValues ?? [], ...entry.mSpell.mDataValues ?? []]
    const row = rows.find(row => (row.name ?? row.mName).toLowerCase() === name.toLowerCase())
    if (row) return row.values ?? row.mValues
    if (Array.isArray(entry.mSpell[name])) return entry.mSpell[name]
  }
}

const accepted = structuredClone(manifest)
const tokens = options.accept.split(',').map(token => token.trim().toLowerCase()).filter(Boolean)
const wanted = (...names) => tokens.includes('all') || names.some(name => tokens.includes(name))
let pending = 0
const entries = []

/** Moves what was accepted into the candidate and tells the report which ones. */
function decide(found, now, target, names) {
  return found.map(({ key, state }) => {
    const taken = wanted(...names(key))
    if (!taken) pending++
    else if (key in now) target[key] = now[key]
    else delete target[key]
    return { key, state, accepted: taken }
  })
}

// The "before" side. The folder of the reviewed patch only holds one when another patch is compared with it.
const previous = folder === manifest.patch ? null : `${HOST}/${manifest.patch}`
const older = async path => previous && await read(previous + path)
const files = path => (previous ? `Files: [before](${previous + path}), ` : 'File: ') + `[now](${root + path})`
/** Reviewed prints that the old file no longer has: it was replaced after the review. */
const replaced = (prints, known) => new Set(Object.keys(known).filter(key => prints && prints[key] !== known[key]))

const engine = new URL('../app/utils/damage/', import.meta.url)
const sources = await Promise.all((await readdir(engine, { recursive: true }))
  .filter(name => name.endsWith('.ts')).map(name => readFile(new URL(name, engine), 'utf8')))
const literals = new Set(sources.flatMap(text => [...text.matchAll(/'([\w{}]+)'/g)].map(match => match[1].toLowerCase())))
const ids = new Set(sources.flatMap(text => text.match(/\b\d{4}\b/g) ?? []))

const summary = new Map((await need(`${client}/champion-summary.json`)).map(entry => [entry.id, entry]))
for (const id of Object.keys(manifest.champions)) {
  const champion = summary.get(Number(id))
  if (!champion) throw new Error(`Unknown champion ${id}`)
  const alias = champion.alias.toLowerCase()
  const path = `/game/data/characters/${alias}/${alias}.bin.json`
  const [bin, before] = await Promise.all([need(root + path), older(path)])
  const known = manifest.champions[id]
  const now = championPrints(bin)
  entries.push(...championEntries({
    name: champion.name, before, after: bin, literals, files: files(path),
    differences: decide(differences(now, known), now, accepted.champions[id], key => [alias, `${alias}/${key}`]),
    replaced: replaced(before && championPrints(before), known),
  }))
  for (const [owner, script, name, seconds, use] of pins) {
    if (owner !== Number(id)) continue
    const row = rowOf(bin, script, name)
    const copy = Array.isArray(seconds) ? seconds : Array(5).fill(seconds)
    if (copy.every((value, i) => row?.[i + 1] === value)) continue
    pending++
    entries.push({
      priority: 0,
      title: `${champion.name} · ${use} · \`${script}.${name}\` moved`,
      lines: [
        'Effect: the app refuses the repeated button or the starting mark. It cannot be accepted: correct `pins.ts` and the place it is repeated.',
        `Value: \`${[seconds].flat().join('/')} → ${row?.slice(1, 6).join('/') ?? 'gone'}\``, files(path),
      ],
    })
  }
}

const data = '/plugins/rcp-be-lol-game-data/global/default/v1'
const groups = [
  ['items', '/game/items.cdtb.bin.json', itemPrints, itemContents, `${client}/items.json`],
  ['runes', `${data}/perks.json`, runePrints, runeContents, `${client}/perks.json`],
  ['spells', `${data}/summoner-spells.json`, spellPrints, spellContents, `${client}/summoner-spells.json`],
]
for (const [kind, path, print, contents, named] of groups) {
  const [file, before, list] = await Promise.all([need(root + path), older(path), need(named)])
  const now = print(file)
  if (!Object.keys(now).length) throw new Error(`Nothing read for ${kind}`)
  entries.push(...contentEntries({
    kind, ids, spellFields, files: files(path), after: contents(file), before: before && contents(before),
    names: new Map(list.map(({ id, name }) => [String(id), name])),
    differences: decide(differences(now, manifest[kind]), now, accepted[kind], key => [kind, `${kind.slice(0, -1)}:${key}`]),
    replaced: replaced(before && print(before), manifest[kind]),
  }))
}
const intro = [`Reviewed patch: **${manifest.patch}**. Compared with: **${version}** (\`${build}\`).`, '']
if (!previous) intro.push('There is no earlier file to show: this is the reviewed patch itself, or its files were replaced under the same number.', '')
if (folder === 'pbe') intro.push('This is the test server. Its numbers can still change, and nothing here can be accepted yet.', '')
intro.push(pending ? `**${pending} differences wait for a review.**` : 'Nothing waits for a review.')
if (options.rules) accepted.patch = version

function sorted(value) {
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.keys(value)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map(key => [key, sorted(value[key])]))
}
const { patch, champions, items, runes, spells } = sorted(accepted)
await mkdir(options.out, { recursive: true })
await writeFile(join(options.out, 'reviewed.json'), JSON.stringify({ patch, champions, items, runes, spells }, null, 2) + '\n')
await writeFile(join(options.out, 'report.md'), assemble(intro, entries))
// GitHub refuses an issue over 65536 characters.
await writeFile(join(options.out, 'issue.md'), assemble(intro, entries, 60000))
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `version=${version}\npending=${pending}\n`)
console.log(assemble(intro, entries, 20000))
console.log(`${pending} differences wait for a review.`)
if (options.strict && pending) process.exitCode = 1
