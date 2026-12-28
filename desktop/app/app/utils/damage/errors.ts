import { unwatched } from './wiki'

/** Calculation failures stay local to the affected line and its dependants. */
const reasons: Record<string, [string, string]> = {
  'patch': ['Patch not reviewed', 'Patch não revisado'],
  'patchSeason': ['New season, rules not reviewed yet', 'Temporada nova, regras ainda não revisadas'],
  'patchSources': ['Data of the newest patch not published yet', 'Dados do patch mais novo ainda não publicados'],
  'changed': ['Changed in this patch, review pending', 'Mudou neste patch, revisão pendente'],
  'data': ['Missing patch data', 'Dados do patch ausentes'],
  'ambiguous': ['Ambiguous game data', 'Dados de jogo ambíguos'],
  'formula': ['Unsupported formula', 'Fórmula sem suporte'],
  'rank': ['Invalid ability rank', 'Nível de habilidade inválido'],
  'level': ['Invalid champion level', 'Nível de campeão inválido'],
  'target': ['Invalid target stats', 'Atributos do alvo inválidos'],
  'build': ['Build effects not available', 'Efeitos da build indisponíveis'],
  'mana': ['Invalid starting mana', 'Mana inicial inválida'],
  'stats': ['Missing or invalid stats', 'Atributos ausentes ou inválidos'],
  'champion': ['Champion not reviewed', 'Campeão não revisado'],
  'ability': ['Ability not reviewed', 'Habilidade não revisada'],
  'attack': ['Special basic attack not supported', 'Ataque básico especial sem suporte'],
  'fractionalShots': ['Shot count rounding not verified', 'Arredondamento do número de disparos não verificado'],
  'stacks': ['Set the stack count', 'Informe os acúmulos'],
  'form': ['Choose a form and distance', 'Escolha a forma e a distância'],
  'variant': ['Choose the hit variant', 'Escolha a variante do acerto'],
  'passive': ['Passive requires a trigger', 'A passiva exige uma condição'],
  'unlearned': ['Not learned', 'Não aprendida'],
  'combo': ['Choose a valid sequence', 'Escolha uma sequência válida'],
  'effect': ['Unverified effect', 'Efeito não verificado'],
  'activeEffects': [
    'This item active also triggers ability damage effects, not calculated yet',
    'Este ativo também dispara efeitos de dano de habilidade, ainda não calculados',
  ],
  'timing': ['Timing not supported', 'Tempos sem suporte'],
  'summoner': ['Spell not configured', 'Feitiço não configurado'],
  'fight': ['Sustained rotation not supported', 'Rotação contínua sem suporte'],
  'average': ['Random critical strikes change time to kill', 'Críticos aleatórios alteram o tempo para matar'],
  'dead': ['This effect needs a living target', 'Este efeito exige um alvo vivo'],
  'randomHealth': ['HP and shield balances depend on random critical strikes', 'Saldos de vida e escudo dependem de críticos aleatórios'],
  'horizon': ['Target survived the simulation window', 'O alvo sobreviveu à janela simulada'],
  'estimate': ['Estimate · Summoner’s Rift', 'Estimativa · Summoner’s Rift'],
  'fresh': ['Fresh target per line, all selected hits land', 'Alvo reiniciado por linha, todos os acertos selecionados atingem'],
  'casts': ['Ordered hits, no movement, cooldown or resource checks', 'Acertos em ordem, sem movimento ou verificação de recargas e recursos'],
  'aaFight': ['Sustained basic attacks only, first hit at 0 s', 'Apenas ataques básicos contínuos, primeiro acerto em 0 s'],
  'empowered': ['Includes the empowered attack', 'Inclui o ataque fortalecido'],
  'spike': ['Bonus from one spike, applied by attacks in a combo', 'Bônus de um espinho, aplicado por ataques no combo'],
  'judgment': ['Full spin on the nearest target, one hit per completed spin', 'Giro completo no alvo mais próximo, um acerto por volta concluída'],
  'poison': ['Poison from one attack, excluding the attack itself', 'Veneno de um ataque, sem o dano do ataque'],
  'third': ['Third hit, passive damage only', 'Terceiro acerto, só dano da passiva'],
  'potential': ['Potential damage, health loss capped at remaining health', 'Dano potencial, perda de vida limitada à vida restante'],
  'expected': ['Mean critical damage per hit', 'Dano crítico médio por acerto'],
  'burst': ['Initial hit only, no summons', 'Apenas impacto inicial, sem invocações'],
  'return': ['Both passes hit', 'Ida e volta acertam'],
  'fox': ['All three flames hit one target', 'As três chamas atingem o mesmo alvo'],
  'dash': ['One dash per cast', 'Um avanço por uso'],
  'direct': ['Direct impact only, no burn or bleed', 'Só impacto direto, sem queimadura ou sangramento'],
  'waves': ['Full channel on one target', 'Canalização completa em um alvo'],
  'baseTarget': ['Target uses base stats and configured bonuses only', 'Alvo usa só atributos base e bônus configurados'],
  'mark': ['Previously unmarked target', 'Alvo sem marca inicial'],
  'mines': ['Selected mines in order, no movement delay', 'Minas selecionadas em ordem, sem tempo de deslocamento'],
  'finalHour': ['Base duration only, no takedown extensions', 'Só duração base, sem extensão por abates'],
  'newTarget': ['First attack on a new target', 'Primeiro ataque a um alvo novo'],
  'first': ['First target only, no bounce', 'Só o primeiro alvo, sem ricochete'],
  'zone': ['Target stays in the area for its full duration', 'O alvo fica na área por toda a duração'],
  'dot': ['Full duration, damage grouped by second', 'Duração completa, dano agrupado por segundo'],
  'detonation': ['Passive damage on activation only', 'Só dano da passiva ao ser ativada'],
  'noProc': ['Basic attack without passive proc', 'Ataque básico sem ativação de passiva'],
  'shield': ['Universal shield, no regeneration', 'Escudo universal, sem regeneração'],
}

