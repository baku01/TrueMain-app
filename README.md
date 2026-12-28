<div align="center">

<img src="desktop/src-tauri/icons/128x128@2x.png" alt="" width="88" height="88">

# TrueMain

**Prepare sua partida de League of Legends no computador ou no celular.**

No desktop, compare campeões, importe builds e acompanhe o jogo com o overlay.
No Android, entre na fila, aceite a partida e faça a seleção pelo cliente do seu computador.

[Instalação](#instalação) · [Primeiros passos](#primeiros-passos) · [Desktop](#desktop) · [Android](#android) · [Privacidade](#privacidade) · [Problemas comuns](#problemas-comuns) · [Desenvolvimento](#desenvolvimento) · [Créditos e licença](#créditos-e-licença)

</div>

## Instalação

Baixe o arquivo da sua plataforma nas [releases deste repositório](https://github.com/baku01/TrueMain-app/releases).
Para acompanhar ou controlar o cliente, instale o TrueMain no mesmo computador em que você joga. O celular é opcional.

| Plataforma | Download | Como instalar |
| --- | --- | --- |
| macOS 13.3 ou posterior | [Apple Silicon](https://github.com/baku01/TrueMain-app/releases/download/latest/TrueMain-macOS-AppleSilicon.dmg) · [Intel](https://github.com/baku01/TrueMain-app/releases/download/latest/TrueMain-macOS-Intel.dmg) | Escolha a versão para o processador do Mac, abra o DMG e arraste o TrueMain para **Aplicativos**. |
| Windows x64 | [Instalador EXE](https://github.com/baku01/TrueMain-app/releases/download/latest/TrueMain-Windows-setup.exe) | Abra o instalador e siga as etapas na tela. |
| Android 8.0 ou posterior | [APK do TrueMain](https://github.com/baku01/TrueMain-app/releases/download/android-latest/TrueMain-Android.apk) | Abra o APK no celular, confirme a instalação e [pareie com o computador](mobile/README.md#pareamento). |

**Na primeira abertura**, confira a origem do download. Se houver alerta de malware ou de arquivo adulterado, interrompa a instalação.

- **macOS** — A assinatura é local, sem notarização da Apple. Se o Mac não puder verificar o desenvolvedor e você confiar no arquivo, tente abri-lo e siga as [orientações da Apple](https://support.apple.com/pt-br/102445) em **Ajustes do Sistema → Privacidade e Segurança → Abrir Mesmo Assim**.
- **Windows** — O instalador não tem certificado de editor. O [Microsoft Defender SmartScreen](https://support.microsoft.com/pt-br/windows/security/windows-security/app-browser-control-in-the-windows-security-app) pode exibir um aviso de reputação. Confira **Mais informações** e só use **Executar assim mesmo** se a opção estiver disponível e você confiar na origem.
- **Android** — Se o sistema pedir, autorize a instalação pelo app que abriu o APK. Você pode retirar essa autorização depois. Veja os [cuidados com apps de outras fontes](https://support.google.com/android/answer/9457058?hl=pt-BR).

## Primeiros passos

1. Abra o TrueMain e entre no cliente do League. Confira sua conta no canto superior direito do TrueMain. As estatísticas e imagens dependem de internet. Você não precisa de chave da Riot.
2. Para controlar o cliente pelo celular, ative a integração em **Configurações → Integrações → Celular** e clique em **Parear um celular**. Na mesma rede Wi-Fi, leia o QR Code com o TrueMain para Android.
3. Entre na fila pelo cliente ou pela aba **Jogar** do celular. Na **Seleção de campeões**, compare as sugestões e abra **Builds** para ver runas, feitiços, itens e a ordem das habilidades.
4. Ao entrar no jogo, consulte **Partida** ou mantenha os painéis sobre o jogo com **Overlay → Mostrar na partida**. Depois, abra o **Painel** para rever o histórico.

> [!WARNING]
> **A importação de runas pode apagar uma página sua**, inclusive pelo celular ou em modo automático.
> O app reutiliza a página do TrueMain. Se precisar criar uma e faltar espaço, pode remover uma página editável. Isso também pode ocorrer se o limite for desconhecido e o cliente recusar a criação. A prioridade é uma página inválida ou, se todas forem válidas, a que está há mais tempo sem edição.
> Antes de importar, confira suas páginas no cliente e guarde uma cópia das que quiser preservar.

![Sugestões para a rota do meio, com os dois times, a escolha em andamento e os confrontos de Annie](docs/screenshots/draft.jpg)

## Desktop

### Onde encontrar cada recurso

| Grupo da barra lateral | Páginas | O que fazer |
| --- | --- | --- |
| **Ao vivo** | Seleção de campeões · Partida · Overlay | Compare sugestões, veja o placar, a próxima compra e a ordem das habilidades. Ajuste os painéis do jogo. |
| **Você** | Painel · Favoritos · Meus kits | Reveja partidas, campeões e LP, marque favoritos e monte seus kits. Em **Insights**, analise seus horários, sequências e duração das partidas. |
| **Campeões** | Lista de campeões · Tier list · **Confronto · Jev** | Filtre por rota, elo e patch. Abra um campeão para comparar builds, counters e sinergias ou monte uma composição no Jev. |
| **Campeões** | Calculadora de dano | Monte atacante, alvos e combo para estimar o dano e comparar duas builds. |
| **Biblioteca** | Guias · Itens e runas · Notas da atualização | Leia guias do MOBAFire, consulte receitas e árvores de runas e confira as mudanças de cada patch. |

**Configurações** fica no rodapé da barra. Na busca do topo, digite um campeão ou um Riot ID completo (`Nome#TAG`).
Use **Ctrl+K** no Windows ou **⌘K** no Mac para abrir a busca. No Mac, **⌘1** a **⌘9** abrem os primeiros destinos da barra, na ordem acima.

A **Calculadora de dano** é uma simulação feita fora da partida, com cobertura parcial de campeões, itens e runas.

A página **Estatísticas para nerds** foi removida. A aba **Insights** continua no seu **Painel** e pode complementar o histórico do cliente com partidas do Blitz.

| [Painel e histórico](docs/screenshots/dashboard.jpg) | [Builds na seleção](docs/screenshots/draft-builds.jpg) |
| --- | --- |
| ![Painel do perfil simulado com a aba Insights e o histórico](docs/screenshots/dashboard.jpg) | ![Build de Ahri para a composição atual com os botões para importar runas e itens](docs/screenshots/draft-builds.jpg) |

### Preparar a build

Na aba **Builds**, use **Importar runas para o cliente** ou **Importar itens para o cliente**. Os itens de uma build aparecem nos **Recomendados** da loja. Em **Meus kits**, a importação grava um conjunto do TrueMain no cliente. No [Jogo Rápido](docs/screenshots/lobby.jpg), prepare as duas escolhas no lobby.

Em **Configurações → Seleção de campeões**, você pode ativar separadamente a importação de runas, itens e feitiços ao travar o campeão. Confira a configuração antes de trocar de build durante a seleção, pois a troca pode reaplicar a importação. O aceite automático da partida tem controle e tempo de espera próprios.

### Jev

Em **Confronto · Jev**, escolha seu campeão, a rota e o adversário para testar uma composição. Configure as recomendações em **Configurações → Integrações → Jev (TypeSafe AI)**.

- **API do TypeSafe** — Uma pergunta pode gerar **várias chamadas pagas**. O app divide a análise em lotes e pode repetir automaticamente os que falharem.
- **Modelo local** — A análise roda no computador, sem cobrança por consulta e sem precisar da chave do TypeSafe. Para sugestões de campeão, clique em **Baixar Verdict**. Para builds experimentais, o primeiro pedido em **Perguntar ao Jev** baixa o **Teacher** separadamente. Ele simula compras na ordem da build. Runas, feitiços e itens fora do catálogo seguem a popularidade.

**Como apagar a chave** — O TrueMain salva a chave do TypeSafe em texto simples no arquivo `jev-key`, na pasta de configuração do app. No macOS, o app restringe o acesso ao dono do arquivo. No Windows, valem as permissões da pasta do usuário. Trocar para **Modelo local** mantém a chave salva. Para apagá-la deste computador, selecione **API do TypeSafe → Remover → Confirmar remoção** nas configurações do Jev.

### Overlay

Em **Overlay**, arraste os painéis na prévia ou use **Posicionar na tela** e depois **Concluir**.
Escolha o tamanho e a regra de exibição de cada painel. A opacidade vale para o conjunto. Durante a partida, os cliques passam para o jogo.
Os painéis usam cores escuras próprias mesmo com o [tema claro](docs/screenshots/light.jpg) na janela principal.

- **Caminho de build** reúne [próximo item, receita e ordem de compra](docs/screenshots/overlay-next-item.jpg).
- **Chance de vitória** mostra uma estimativa. **Seu ritmo** acompanha CS e ouro por minuto.
- **Valor dos itens** e **Ouro das rotas** comparam o ouro investido em itens. Por padrão, segure **Tab** para vê-los. O segundo acompanha as linhas do placar e permite ajuste vertical.
- **Objetivos** mostra os tempos de reaparecimento. **Dicas** apresenta orientações durante o jogo. Para ouvi-las, vá a **Voz das dicas**, importe um pacote ZIP e ative **Falar as dicas**.

Use **Alt+Shift+O** no Windows ou **⌥⇧O** no Mac para ocultar ou trazer de volta o overlay na partida atual.

![Editor do overlay com os sete painéis sobre uma prévia da tela](docs/screenshots/overlay.jpg)

<details>
<summary>Mais telas do desktop</summary>

[Lista de campeões](docs/screenshots/champions-list.jpg) · [Tier list](docs/screenshots/tierlist.jpg) · [Página de Ahri](docs/screenshots/champion.jpg) · [Confronto](docs/screenshots/matchup.jpg) · [Duplas](docs/screenshots/champion-stats.jpg) · [Classes](docs/screenshots/classes.jpg) · [Itens](docs/screenshots/items.jpg) · [Runas](docs/screenshots/runes.jpg) · [Notas da atualização](docs/screenshots/patchnotes.jpg) · [Configurações](docs/screenshots/sources.jpg)

</details>

## Android

Mantenha o TrueMain e o cliente do League abertos no computador. No celular, as abas acompanham a fase da partida e o tema segue o do desktop.

| Aba | O que dá para fazer |
| --- | --- |
| **Início** | Consultar perfil, elos Solo/Duo e Flex, histórico e detalhes das partidas. |
| **Jogar** | Escolher o modo, convidar amigos, definir rotas, entrar ou sair da fila e responder ao aviso de partida encontrada. |
| **Seleção** | Escolher ou banir, trocar campeões, ajustar feitiços, skin e runas e usar o banco do ARAM quando disponível. |
| **Partida** | Acompanhar o placar, os itens e os objetivos ao vivo. |
| **Builds** | Buscar campeões, filtrar a tier list por rota e abrir uma build para consultar ou aplicar as runas. |

<p align="center">
  <img src="docs/screenshots/mobile/01-connect.png" alt="Leitor de QR Code com opção de colar o link" width="210">
  <img src="docs/screenshots/mobile/06-ready-check.png" alt="Aviso para aceitar ou recusar a partida no celular" width="210">
  <img src="docs/screenshots/mobile/13-builds-tier-list.png" alt="Tier list com taxas de vitória, escolha e banimento" width="210">
</p>

Veja no [guia do Android](mobile/README.md) como parear sem câmera, recuperar a conexão, remover um aparelho e instalar atualizações.

## Privacidade

O desktop lê o cliente e a partida no próprio computador. Veja quais dados os apps compartilham com outros dispositivos e serviços.

| Recurso | O que sai do computador ou do celular |
| --- | --- |
| Estatísticas e builds | O desktop consulta **Lolalytics, Mobalytics, Blitz, OP.GG e Tencent** conforme o dado pedido. As consultas podem incluir campeão, rota, adversário, elo e patch. O Android consulta o **Lolalytics** diretamente para a tier list e as builds. |
| Busca | Se você digitar um Riot ID no formato `Nome#TAG` e parar de digitar por 400 ms, o app envia o nome e a tag ao Blitz para localizar a região e a conta, sem precisar pressionar Enter. |
| Partida | Para mostrar a maestria, a tela consulta o Blitz automaticamente com o Riot ID e a região dos jogadores identificados. A consulta exclui jogadores anônimos. |
| Perfis e histórico | Ao carregar seu perfil ou o de outro jogador, o desktop pode enviar Riot ID, região e identificadores de jogador ou partida a serviços como Blitz, OP.GG e championmastery.gg. |
| Guias | Com o app em português, a tradução é automática. O app envia títulos e trechos dos guias do MOBAFire ao Google Tradutor. Os guias também podem carregar imagens do Imgur e miniaturas de vídeos do YouTube. |
| Dados do jogo | Os apps buscam textos e imagens no Data Dragon e no Community Dragon. O desktop consulta a Riot para as notas da atualização. |
| Jev | No modo API, o desktop envia ao TypeSafe a chave e perguntas sobre campeões, rota e opções de build. Veja [custos e remoção da chave](#jev). No modo local, o app baixa o Verdict do Hugging Face e o Teacher do Google Drive conforme o uso. As consultas externas de estatísticas continuam. |
| Celular | O celular pareado pode ler a lista de amigos e o histórico de partidas. Os comandos e dados do cliente trafegam cifrados. Antes de estabelecer o canal cifrado, o celular envia um identificador persistente em texto claro na rede local. Veja [como funcionam o pareamento e a reconexão](mobile/README.md#privacidade-e-permissões). |
| Atualizações | Os dois apps consultam as releases no GitHub. O desktop pode instalar uma atualização ao abrir se não houver seleção ou jogo em andamento. No Android, confirme a instalação no sistema. |

## Problemas comuns

| Sintoma | O que conferir |
| --- | --- |
| O cliente aparece fechado | Abra o cliente do League no mesmo computador e conclua o login. Confira a conta na barra superior. Para as telas ao vivo, entre na seleção ou na partida correspondente. |
| O overlay não aparece | Traga o jogo para a frente. No Windows, use janela ou janela sem bordas. Confira **Mostrar na partida**, os painéis ocultos e a tecla de cada painel. Se usou o atalho para ocultar tudo, pressione-o novamente. |
| Faltam estatísticas ou os números diferem do celular | Confira a internet e os filtros. Em **Configurações → Dados**, escolha o patch. Nem toda fonte oferece patches anteriores. O desktop combina taxas compatíveis sem somar as amostras sobrepostas. O celular usa o recorte Esmeralda+ do Lolalytics. |
| Não encontro Insights | Volte ao seu perfil no **Painel**. A aba não aparece no perfil de outro jogador. |
| O celular não encontra o computador | Verifique a rede e a integração **Celular**. Consulte o [diagnóstico do pareamento](mobile/README.md#problemas-comuns). |

## Desenvolvimento

O desktop usa Tauri 2, Rust e Nuxt 4 com Vue 3. O Android usa Kotlin e Jetpack Compose.
O servidor C# foi removido deste fork. Para trabalhar nos apps, comece pelas pastas abaixo.

| Pasta | Conteúdo |
| --- | --- |
| [desktop/app](desktop/app) | Interface, fontes de dados, simulações e testes Vitest. |
| [desktop/src-tauri](desktop/src-tauri) | Janela nativa, integração com o cliente, overlay e comunicação com o celular. |
| [desktop/crates](desktop/crates) | Bibliotecas Rust para o cliente, a partida ao vivo, o estado do app, o vínculo com o celular e o Jev local. |
| [web/layers/common](web/layers/common) e [web/shared](web/shared) | Camada Nuxt e tipos compartilhados com o desktop. |
| [mobile](mobile/README.md#desenvolvimento) | App Android, testes JVM e capturas de tela. |

Para ver a interface no navegador com os cenários de simulação, use Node.js 24, como no CI.

```sh
cd desktop/app
npm ci
npm run dev
```

Abra [uma seleção de campeões](http://localhost:3003/?scenario=draft-locked#/draft) ou [uma partida em andamento](http://localhost:3003/?scenario=in-game-late#/game).
Os cenários ficam em [scenarios.json](desktop/app/app/fixtures/scenarios.json). Para abrir a janela nativa, com Rust e as [dependências do Tauri](https://v2.tauri.app/start/prerequisites/), pare o servidor e use `npm run tauri -- dev` em `desktop/app`.

### GitHub Actions

Os workflows aceitam execução manual. Os builds de desktop e Android rodam em pushes de qualquer branch, exceto `develop` e `master`, quando há mudanças nos caminhos abaixo. Alterações apenas em Markdown ficam de fora. Só a `main` publica os instaladores.

- [Desktop](.github/workflows/desktop-build.yml) — Alterações em `desktop/`, `web/layers/common/`, `web/shared/` ou no workflow acionam `npm run lint`, `npm run typecheck` e `npm run test` em `desktop/app`, testes Rust em `desktop` e builds para macOS e Windows. A publicação usa a tag `latest`.
- [Android](.github/workflows/android-build.yml) — Alterações em `mobile/` ou no workflow acionam testes unitários e build do APK. As capturas rodam à parte e não bloqueiam a publicação em `android-latest`.
- [Overlay no Windows](.github/workflows/desktop-overlay-windows.yml) — Simula a janela do jogo para verificar a posição, a passagem de cliques e os atalhos dos painéis. O workflow monitora os arquivos ligados ao overlay e ignora `develop` e `master` nos pushes.
- [Capturas do desktop](.github/workflows/desktop-screens.yml) — Usa Playwright com WebKit em pushes que alteram os arquivos monitorados em branches com `visual` no nome.

## Créditos e licença

Este fork independente tem como base o [TrueMain original](https://github.com/ilyanfraimbault/TrueMain), de Ilyan Fraimbault.
O código segue a [PolyForm Noncommercial 1.0.0](LICENSE). Consulte as condições de uso não comercial e preserve o aviso obrigatório.

> Required Notice: Copyright 2026 Ilyan Fraimbault (https://truemain.lol)

O modelo Teacher tem [licença própria](desktop/crates/jev-local/src/teacher/LICENSE-Teacher).

Dados e arte do jogo pertencem à Riot Games. O TrueMain não é endossado pela Riot Games e não reflete as opiniões da Riot Games nem de quem esteja envolvido na produção ou no gerenciamento das propriedades da Riot Games. League of Legends e Riot Games são marcas registradas da Riot Games, Inc.
