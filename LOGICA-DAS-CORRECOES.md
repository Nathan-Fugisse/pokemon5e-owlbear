# Sistema Owlbear 2.3.6 — lógica da correção

Este documento descreve a arquitetura original preservada e as correções aplicadas nesta cópia.

## 1. Arquitetura original

A extensão tem três superfícies que trabalham juntas:

- `index.html` carrega `src/admin/main.ts`: central administrativa exibida no popover da extensão. O código consulta `OBR.player.getRole()` para decidir se mostra a central do mestre ou a central individual do jogador.
- `background.html` carrega `src/background.ts`: processo em segundo plano. Depois de `OBR.onReady`, sincroniza o nome do perfil em metadados do jogador e chama `openHud()`.
- `hud.html` carrega `src/hud/main.ts`: camada visual transparente sobre o tabuleiro. Ela lê os metadados da sala e escuta mensagens de broadcast para apresentar janelas e notificações.
- `src/shared/types.ts` define o contrato de dados (fichas, janelas, notificações, missões, inventário etc.).
- `src/shared/room.ts` centraliza leitura e gravação do estado compartilhado da sala.
- `src/shared/hud.ts` abre a HUD em modal de tela cheia com `disablePointerEvents: true`, para a camada visual não bloquear a interação normal com o tabuleiro.

O mestre grava o estado persistente da campanha nos metadados da sala. Quando publica uma notificação rápida, também envia um broadcast no canal `BROADCAST_CHANNEL`. A HUD de cada participante recebe a mensagem e renderiza localmente a interface.

## 2. Correção: botão Status do jogador

Arquivo: `src/admin/main.ts`, função `renderLocked()`.

Antes, a central do jogador mostrava os dados da ficha diretamente, sem um controle dedicado para abrir/fechar o painel. Isso fazia o acesso parecer removido e não oferecia a interação solicitada.

Agora:

1. A central mostra o botão `STATUS DO PERSONAGEM`.
2. O painel `#player-status-card` começa oculto (`hidden`).
3. O clique no botão alterna `hidden` e atualiza `aria-expanded`, que comunica o estado do controle a tecnologias assistivas.
4. O botão `FECHAR` recolhe o painel.
5. Os valores continuam vindo da ficha associada ao ID do participante atual, obtida na lista carregada por `loadPlayers()`.
6. O botão `REABRIR HUD` chama novamente `openHud()` caso o participante tenha fechado a camada visual.

A ficha não é duplicada nem gravada novamente ao abrir o painel. É apenas uma visualização dos dados já salvos pelo mestre: nome, nível, classe, PV, PE, Mana, EXP, esquiva, redução de dano, seis atributos e três ocupações.

## 3. Correção: HUD e sincronização

A inicialização original em `src/background.ts` já era responsável por abrir a HUD em cada cliente Owlbear. Foi preservada: `OBR.onReady()` inicia `initialize()`, `syncProfileName()` atualiza o metadado de nome e `openHud()` abre `/hud.html`.

Na central do jogador foi adicionado um controle explícito para reabrir a HUD. Isso dá ao participante uma recuperação manual sem exigir que o mestre apague ou recrie qualquer objeto da cena.

A HUD lê o estado inicial por `readRoomState()`, acompanha `OBR.room.onMetadataChange()` para receber alterações persistidas e acompanha `OBR.broadcast.onMessage()` para receber eventos imediatos. A filtragem `visibleToPlayer()` respeita `recipients === "all"` ou a presença do ID do participante em `recipientIds`.

## 4. Correção: notificações rápidas com desaparecimento automático

Arquivo: `src/hud/main.ts`, função `renderNotice()`.

O mestre define a duração em milissegundos na central (4.000, 7.000 ou 12.000). A notificação carrega `createdAt`, que representa o instante em que foi enviada.

A HUD agora calcula:

`expiresAt = createdAt + duration`

E em seguida:

`remaining = expiresAt - Date.now()`

- Se `remaining` for zero ou negativo, a notificação já venceu e não é exibida. Isso evita que uma mensagem antiga reapareça depois de atraso de rede ou reconexão.
- Se ainda estiver válida, a notificação é adicionada ao DOM e recebe um temporizador para o instante de expiração.
- Quando vence, recebe a classe `leaving`, que executa a animação CSS de saída; após 350 ms, o elemento é removido do DOM.
- O prazo absoluto é guardado em `data-expires-at`. Quando a aba volta a ficar visível, `clearExpiredNotices()` remove qualquer notificação cujo prazo já passou, cobrindo atrasos de temporizadores causados por abas em segundo plano.
- A duração é limitada a 1–30 segundos para evitar valores inválidos ou temporizadores excessivos.

A remoção é local em cada HUD receptora. Portanto, não depende do mestre excluir objetos da cena e não apaga a mensagem persistida ou o histórico da campanha.

## 5. Correção: janelas da HUD

A função `render()` já calculava o vencimento das janelas persistentes usando `createdAt` e `durationSeconds`. A lógica foi mantida: cada participante agenda seu temporizador local usando o instante original de publicação, em vez de reiniciar a contagem toda vez que chegam metadados novos.

Também foi restaurado o botão visual de fechar para janelas com `closable: true`. O evento delegado no elemento raiz identifica `data-close-window`, chama `closeWindow(id)`, registra o fechamento local e cancela o temporizador correspondente. Janelas não fecháveis não recebem o botão.

O fechamento local não solicita ao mestre a exclusão do registro global. Assim, a ação de um jogador não remove a janela da campanha para todos os outros participantes.

## 6. Correção de preservação de dados

Arquivo: `src/admin/main.ts`, função `initialize()`.

Foi removido um bloco de inicialização que filtrava as janelas para manter apenas as de categoria `STATUS` e substituía missões, conquistas, condições, inventário e histórico por arrays vazios. Esse comportamento poderia apagar dados legítimos da campanha ao abrir a central do mestre.

A inicialização agora carrega participantes e renderiza a central sem fazer limpeza destrutiva automática. Dados antigos permanecem no estado da sala.

## 7. Fluxo completo de uso

1. Owlbear inicia a extensão em cada participante.
2. `background.ts` abre a HUD transparente e sincroniza o nome do perfil.
3. O mestre abre a central, cria uma ficha e a salva em `characterSheets` com `playerId`.
4. O mestre publica janelas ou notificações. O estado persistente é gravado nos metadados; eventos imediatos são enviados pelo canal de broadcast.
5. Cada HUD recebe o evento, verifica se o participante é destinatário e desenha a interface.
6. Notificações rápidas expiram com base no horário original de envio. Janelas persistentes expiram com base em `createdAt + durationSeconds`.
7. O jogador abre a central pelo ícone da extensão, usa `STATUS DO PERSONAGEM` para consultar sua ficha e `REABRIR HUD` se precisar restaurar a camada visual.

## 8. Arquivos alterados

- `src/admin/main.ts`: botão Status, painel recolhível, reabertura manual da HUD e remoção da limpeza destrutiva dos dados.
- `src/hud/main.ts`: expiração robusta das notificações, limpeza após retorno à aba, e botão de fechar condicionado a `closable`.

Os contratos de dados, o formato dos metadados e as demais funcionalidades do projeto foram mantidos.

## 9. Verificação

Foi tentada a instalação das dependências com `npm ci`, mas o processo excedeu o tempo disponível no ambiente. A checagem `tsc --noEmit` não pôde concluir porque as dependências de desenvolvimento (incluindo `vite/client`) não ficaram instaladas. Portanto, as alterações foram revisadas estaticamente, mas este pacote não deve ser considerado como tendo passado por build automatizado neste ambiente.
