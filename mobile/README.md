# TrueMain para Android

Use o celular para entrar na fila, responder à partida encontrada e escolher seu campeão. O celular envia os comandos pela rede local ao TrueMain do computador, que os repassa ao cliente do League of Legends. Mantenha os dois abertos no computador enquanto usa o celular.

[Instalação](#instalação) · [Pareamento](#pareamento) · [Da fila à partida](#da-fila-à-partida) · [Privacidade e permissões](#privacidade-e-permissões) · [Problemas comuns](#problemas-comuns) · [Desenvolvimento](#desenvolvimento)

## Instalação

1. Instale o [TrueMain para macOS ou Windows](../README.md#instalação) e entre na sua conta pelo cliente do League.
2. Em um celular com **Android 8.0 ou posterior**, baixe o [TrueMain-Android.apk](https://github.com/baku01/TrueMain-app/releases/download/android-latest/TrueMain-Android.apk) da [release Android](https://github.com/baku01/TrueMain-app/releases/tag/android-latest).
3. Abra o arquivo e confirme a instalação. Se o Android pedir permissão para instalar [apps de outras fontes](https://support.google.com/android/answer/9457058?hl=pt-BR), confira a origem e autorize apenas o app que abriu o APK.

## Pareamento

1. Conecte o celular ao Wi-Fi da mesma rede local do computador.
2. No computador, abra **Configurações → Integrações → Celular** e ative **Deixar meu celular controlar o cliente**. Se o sistema pedir para permitir conexões de entrada, confira se está na sua rede de confiança.
3. Clique em **Parear um celular**. No Android, toque em **Escanear o QR code** e aponte a câmera para a tela.
4. Confira o nome do computador no topo do app. O celular guarda o vínculo e tenta se reconectar nas próximas vezes.

**Sem leitor de QR Code?** No computador, use **Copiar link**. Transfira o link em particular para o seu celular, cole no campo de pareamento e toque em **Parear**. Também é possível abrir o link lido pela câmera do sistema. Cada código expira e só serve para um pareamento.

## Da fila à partida

- Em **Jogar**, escolha um modo disponível ou entre por convite. Na sala, defina as rotas quando a fila permitir. Se for o líder, toque em **Encontrar partida**.
- Deixe o app à vista. Quando aparecer **Partida encontrada!**, toque em **Aceitar** ou **Recusar** dentro do prazo. Se preferir decidir pelo celular, desative **Aceitar a partida automaticamente** no desktop, em **Configurações → Seleção de campeões**.
- Em **Seleção**, escolha ou bana um campeão na sua vez. Conforme o modo, você pode propor trocas, usar o banco do ARAM, trocar os feitiços de lugar, escolher a skin e editar runas.
- Em **Builds**, filtre por rota ou procure um campeão. Compare vitória, escolha e banimento. Abra a ficha para ver a ordem de compra e de habilidades. Antes de tocar em **Aplicar runas no cliente**, [confira o aviso sobre a substituição de páginas](../README.md#primeiros-passos).
- Em **Partida**, confira placar e objetivos. Em **Início**, toque numa partida do histórico para abrir os detalhes. O tema acompanha o desktop e fica salvo no celular.

### Atualizações

O app procura atualizações ao iniciar. Depois do pareamento, você também pode usar **Mais opções → Procurar atualizações**.
Toque em **Atualizar** para baixar o APK. O app compara o SHA-256 do arquivo com o valor publicado no GitHub e abre o instalador do Android. Se o sistema pedir autorização para instalar pelo TrueMain, volte ao app depois de concedê-la e toque em **Instalar**.

## Privacidade e permissões

- **Reconexão** — Com a integração ligada, o desktop escuta na porta TCP `42719`. O celular tenta primeiro os endereços salvos. Se não conseguir se conectar, pode procurar o computador na rede local por HTTP, sem criptografia. Nessa busca, o desktop informa seu nome e a versão do protocolo.
- **Identificação do celular** — Ao abrir uma conexão, tanto no pareamento quanto na reconexão, o app envia em texto claro um identificador aleatório que gera e guarda no celular. Ele usa o mesmo identificador nas próximas conexões. No pareamento, o app envia o fabricante, o modelo e a plataforma (Android) pelo canal já cifrado.
- **Dados do League** — O celular pareado pode ler a lista de amigos e a disponibilidade de cada um ao abrir **Convidar amigos**, além do histórico de partidas da conta em **Início**. Os dados do cliente e os comandos trafegam pelo canal cifrado. O desktop só encaminha as operações permitidas pelo protocolo.
- **Vínculo** — O Android Keystore protege a chave usada para guardar o segredo do celular. Não compartilhe o QR Code nem o link. Para revogar o acesso de um aparelho, clique na lixeira ao lado do nome em **Celulares pareados** no desktop e confirme. Para remover o vínculo local, use **Mais opções → Desparear este computador** no Android.
- **Internet** — O celular consulta o Lolalytics diretamente para a tier list e as builds de Esmeralda+ em todas as regiões. A consulta de build usa campeão e rota. O app também baixa recursos do Data Dragon e do Community Dragon e consulta o GitHub para atualizações. O patch escolhido no desktop não controla essas consultas.
- **Permissões** — O app usa internet, informações da rede e do Wi-Fi, vibração e a permissão para solicitar instalação de APKs. O leitor de QR Code é do Google Play Services. O TrueMain não pede acesso direto à câmera.

## Problemas comuns

| O que aparece | Como resolver |
| --- | --- |
| Código vencido ou já usado | Gere outro em **Parear um celular** e use o novo código ou link. |
| Computador inacessível | Verifique se o desktop está aberto e a integração está ligada. Conecte-se ao Wi-Fi e confira se a rede permite comunicação entre os dispositivos e entrada na porta TCP `42719`. Toque em **Tentar de novo**. |
| Não foi possível confirmar o computador | Verifique o aparelho na lista **Celulares pareados**. Se o vínculo tiver sido removido ou a chave do computador tiver mudado, leia um novo QR Code. |
| Conectado, mas sem acesso à fila | Confira se o League está aberto e conectado no computador. Verifique se há modos disponíveis e quem é o líder da sala. |
| A fila funciona, mas faltam builds ou imagens | Confira também o acesso do celular à internet. A comunicação com o cliente usa a rede local e pode continuar funcionando sem esses dados externos. |

## Desenvolvimento

O app é nativo, em Kotlin e Jetpack Compose. O [CI](../.github/workflows/android-build.yml) usa JDK 21. O [módulo Android](app/build.gradle.kts) compila com o SDK 37.2 e aceita dispositivos a partir da API 26.

### Onde está o código

- [Interface](app/src/main/java/lol/truemain/mobile/ui) e [sessão](app/src/main/java/lol/truemain/mobile/session) acompanham o cliente. A pasta [data](app/src/main/java/lol/truemain/mobile/data) reúne o catálogo e as consultas ao Lolalytics.
- [Conexão](app/src/main/java/lol/truemain/mobile/link) cuida do WebSocket, do pareamento e da reconexão. [PairingStore](app/src/main/java/lol/truemain/mobile/store/PairingStore.kt) guarda a identidade e o vínculo.
- O [protocolo em Rust](../desktop/crates/phone-link) define as operações permitidas. A [integração no desktop](../desktop/src-tauri/src/phone_link) encaminha os pedidos e eventos. [VectorsTest](app/src/test/java/lol/truemain/mobile/link/VectorsTest.kt) compara a implementação Kotlin com os [vetores de referência](app/src/test/resources/link-vectors.json). O [teste Rust](../desktop/crates/phone-link/tests/vectors.rs) confere a cópia do Android.

### Testes e APK

Com o SDK instalado e o JDK configurado, os comandos abaixo partem de `mobile/`.

```sh
./gradlew :app:testDebugUnitTest --tests 'lol.truemain.mobile.link.VectorsTest'
./gradlew :app:testDebugUnitTest
./gradlew :app:assembleDebug
./gradlew :app:assembleRelease
```

A tarefa de testes sem filtro inclui [ScreenshotTest](app/src/test/java/lol/truemain/mobile/screens/ScreenshotTest.kt). Ele usa Robolectric e Roborazzi, depende de rede e grava PNGs em `mobile/screenshots/`. O CI separa essa classe em um job não bloqueante e publica as imagens como artefato. Os demais testes unitários e a montagem do APK ficam no job obrigatório.

Os APKs ficam em `app/build/outputs/apk/debug/` e `app/build/outputs/apk/release/`. O build de release usa R8. Sem `ANDROID_KEYSTORE_FILE`, o Gradle assina com a chave de debug. A publicação do APK em `android-latest` fica restrita à `main`.

[Voltar ao guia principal](../README.md) · [Créditos, licença e aviso da Riot](../README.md#créditos-e-licença)
