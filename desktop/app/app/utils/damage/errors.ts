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
  'trapImmune': ['The target cannot be trapped again within 3 s', 'O alvo não pode ser preso de novo em menos de 3 s'],
  'tenacity': ['Target tenacity may have ended this control', 'A tenacidade do alvo pode ter encerrado este controle'],
  'summoner': ['Spell not configured', 'Feitiço não configurado'],
  'fight': ['Sustained rotation not supported', 'Rotação contínua sem suporte'],
  'rightPunch': [
    'Sett’s right punch follows the left almost at once, with no timing in any source',
    'O soco direito do Sett sai logo após o esquerdo, e nenhuma fonte dá o tempo',
  ],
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
  'channelWait': ['A step without a delay waits for the channel before it to end', 'Uma ação sem pausa informada espera o fim da canalização anterior'],
  'passiveStep': ['A passive ability adds nothing as a step', 'Habilidade passiva não acrescenta nada como ação do combo'],
  'zone': ['Target stays in the area for its full duration', 'O alvo fica na área por toda a duração'],
  'dot': ['Full duration, damage grouped by second', 'Duração completa, dano agrupado por segundo'],
  'detonation': ['Passive damage on activation only', 'Só dano da passiva ao ser ativada'],
  'noProc': ['Basic attack without passive proc', 'Ataque básico sem ativação de passiva'],
  'executeSkipped': ['Execution not applied, the target’s health depends on random critical strikes', 'Execução não aplicada, a vida do alvo depende de críticos aleatórios'],
  'storedExecute': ['Damage stored by the target can trigger an execution', 'Dano adiado pelo alvo pode acionar a execução'],
  'sameInstant': ['Hits at the same instant land in the order they were created', 'Acertos no mesmo instante ocorrem na ordem em que foram criados'],
  'castPenetration': ['Delayed hits keep the penetration of their cast', 'Acertos atrasados mantêm a penetração do lançamento'],
  'attackInterval': ['The pause between attacks is measured once, right after each attack', 'O intervalo entre ataques é medido uma vez, logo após cada ataque'],
  'rotation': ['Not reviewed for rotations yet', 'Ainda não conferida para rotação'],
  'rotationKit': ['This champion’s rotation is not reviewed yet', 'A rotação deste campeão ainda não foi conferida'],
  'rotationOrder': [
    'Buffs first, then the longest cooldown. Finishers only below 40% health. Attacks in between',
    'Fortalecimentos primeiro, depois a maior recarga. Finalizadores só abaixo de 40% de vida. Ataques no intervalo',
  ],
  'rotationPartial': ['Some learned abilities are left out', 'Algumas habilidades aprendidas ficaram de fora'],
  'rotationRule': ['First ready button of the list, no movement, no projectile travel, first action done at 0 s', 'Primeiro botão pronto da lista, sem movimento nem tempo de voo, primeira ação concluída em 0 s'],
  'idle': ['Adds no damage here', 'Não acrescenta dano aqui'],
  'activeStart': ['Its cooldown starts at the empowered attack, not supported yet', 'A recarga começa no ataque fortalecido, ainda sem suporte'],
  'activeOff': ['Marked as inactive in the build', 'Marcado como inativo na build'],
  'activeMix': ['Not supported together with another effect of this build', 'Sem suporte junto com outro efeito desta build'],
  'repeat': ['A second use is not supported, limit it to one', 'Segundo uso sem suporte, limite a um uso'],
  'sources': ['Game file and Data Dragon disagree', 'Arquivo do jogo e Data Dragon discordam'],
  'manaRegen': ['Out of mana, and the regeneration of this build is unknown', 'Mana esgotada, e a regeneração desta build é desconhecida'],
  'regenUnknown': ['Mana counted without regeneration, unknown for this build and not needed here', 'Mana contada sem regeneração, que é desconhecida nesta build e não fez falta aqui'],
  'steadyMana': ['Base mana regeneration, continuous', 'Regeneração base de mana, contínua'],
  'outOfMana': ['An ability had to wait for mana', 'Uma habilidade precisou esperar mana'],
  'untilKill': ['Damage counted up to the kill, a later effect needs a living target', 'Dano contado até o abate, um efeito posterior exige alvo vivo'],
  'empoweredWindup': ['Empowered attacks use the normal attack windup', 'Ataques fortalecidos usam a preparação do ataque comum'],
  'ball': ['The Ball starts on the target', 'A Bola começa no alvo'],
  'judgmentCount': ['The spin count toward the armor reduction restarts each cast', 'A contagem de voltas para a redução de armadura recomeça a cada uso'],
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
  killStep: ['The target dies at step #', 'O alvo morre na ação #'],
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
