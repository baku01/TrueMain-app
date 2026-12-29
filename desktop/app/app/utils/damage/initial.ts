import type { DamageAttacker, DamageTarget } from './types'
import { count } from './champions/rule'
import { after } from './clock'
import { refuse } from './errors'

// Headshot's opportunity window is independent of trap and slow durations.
export const headshotWindow = 1.8
interface Option {
  owner: 'attacker' | 'target'
  key: string
  max: number
  seconds?: number
  en: string
  pt: string
}
function own(key: string, max: number, en: string, pt: string): Option {
  return { owner: 'attacker', key, max, en, pt }
}

function mark(key: string, max: number, seconds: number, en: string, pt: string): Option {
  return { owner: 'target', key, max, seconds, en, pt }
}

const options: Record<number, Option[]> = {
  4: [own('deck', 3, 'Stacked Deck', 'Baralho Marcado')],
  11: [{ ...own('doubleStrike', 3, 'Double Strike stacks', 'Cargas do Golpe Duplo'), seconds: 4 }],
  13: [mark('flux', 1, 4, 'Spell Flux', 'Fluxo de Feitiço')],
  22: [{ ...own('focus', 4, 'Focus', 'Foco'), seconds: 4 }, mark('frost', 1, 2, 'Frost', 'Gelo')],
  24: [{ ...own('relentless', 8, 'Relentless Assault stacks', 'Cargas da passiva'), seconds: 2.5 },
    { ...own('lantern', 2, 'Grandmaster-at-Arms stacks', 'Cargas do R'), seconds: 2.5 }],
  29: [mark('venom', 6, 6, 'Deadly Venom stacks', 'Cargas de Veneno Mortal')],
  31: [own('feastStacks', 1000, 'Feast', 'Banquete')],
  32: [mark('curse', 1, 3, 'Curse', 'Maldição')],
  34: [mark('iced', 1, 3, 'Iced target', 'Alvo congelado')],
  51: [own('headshot', 5, 'Headshot counter', 'Contador de Bem na Mira'),
    mark('trap', 1, headshotWindow, 'Trap mark', 'Marca da armadilha'), mark('net', 1, headshotWindow, 'Net mark', 'Marca da rede')],
  67: [mark('vayne', 2, 3.5, 'Silver Bolts', 'Dardos de Prata')],
  69: [mark('poisoned', 1, 3, 'Poisoned target', 'Alvo envenenado')],
  75: [own('nasusStacks', 100000, 'Siphoning Strike', 'Ataque Sifão')],
  76: [mark('hunted', 1, 4, 'Hunted', 'Caçado')],
  81: [mark('ezreal', 1, 4, 'Essence Flux', 'Fluxo Essencial')],
  85: [own('surge', 4, 'Electrical Surge', 'Surto Elétrico'), mark('marks', 2, 6, 'Storm marks', 'Marcas da Tempestade')],
  91: [mark('wounds', 3, 6, 'Passive wounds', 'Feridas da passiva')],
  92: [{ ...own('runic', 3, 'Runic Blade charges', 'Cargas da Lâmina Rúnica'), seconds: 6 }],
  99: [mark('lux', 1, 6, 'Illumination', 'Iluminação')],
  110: [mark('blight', 3, 6, 'Blight', 'Mácula')],
  113: [mark('freeze', 4, 5, 'Frost stacks', 'Cargas de Congelamento')],
  115: [{ ...own('fuse', 1, 'Short Fuse cooldown', 'Recarga do Pavio Curto'), seconds: 12 }],
  117: [mark('pixAway', 1, 4, 'Pix on enemy', 'Pix no inimigo')],
  120: [{ ...own('rampage', 3, 'Rampage stacks', 'Cargas do Q'), seconds: 8 }],
  131: [{ ...own('moon', 2, 'Moonsilver stacks', 'Cargas da Lâmina de Prata Lunar'), seconds: 5 }],
  134: [own('splinters', 120, 'Splinters', 'Fragmentos')],
  145: [mark('plasma', 4, 4, 'Plasma stacks', 'Cargas de Plasma')],
  150: [mark('hyper', 2, 3.5, 'Hyper stacks', 'Cargas de Hiperativo')],
  161: [mark('research', 2, 7, 'Deconstruction', 'Desconstrução')],
  201: [mark('braum', 3, 4, 'Concussive Blows', 'Golpes Concussivos')],
  234: [mark('ruined', 1, 4, 'Hit by an ability', 'Atingido por habilidade')],
  245: [mark('resonance', 2, 4, 'Resonance stacks', 'Cargas de Ressonância')],
  254: [mark('denting', 2, 4, 'Denting Blows stacks', 'Cargas do W')],
  360: [{ ...own('style', 6, 'Style stacks', 'Cargas de Estilo'), seconds: 6 }],
  412: [own('souls', 100000, 'Souls', 'Almas')],
  429: [mark('spears', 254, 4, 'Rend spears', 'Lanças do Dilacerar')],
  711: [mark('gloom', 1, 6, 'Gloom', 'Melancolia')],
  875: [{ ...own('right', 1, 'Next punch is the right one', 'Próximo soco é o direito'), seconds: 2 }],
  887: [{ ...own('snippy', 4, 'Snip Snip! stacks', 'Cargas do Q'), seconds: 6 }],
  888: [mark('renata', 1, 6, 'Leverage', 'Influência')],
  893: [mark('abjuration', 2, 4, 'Spirit Abjuration stacks', 'Cargas da passiva')],
}