const { patch } = unwatched
const handmade: [string, string] = [
  `rule or value without a patch file, last checked in ${patch}`,
  `regra ou valor sem arquivo no patch, conferido por último no ${patch}`,
]
/** Codes that carry an id, e.g. `changedItem:3153`. The part before the colon is stable. */
const numbered: Record<string, [string, string]> = {
  changedItem: ['Item # changed in this patch, review pending', 'O item # mudou neste patch, revisão pendente'],
  changedRune: ['Rune # changed in this patch, review pending', 'A runa # mudou neste patch, revisão pendente'],
  changedSpell: ['Spell # changed in this patch, review pending', 'O feitiço # mudou neste patch, revisão pendente'],
  wikiItem: [`Item #: ${handmade[0]}`, `Item #: ${handmade[1]}`],
  wikiRune: [`Rune #: ${handmade[0]}`, `Runa #: ${handmade[1]}`],
  wikiSpell: [`Spell #: ${handmade[0]}`, `Feitiço #: ${handmade[1]}`],
  wikiChampion: [`Champion #: ${handmade[0]}`, `Campeão #: ${handmade[1]}`],
}

export function damageReason(reason: string, locale: string): string {
  const [, code = '', id = ''] = /^(\w+):(\d+)$/.exec(reason) ?? []
  const pair = Object.hasOwn(reasons, reason) ? reasons[reason] : Object.hasOwn(numbered, code) ? numbered[code] : undefined
  return pair?.[locale.startsWith('pt') ? 1 : 0].replace('#', id) ?? reason
}

export class Unavailable extends Error {}

export function refuse(code: string): never {
  throw new Unavailable(code)
}

export function numeric(value: unknown, code = 'formula'): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) refuse(code)
  return value
}

export function positive(value: unknown, code: string): number {
  const n = numeric(value, code)
  return n > 0 ? n : refuse(code)
}

export function failure(error: unknown): string {
  return error instanceof Unavailable ? error.message : 'data'
}
