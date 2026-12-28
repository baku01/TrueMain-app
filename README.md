<div align="center">

<img src="desktop/src-tauri/icons/128x128@2x.png" alt="Ícone do TrueMain" width="128" height="128">

# TrueMain

**O companheiro de League of Legends que lê o seu cliente e decide com você.**<br>
Sugestões de campeão para o draft, builds importadas em um clique, ficha de cada jogador na partida e overlay sobre o jogo, tudo em português.

[![Desktop build](https://github.com/baku01/TrueMain-app/actions/workflows/desktop-build.yml/badge.svg?branch=main)](https://github.com/baku01/TrueMain-app/actions/workflows/desktop-build.yml)
[![Android build](https://github.com/baku01/TrueMain-app/actions/workflows/android-build.yml/badge.svg?branch=main)](https://github.com/baku01/TrueMain-app/actions/workflows/android-build.yml)
[![Downloads](https://img.shields.io/github/downloads/baku01/TrueMain-app/total?color=3b82f6)](https://github.com/baku01/TrueMain-app/releases)
![Plataformas](https://img.shields.io/badge/plataformas-macOS%20%7C%20Windows%20%7C%20Android-555)
![Tauri](https://img.shields.io/badge/Tauri-2-24c8db?logo=tauri)
![Nuxt](https://img.shields.io/badge/Nuxt-4-00dc82?logo=nuxt)
![Rust](https://img.shields.io/badge/Rust-b7410e?logo=rust)
[![Licença](https://img.shields.io/badge/licen%C3%A7a-PolyForm%20Noncommercial-blue)](LICENSE)

[Instalação](#instalação) · [Primeiros passos](#primeiros-passos) · [Como funciona](#como-funciona) · [Recursos](#recursos-em-detalhe) · [Configuração](#configuração) · [Desenvolvimento](#desenvolvimento)

<br>

<img src="docs/screenshots/draft.png" alt="Seleção de campeões: os dois times 5v5 no topo e as sugestões com inspetor de draft embaixo" width="900">

</div>

> Este repositório é um fork de [ilyanfraimbault/TrueMain](https://github.com/ilyanfraimbault/TrueMain), de
> Ilyan Fraimbault, de onde vêm o código-base, a ideia original (estatísticas feitas a partir de *true mains*) e a
> licença. Este fork é mantido por [baku01](https://github.com/baku01) e cuida do **ecossistema do aplicativo**:
> app desktop, overlay e app companheiro para Android. Veja [o que este fork muda](#o-que-este-fork-muda).

## Visão geral

O TrueMain roda no seu computador ao lado do cliente do League of Legends. Ele percebe sozinho em que fase você
está (lobby, seleção de campeões, partida, pós-partida) e troca de tela junto. Não precisa de chave da API da Riot
nem de servidor intermediário: o cliente é lido localmente, e as estatísticas vêm de fontes públicas.

- **Seleção de campeões:** os dois times 5v5 lado a lado no topo com relógio circular central, lista ranqueada de
  sugestões (nota de 0 a 100 por meta, confronto, composição e conforto), inspetor com **radar de 5 eixos**,
  projeção em *log-odds* com experiência fixa, listas confiáveis de *Ganha de* e *Counters* e a aba **Builds** em
  largura cheia.
- **Builds em um clique e pipeline unificado:** extração e normalização centralizadas (núcleo de 2 itens, piso
  proporcional por amostra e suavização Bayesiana para amostras baixas), importando runas, feitiços e conjuntos
  limpos de itens direto no cliente em um clique ou automaticamente ao travar o campeão.
- **Partida ao vivo:** dano dos times, próximo item com a receita, ordem de habilidades e a ficha de cada jogador
  (elo, duo, maestria, forma recente).
- **Overlay sobre o jogo:** painéis transparentes a cliques, posicionados por você, com dicas faladas.
- **Painel e estatísticas:** seu perfil ou o de qualquer jogador, histórico com badges, histórico de LP e cards
  diretos de insights (com *Estatísticas para nerds* e fórmulas completas disponíveis sob demanda).
- **Guias e navegação enxuta:** barra lateral com 12 rotas em 4 grupos (*Ao vivo*, *Você*, *Campeões* e
  *Biblioteca*), mantendo a aba separada **Guias** com guias completos do MOBAFire.
- **Várias fontes de dados:** TrueMain, Blitz, op.gg, lolalytics e Tencent, sempre com a origem indicada.
- **App Android companheiro:** entra na fila, aceita a partida e faz o draft pelo celular, pareado por QR Code e
  com criptografia ponta a ponta.

## Capturas de tela

| Seleção de campeões · Builds | Partida ao vivo |
|---|---|
| <img src="docs/screenshots/draft-builds.png" alt="Aba de builds na seleção de campeões, com runas e build para o draft" width="440"> | <img src="docs/screenshots/ingame.png" alt="Tela da partida com dano dos times, próximo item e ordem de habilidades" width="440"> |
| **Painel do jogador** | **Estatísticas para nerds** |
| <img src="docs/screenshots/dashboard.png" alt="Painel com histórico de partidas, elo e evolução de LP" width="440"> | <img src="docs/screenshots/nerd-stats.png" alt="Taxa de vitória com intervalo de confiança e o que acompanha vitórias e derrotas" width="440"> |
| **Página do campeão** | **Tier list** |
| <img src="docs/screenshots/champion.png" alt="Página da Ahri com builds, runas, feitiços e itens iniciais" width="440"> | <img src="docs/screenshots/tierlist.png" alt="Tier list por rota com brasões de tier" width="440"> |
| **Overlay** | **Tema claro** |
| <img src="docs/screenshots/overlay.png" alt="Editor do overlay com a disposição dos painéis sobre a tela" width="440"> | <img src="docs/screenshots/light.png" alt="Seleção de campeões no tema claro" width="440"> |

<details>
<summary><b>App Android</b></summary>

<br>

| Pareamento | Início | Draft |
|---|---|---|
| <img src="docs/screenshots/mobile/01-connect.png" alt="Pareamento por QR Code" width="260"> | <img src="docs/screenshots/mobile/02-home.png" alt="Início com perfil e elos" width="260"> | <img src="docs/screenshots/mobile/09-draft-locked.png" alt="Draft com os dois times" width="260"> |
| **Aceitar partida** | **Partida ao vivo** | **Builds e tier list** |
| <img src="docs/screenshots/mobile/06-ready-check.png" alt="Aceite da partida com vibração" width="260"> | <img src="docs/screenshots/mobile/11-game.png" alt="Placar e objetivos ao vivo" width="260"> | <img src="docs/screenshots/mobile/13-builds-tier-list.png" alt="Builds e tier list no celular" width="260"> |

</details>

## Instalação

Baixe o instalador da sua plataforma na [última release](https://github.com/baku01/TrueMain-app/releases/latest).

| Plataforma | Arquivo | Como instalar |
|---|---|---|
| macOS (Apple Silicon) | [`TrueMain-macOS-AppleSilicon.dmg`](https://github.com/baku01/TrueMain-app/releases/latest/download/TrueMain-macOS-AppleSilicon.dmg) | Abra o `.dmg` e arraste o TrueMain para Aplicativos. Na primeira vez, clique com o botão direito → **Abrir**, ou rode `xattr -cr /Applications/TrueMain.app`. |
| macOS (Intel) | [`TrueMain-macOS-Intel.dmg`](https://github.com/baku01/TrueMain-app/releases/latest/download/TrueMain-macOS-Intel.dmg) | Igual ao anterior. |
| Windows (64 bits) | [`TrueMain-Windows-setup.exe`](https://github.com/baku01/TrueMain-app/releases/latest/download/TrueMain-Windows-setup.exe) | Rode o instalador. O SmartScreen pode pedir **Mais informações → Executar assim mesmo**. |
| Android | [`TrueMain-Android.apk`](https://github.com/baku01/TrueMain-app/releases/download/android-latest/TrueMain-Android.apk) | Abra o `.apk` no celular, permitindo instalar de fontes desconhecidas. |

O app do macOS é assinado em modo ad hoc, sem certificado da Apple, e não é notarizado; por isso o primeiro
**Abrir** pelo botão direito.

### Requisitos

- **O cliente do League of Legends** instalado no mesmo computador. O TrueMain o encontra sozinho, no macOS e no
  Windows.
- **Internet**, para as estatísticas e as imagens do jogo.
- A chave do [Jev](https://typesafe.ai) é opcional. Para builds locais, escolha **Configurações → Integrações →
  Jev → Modelo local** e clique em **Perguntar ao Jev** na aba **Builds**.

## Primeiros passos

1. **Abra o TrueMain e o cliente do League.** O nome do invocador aparece no canto superior direito quando os dois
   se encontram.
2. **Escolha a fonte de dados** em **Configurações → Dados** (TrueMain, Blitz, op.gg, lolalytics ou Tencent). Todas
   as telas de estatísticas passam a usá-la.
3. **Entre numa fila.** Na seleção de campeões, o app abre a tela **Seleção de campeões**: os dois times ficam no
   topo, as sugestões e o inspetor de confronto/sinergia ficam logo abaixo e, na aba **Builds**, a build do campeão
   escolhido com **Importar runas para o cliente** e **Importar itens para o cliente**.
4. **Jogue.** A tela **Partida** mostra a ficha de cada jogador e o próximo item. Ligue o overlay em
   **Overlay → Mostrar na partida** para ver os painéis por cima do jogo.
5. **Depois da partida**, o pós-partida abre sozinho com o resumo "Como foi".
6. **No celular (opcional):** em **Configurações → Integrações**, ligue o pareamento e escaneie o QR Code com o app
   Android.

## Como funciona

```mermaid
flowchart TB
    subgraph PC["Seu computador"]
        LOL["Cliente do League"] -->|"LCU API e Live Client Data<br>(locais)"| CORE["TrueMain · Rust (Tauri)"]
        CORE <-->|"comandos e eventos (IPC)"| UI["Interface · Nuxt"]
        CORE --> OV["Janelas do overlay"]
    end
    UI -->|"HTTPS"| SRC["Fontes de dados<br>TrueMain, Blitz, op.gg, lolalytics, Tencent"]
    CORE -.->|"só com a sua chave"| JEV["Jev"]
    CORE <-->|"WebSocket cifrado na rede local<br>(porta 42719)"| PHONE["App Android"]
```

1. **O núcleo em Rust** (`desktop/crates/lcu`, `desktop/crates/live-client`) acha o cliente aberto, assina os
   eventos do LCU em tempo real e, durante a partida, lê a Live Client Data API. A fase do jogo decide a tela.
2. **A interface em Nuxt** (`desktop/app`) recebe o estado por eventos e pede ao núcleo o que precisa por comandos.
   Cada janela só pode chamar os comandos que usa: o overlay, por exemplo, não importa runas nem lê arquivos.
3. **As estatísticas** vêm da fonte escolhida, buscadas pelo núcleo com cache e sem pedidos repetidos ao mesmo
   tempo. O que a fonte não mede é completado por outra, sempre identificada por um selo.
4. **O overlay** (`desktop/src-tauri/src/overlay`) é um conjunto de janelas leves e transparentes a cliques, que só
   atualizam durante a partida.
5. **O celular** (`desktop/crates/phone-link` ↔ `mobile/`) conversa com o desktop pela rede local, pareado por QR
   Code de uso único.

## Recursos em detalhe

### Seleção de campeões

- **Topo 5v5 compacto e responsivo:** os dois times ficam lado a lado no topo com retratos centrados em `1:1` (sem
  cortes em nenhuma resolução), divisão de dano (AD, AP e verdadeiro), banimentos e relógio circular central.
- **Sugestões com nota de 0 a 100 e inspetor ao vivo:** lista ranqueada por quatro categorias (**meta** com ajuste
  de experiência fixa, **confronto**, **composição** e **conforto**) ao lado do painel inspetor com **radar SVG de
  5 eixos** e projeção em *log-odds* combinando o time inimigo e seu time.
- **Ganha de e Counters confiáveis:** filtros com piso proporcional de amostra (`0,5%` da rota) e intervalo de
  Wilson de 95% para exibir apenas vantagens e counters estatisticamente consistentes (com destaque para inimigos já
  no draft). O botão **Painéis** no cabeçalho abre favoritos, tier list da rota e leituras do Jev sob demanda.
- **Aba Builds:** runas, feitiços, itens iniciais, ordem de itens e de habilidades em largura cheia, com a variação
  para o draft atual, estilos de jogo, builds de pros, one-tricks e os cards de *Ganha de* / *Counters*.
- **Modo Jev:** com a sua chave do Jev, as builds e picks são avaliados contra os kits do time inimigo.
- **Builds locais experimentais** usam o [Teacher](https://github.com/fpramunno/lol-item-recommender).
  A primeira comparação de compras baixa 33 MB do Google Drive do autor. O app verifica o arquivo e executa
  o modelo com Metal no macOS ou na CPU. O draft fica no computador. A simulação estima tempo, ouro e nível,
  considera as compras anteriores e ordena itens da fonte selecionada. O modelo não tem um campo de time
  para distinguir aliados de adversários. Runas, feitiços e escolhas sem previsão seguem a popularidade.
  As sugestões locais de campeões usam outro modelo, o Verdict, disponível nas configurações.
- **Lobby do Swiftplay:** configura e importa as builds dos dois campeões escolhidos.

### Importação de runas e itens

As runas vão para uma página do TrueMain no cliente. Se ela já existe, é reescrita no lugar. Se o cliente não tem
espaço para uma página nova, o TrueMain libera **a página menos usada** e cria a sua; se a criação falhar, a página
liberada é restaurada. Depois da importação, cópias antigas do TrueMain são apagadas, para nunca sobrar mais de uma
página com o nome dele. Os itens vão para **um** conjunto de itens do TrueMain, reescrito no lugar a cada
importação; os conjuntos que você criou não são tocados, e o TrueMain confere a lista antes e depois de gravar.

### Partida ao vivo e overlay

- **Tela da partida:** dano dos dois times, próximo item com a receita e o ouro que falta, ordem de habilidades e
  a ficha de cada jogador (elo, duo ou trio, função principal, maestria, forma no campeão e sequência de vitórias
  ou derrotas). Clicar no retrato abre o perfil do jogador.
- **Overlay:** painéis de próximo item, caminho da build, CS por minuto ao vivo, vantagem de ouro na rota, timers
  de objetivos, chance de vitória e valor dos itens. Cada painel tem posição, tamanho e regra de quando aparece
  (sempre, ao segurar uma tecla, ou alternado por ela). Os painéis nunca bloqueiam cliques.
- **Dicas por voz**, com pacotes de voz em `voice-packs/`.

### Painel e estatísticas

- **Painel de qualquer jogador:** o seu (lido do cliente) ou o de quem você buscar com `⌘K` / `Ctrl+K`
  (`Nome#TAG`). Tem abas *Visão geral*, *Pool de campeões* e *Histórico de LP*, histórico com badges (MVP,
  multiabates, mestre do CS…) e o painel completo de cada partida.
- **Insights e Estatísticas para nerds:** o resumo em linguagem direta fica integrado ao **Painel** (junto ao
  histórico do cliente e do Blitz), enquanto a página completa mostra intervalos de confiança e fórmulas detalhadas
  sob demanda.
- **Campeões e Biblioteca:** página por campeão com pipeline único de normalização (agrupamento por núcleo de 2
  itens, filtro de amostras mínimas e selo de *Baixa amostra*), counters, sinergias, rotas da selva e habilidades;
  tier list, **Confronto · Jev**, **Guias** (MOBAFire, isolado), **Itens e runas**, **Notas da atualização** e
  **Meus kits** (suas próprias builds, usadas no draft e no overlay).

### Temas e idioma

Português do Brasil e inglês, incluindo nomes e descrições de campeões, itens, runas e feitiços. O tema TrueMain
tem versões escura e clara, e há mais 22 paletas (Catppuccin, Dracula, Nord, Gruvbox, Tokyo Night, Rosé Pine,
Solarized, One Dark e temas de skins), com cor de destaque que vale para o app, o overlay, o ícone e o celular.

## Fontes de dados

Em **Configurações → Dados**, todas as telas de estatísticas passam a usar a fonte escolhida.

| Fonte | O que traz |
|---|---|
| **TrueMain** | As estatísticas do projeto original, calculadas a partir dos *true mains* |
| **Blitz** | Builds, tier list, confrontos, builds contra um oponente e partidas recentes de pros |
| **op.gg** | Builds, runas, counters, rotas da selva e ranking por campeão |
| **lolalytics** *(experimental)* | Cada runa, item por slot, confrontos, objetivos e duração das partidas |
| **Tencent** *(experimental)* | Guias do `lol.qq.com`, dos servidores chineses |

Builds e runas vêm sempre da fonte escolhida, sem misturar. O que ela não mede (histórico de LP, maestria,
one-tricks) vem de outra fonte, com um selo. Outras origens:

| Origem | Uso |
|---|---|
| Cliente do League (local) | Lobby, seleção de campeões, perfil, histórico, maestria e partida ao vivo |
| [championmastery.gg](https://championmastery.gg) | Pontos exatos de maestria no painel |
| [Jev](https://typesafe.ai) | Avaliação de builds no modo Jev, com a chave do usuário |
| [Data Dragon](https://developer.riotgames.com/docs/lol) e [Community Dragon](https://www.communitydragon.org/) | Nomes, textos, ícones e artes de campeões, itens, feitiços e runas |
| [Wiki do League](https://wiki.leagueoflegends.com/) e `leagueoflegends.com` | Subclasses de campeões e notas da atualização |

## Segurança e privacidade

- **Tudo local.** O cliente do League é lido na sua máquina, com as credenciais que ele mesmo gera a cada
  execução. Nada passa por um servidor do TrueMain.
- **Permissões por janela.** Cada janela do app só pode chamar os comandos nativos que usa, e a política de
  conteúdo (CSP) só aceita scripts do próprio app.
- **Chave do Jev** guardada num arquivo legível só pelo seu usuário, enviada só ao Jev e só quando você pede.
- **Celular:** o canal na porta `42719` fica desligado até você ligá-lo. O pareamento usa um QR Code de uso único,
  e toda a conversa é cifrada com **X25519 + HKDF-SHA256 + ChaCha20-Poly1305**. O desktop só atende a uma lista
  fechada de pedidos.

## Atualização automática

O app consulta o feed `latest.json` da release `latest` deste repositório ao abrir e a cada 15 minutos. Uma versão
nova é baixada em segundo plano e tem a assinatura conferida. Ao abrir o app, sem seleção de campeões nem partida em
andamento, ela é instalada na hora; no meio de uma, o app espera o seu clique (ou a próxima vez que abrir), porque
reiniciar durante o draft custaria a seleção. O app Android confere a sua
versão no `android-latest.json` da release `android-latest`.

## Configuração

Tudo se ajusta em **Configurações**, agrupado em:

| Grupo | O que tem |
|---|---|
| **Geral** | Idioma, tema e cor de destaque, rodar em segundo plano e iniciar com o sistema, aceleração por hardware |
| **Dados** | Fonte das estatísticas e patch dos dados (atual, anterior, automático ou um patch específico) |
| **Seleção de campeões** | Importação automática de runas, feitiços e itens, e aceite automático da partida |
| **Overlay** | Atalho para a página **Overlay**, onde ficam os painéis, a opacidade e a tecla que oculta tudo |
| **Integrações** | Pareamento com o celular e a chave do Jev |

## Desenvolvimento

O desktop é compilado pelo CI (`.github/workflows/desktop-build.yml`), não localmente. Localmente, rode a interface
com os cenários de simulação e os testes:

```sh
cd desktop/app
npm ci
npm run dev                 # interface no navegador, http://localhost:3003, com cenários simulados
npm run test                # vitest
npm run lint
npm run typecheck
cd .. && cargo test --workspace && cargo clippy --workspace --all-targets
```

Os cenários de simulação (`desktop/app/app/fixtures/scenarios.json`) reproduzem o que o cliente enviaria: abra, por
exemplo, `http://localhost:3003/?scenario=draft-locked#/draft` ou `?scenario=in-game-late#/game`. O
`./sim-lcu.sh`, na raiz, simula uma seleção de campeões completa sem compilar o Rust.

| Pasta | Conteúdo |
|---|---|
| `desktop/src-tauri` | O app Tauri: comandos, janelas, overlay, menu e atualizador |
| `desktop/crates/lcu` | Cliente do LCU: descoberta, eventos, runas, itens e draft |
| `desktop/crates/live-client` | Live Client Data API durante a partida |
| `desktop/crates/phone-link` | Servidor do celular e a criptografia do pareamento |
| `desktop/crates/shell-state` | Estado do cliente compartilhado entre as janelas |
| `desktop/app` | A interface em Nuxt, que estende `web/layers/common` |
| `mobile/` | App Android em Kotlin + Jetpack Compose, com testes de captura (Roborazzi) |
| `voice-packs/` | Pacotes de voz das dicas |
| `web/layers/common`, `web/shared` | Camada Nuxt, tipos e utilitários que o desktop usa |
| Restante de `web/` e `admin/` | Site e portal herdados do original, sem implantação neste fork |

Em 2026-12-28, o fork removeu o servidor C# (`backend/`, [#26](https://github.com/baku01/TrueMain-app/issues/26)).
O fork não o implanta e os apps desktop e Android consultam serviços públicos sem precisar de uma cópia
local do servidor. O código está no
[projeto original](https://github.com/ilyanfraimbault/TrueMain) e no histórico do Git deste fork
(`git log -- backend/`, revisão anterior à remoção `25cd5564`).

**Android** (`mobile/`), com JDK 21 e o Android SDK:

```sh
cd mobile
./gradlew :app:testDebugUnitTest      # inclui os vetores X25519/ChaCha20 contra a crate Rust
./gradlew :app:assembleRelease
```

## Releases

São automáticas.

- **Desktop:** cada push na `main` que muda o app compila macOS (Apple Silicon e Intel) e Windows, com a versão
  `0.5.<número da execução>`, e substitui a release `latest` pelos instaladores, os pacotes do atualizador e o
  `latest.json`. Se algum instalador falhar, a release atual fica como está. Em outras branches, o mesmo
  workflow só compila e guarda os artefatos, e mudanças no overlay passam também por um teste no Windows
  (`desktop-overlay-windows.yml`).
- **Android:** cada push na `main` que muda `mobile/` publica o `.apk` na release `android-latest`.
- Mudanças só em `.md` não geram build.

## O que este fork muda

Em relação ao [projeto original](https://github.com/ilyanfraimbault/TrueMain):

- **App Android e Phone Link**, com criptografia ponta a ponta e tema sincronizado com o desktop.
- **Estatísticas para nerds**, overlay com dicas por voz e a tela de partida com a ficha dos jogadores.
- **Várias fontes de dados** (TrueMain, Blitz, op.gg, lolalytics e Tencent), sem chave da API da Riot.
- **Pipeline unificado de normalização e arsenal enxuto**, consolidando builds pelo núcleo de 2 itens, aplicando
  suavização Bayesiana em amostras baixas e mantendo conjuntos de itens objetivos no cliente.
- **Seleção de campeões em duas zonas** com retratos `1:1`, inspetor de radar de 5 eixos, projeção em *log-odds*
  para o draft e filtros proporcionais de *Ganha de* e *Counters*.
- **Confronto · Jev, Meus kits, Guias (MOBAFire), Itens e runas, Notas da atualização e Swiftplay.**
- **Português do Brasil**, identidade visual própria e temas.
- **Atualização automática** pelas releases deste repositório.

## Licença e créditos

- **Licença:** [PolyForm Noncommercial 1.0.0](LICENSE), a mesma do projeto original. Uso permitido para fins **não
  comerciais**, mantendo o aviso de `LICENSE` (*Required Notice: Copyright 2026 Ilyan Fraimbault*).
- **Projeto original:** [ilyanfraimbault/TrueMain](https://github.com/ilyanfraimbault/TrueMain), de Ilyan
  Fraimbault. Este repositório é um fork independente.
- **Ícones:** [Tabler](https://tabler.io/icons) (MIT), [Phosphor](https://phosphoricons.com) (MIT) e
  [Lucide](https://lucide.dev) (ISC). **Fontes:** [Sora](https://fonts.google.com/specimen/Sora),
  [Figtree](https://fonts.google.com/specimen/Figtree) e [Geist Mono](https://vercel.com/font) (SIL OFL).
- **Dados do jogo e arte:** Riot Games. O TrueMain **não é endossado pela Riot Games** e não reflete as opiniões da
  Riot Games nem de quem esteja envolvido na produção ou gerenciamento das propriedades da Riot Games. League of
  Legends e Riot Games são marcas registradas da Riot Games, Inc.