export function initialOptions(id: number): readonly Readonly<Option>[] {
  return options[id] ?? []
}

const until: Record<string, string> = {
  focus: 'focusExpires', marks: 'markUntil', pixAway: 'pixAway', gloom: 'gloom', fuse: 'fuseReady', wounds: 'woundUntil',
  poisoned: 'poisonUntil', relentless: 'kitSpeedUntil', venom: 'toxinUntil',
}

export function initialState(attacker: DamageAttacker, target: DamageTarget) {
  const counters: Record<string, number> = Object.create(null)
  const conditions = { ...attacker.conditions }
  const seen = new Set<string>()
  const id = attacker.championId
  if (id === 115) conditions.shortFuse ??= true
  if (id === 32 && conditions.cursed) counters.initialCurse = 1
  for (const owner of ['attacker', 'target'] as const) {
    const list = owner === 'attacker' ? attacker.initial : target.marks
    if (list == null) continue
    if (!Array.isArray(list)) refuse('stacks')
    for (const effect of list) {
      const option = initialOptions(id).find(e => e.key === effect?.key && e.owner === owner)
      if (!option || seen.has(option.key)) refuse('stacks')
      const { key, seconds, max } = option
      if (key === 'feastStacks' && conditions.feastStacks != null) refuse('stacks')
      seen.add(key)
      const n = count(effect.stacks, seconds ? 1 : 0, max)
      if (seconds != null) {
        const left = effect.remaining
        if (typeof left !== 'number' || left <= 0 || left > seconds) refuse('timing')
        const end = after(0, left)
        if (!end) refuse('timing')
        counters[until[key] ?? key + 'Until'] = end
        if (max > 1) counters[key] = n
        if (key === 'fuse') conditions.shortFuse = true
        if (key === 'curse') {
          delete conditions.cursed
          delete counters.initialCurse
        }
      }
      else {
        if (effect.remaining != null) refuse('timing')
        if (['feastStacks', 'nasusStacks', 'splinters', 'souls'].includes(key)) conditions[key] = n
        else counters[key] = n
      }
    }
  }
  // The catch behind a preset trap mark also makes the target immune to a second one.
  if (counters.trapUntil != null) counters.trapEnds = counters.trapUntil
  // A preset mark may come from a control that is still active at t=0.
  return { counters, conditions, marked: !!target.marks?.length }
}
