# Sistema Owlbear 2.4.0 — lógica das correções

Este documento explica, em ordem, **o que estava quebrado**, **por que quebrava** e **como cada parte do código resolve** os três problemas relatados:

1. Os pop-ups de notificação não apareciam para os jogadores.
2. O botão de **Status** não aparecia na tela do jogador.
3. As **fichas** não funcionavam e não pareciam ser enviadas.

Nada do conteúdo da campanha (atributos, PV/PE/Mana, missões, conquistas, condições, inventário, histórico) foi removido ou teve o formato alterado. O `schemaVersion` continua **2**; apenas foram adicionados campos opcionais (`notices`, `persistent`) que versões antigas ignoram.

---

## 0. Convenção deste projeto (vale da 2.4.1 em diante)

Toda alteração publicada segue três passos obrigatórios:

1. **Versão atualizada** em `package.json` (fonte da verdade), `package-lock.json`, `public/manifest.json` e `api/health.ts`.
2. **Registro neste documento**: o que mudou, por que mudou e qual trecho do código executa a nova lógica (com uma linha nova no histórico de versões, no fim do arquivo).
3. **Build validado** (`npm run check` e `npm run build`) antes de publicar.

A partir da 2.4.1 a interface **não repete mais o número da versão escrito à mão**. `vite.config.ts` injeta `__APP_VERSION__` a partir de `npm_package_version` (o npm define essa variável ao rodar `npm run build` / `npm run dev`) e `src/shared/version.ts` expõe `APP_VERSION`:

```ts
// vite.config.ts
declare const process: { env: Record<string, string | undefined> };
const version = process.env.npm_package_version ?? "0.0.0";

export default defineConfig({ define: { __APP_VERSION__: JSON.stringify(version) } });

// src/shared/version.ts
declare const __APP_VERSION__: string;
export const APP_VERSION: string = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";
```

O rodapé da central (`V${APP_VERSION}`) e o cabeçalho da ficha (`CONEXÃO DIRETA COM A SALA · v…`) passam a acompanhar o `package.json` sozinhos. Antes, o rodapé dizia `V2.3.6` mesmo quando o código já era outro — a tela mentia sobre o que estava publicado.

---

## 1. Arquitetura depois da correção

```text
index.html      → src/admin/main.ts   Central (popover): mestre e jogador
background.html → src/background.ts   Processo de fundo: abre HUD, registra botão STATUS
hud.html        → src/hud/main.ts     Camada holográfica click-through (windows + pop-ups)
status.html     → src/status/main.ts  Ficha interativa do jogador (janela clicável)
```

Camadas compartilhadas:

| Arquivo | Responsabilidade |
|---|---|
| `src/shared/types.ts` | Contrato de dados, IDs de modal/ação, canais de broadcast, `EMPTY_STATE`. |
| `src/shared/room.ts` | Leitura/gravação do estado da sala com migração e poda de dados. |
| `src/shared/hud.ts` | Abre a HUD (tela cheia, click-through) e a janela de Status. |
| `src/shared/format.ts` | `escapeHtml`, atributos, barras, corpo da ficha, montagem da janela de ficha. |
| `src/shared/notices.ts` | Duração, prazo e filtro de destinatários das notificações. |

```mermaid
flowchart TD
    A["Owlbear inicia a extensão"] --> B["background.ts"]
    B --> C["Registra o botão STATUS (toolbar)"]
    B --> D["Abre hud.html (click-through)"]
    D --> E["HUD envia batimento a cada 4s"]
    B -->|sem batimento por 12s| D
    F["Mestre envia notificação"] --> G["broadcast NOTICE"]
    F --> H["state.notices (metadados)"]
    G --> I["HUD mostra o pop-up na hora"]
    H --> J["HUD que abrir depois mostra o pop-up restante"]
    K["Mestre salva ficha"] --> L["state.characterSheets"]
    K --> M["Janela permanente sheet-ID"]
    L --> N["central do jogador (botão STATUS)"]
    M --> O["HUD do jogador (ficha na tela)"]
    N --> P["status.html interativo"]
```

---

## 2. Problema 1 — pop-ups de notificação não apareciam

### 2.1 Causas encontradas

**Causa A — a HUD podia simplesmente não existir.**
A HUD só era aberta uma vez, em `background.ts`. Se o modal falhasse, fosse fechado pelo jogador ou o cliente recarregasse a extensão, **nada** era desenhado na tela — e não havia nenhuma tentativa de reabrir. Como as notificações só existiam dentro do iframe da HUD, elas desapareciam junto.

**Causa B — a notificação era só um evento efêmero.**
`sendNotice()` fazia apenas `broadcast`. Broadcast é uma mensagem momentânea: se a HUD estivesse fechada, recarregando ou aberta 2 segundos depois, o aviso era perdido para sempre.

**Causa C — não havia como o jogador testar/ver o aviso sem a HUD.**
Quem estava com a HUD quebrada não tinha nenhum outro lugar para ver o recado.

**Causa D — o visual não era o de "Sistema" de manhwa.**
Havia um card pequeno no canto superior direito, sem entrada dramática, sem barra de tempo e sem destaque. Mesmo quando aparecia, passava despercebido.

**Causa E — nada garantia que o próprio mestre visse o que enviou.**
O mestre depende da própria HUD para conferir o resultado, o que torna o diagnóstico impossível na prática.

### 2.2 Correções

#### a) Batimento (heartbeat) + reabertura automática

`src/hud/main.ts` anuncia a cada 4 s que está viva:

```ts
const ping = () => {
  void OBR.broadcast.sendMessage(HUD_ALIVE_CHANNEL, { playerId, at: Date.now() }, { destination: "ALL" });
};
ping();
window.setInterval(ping, 4000);
```

`src/background.ts` escuta esse canal e mantém `lastHudAlive`. Três gatilhos reabrem a HUD:

1. **Inicialização** (`ensureHud(true)`).
2. **Checagem periódica** a cada 5 s: se o último batimento tem mais de **12 s**, a camada caiu → reabre.
3. **Chegada de notificação**: se a HUD não responde, ela é reaberta antes de o pop-up ser exibido.

Proteções contra efeitos colaterais:

- `HUD_REOPEN_COOLDOWN_MS = 6000` evita reabrir enquanto a janela anterior ainda carrega.
- `HUD_MAX_ATTEMPTS = 6` interrompe tentativas automáticas em ambientes onde o modal é bloqueado (sem loop infinito).
- O batimento carrega `playerId`, então **cada cliente só cuida da própria HUD**; o batimento de outro jogador não mascara a sua.
- A janela de Status também anuncia presença (`STATUS_ALIVE_CHANNEL`), então a HUD não fica reabrindo por cima da ficha.

#### b) Notificações persistidas na sala

`RoomState` ganhou `notices: SystemNotice[]`. Ao enviar:

```ts
async function dispatchNotice(notice: SystemNotice): Promise<void> {
  await sendBroadcast({ type: "NOTICE", notice });          // 1. imediato
  previewSystemNotice(notice);                              // 2. prévia no popover do mestre
  state.notices = pruneNotices([...(state.notices ?? []), notice], 6);
  await writeRoomState(state);                              // 3. cópia curta na sala
}
```

- `pruneNotices()` (`src/shared/notices.ts`) mantém no máximo **6** avisos **ainda não vencidos**, com a mensagem limitada a 400 caracteres — assim a fila nunca estoura o limite de 24 KB dos metadados.
- Se a gravação falhar, o aviso **já foi entregue**; apenas registramos no console (o pop-up não é cancelado por um problema de armazenamento).
- A HUD roda `showNotice()` sobre `state.notices` em toda leitura de metadados. Por isso, quem abre a HUD 3 segundos depois **ainda vê o pop-up** pelo tempo restante.

#### c) Sem duplicidade e sem "fantasmas"

Cada HUD guarda os IDs já exibidos (`localStorage: sistema-owlbear:seen-notices:<playerId>`):

```ts
if (seenNotices.has(notice.id) || activeNotices.has(notice.id)) return; // j\u00e1 mostrado
const remaining = noticeExpiresAt(notice) - Date.now();
if (remaining <= 0) { markNoticeSeen(notice.id); return; }             // venceu
```

O prazo é sempre calculado a partir do `createdAt` original (`createdAt + duration`), nunca do momento em que chegou. Consequências:

- broadcast + metadados da mesma notificação = **um** pop-up;
- recarregar a HUD não repete avisos antigos;
- aba em segundo plano não acumula pop-ups vencidos (`sweepNotices()` no `visibilitychange`).

#### d) Visual "Sistema" de manhwa / Solo Leveling

O pop-up foi reescrito em `src/hud/main.ts` + `src/hud/style.css`:

```html
<article class="system-notice notice-mission">
  <span class="notice-scan"></span>            <!-- varredura luminosa -->
  <span class="notice-badge">◆</span>          <!-- losango com o tipo -->
  <div class="notice-copy">
    <span class="notice-kicker">SISTEMA · NOVA MISSÃO</span>
    <strong class="notice-title">…</strong>
    <p class="notice-message">…</p>
  </div>
  <span class="notice-drain"><i></i></span>    <!-- barra que esvazia -->
</article>
```

Cada detalhe tem função:

| Elemento | Técnica | Efeito |
|---|---|---|
| `clip-path` + borda + brilho | painel holográfico com cantos cortados | estética de "janela do Sistema" |
| `notice-scan` | gradiente animado por 2,6 s | leitura de scanner |
| `notice-badge` | losango com `place-items:center` | ícone do tipo de aviso (◆ missão, ! alerta, ✦ recompensa, i info) |
| `notice-kicker` | `@keyframes notice-glitch` | falha de sinal, 1 vez a cada 6 s |
| `notice-drain` | `animation-duration: var(--drain-ms)` | mostra exatamente quanto tempo falta |
| `notice-in` / `notice-out` | escala + opacidade + flicker | entrada e saída cinematográficas |

A pilha fica centralizada no topo (`#notice-stack`, máx. 600 px) e limita **4 pop-ups simultâneos**; ao passar disso, o mais antigo sai para abrir espaço. Existem variantes de cor por tipo (`notice-warning`, `notice-reward`, `notice-mission`, `notice-info`) e `prefers-reduced-motion` desliga as animações.

#### e) O mestre vê o que enviou

- `previewSystemNotice()` desenha a **mesma** notificação dentro do popover da central (`#system-preview`), com a mesma linguagem visual.
- Novo botão **TESTAR POP-UP DO SISTEMA** (`sendTestNotice()`) dispara um aviso de exemplo para a sala inteira. Se ele aparece no popover do mestre, o caminho de dados está funcionando.

#### f) Rede de segurança fora da HUD

A central do jogador ganhou a seção **AVISOS DO SISTEMA**, que lista os últimos 4 avisos recebidos (`recentNoticesHtml()`), lidos direto do estado da sala. Mesmo que a camada holográfica esteja indisponível em algum cliente, o jogador continua vendo o conteúdo.

---

## 3. Problema 2 — o botão de Status não aparecia para o jogador

### 3.1 Causas

**Causa A — botão inalcançável.** O CSS da HUD tinha regras prontas para `#player-status-toggle` e `#player-status-panel`, mas **nenhum código criava esses elementos**. O visual existia só no papel.

**Causa B — a HUD não aceita cliques por projeto.** A camada é aberta com `disablePointerEvents: true`; sem isso o iframe cobre o tabuleiro e o jogo fica sem interação. Portanto qualquer botão "flutuante" dentro da HUD seria decorativo.

**Causa C — a central do jogador escondia o botão ao se redesenhar.** O estado de aberto/fechado não era lembrado e a ficha aparecia (ou não) sem um controle claro.

**Causa D — identificação frágil do jogador.** `renderLocked()` procurava a ficha em `players[0].id`, ou seja, "o primeiro da lista", e não o ID real do participante.

### 3.2 Correções

#### a) Botão STATUS de verdade na tela (barra de ferramentas)

`src/background.ts` registra uma ação nativa do Owlbear:

```ts
await OBR.tool.createAction({
  id: STATUS_ACTION_ID,                 // com.projetosistema.owlbear/status-action
  icons: [{ icon: statusIcon(), label: "Status do personagem" }],
  onClick: () => { void openSheet(); },
});
```

- O ícone é `public/status-icon.svg` (carta/atributos), servido pelo próprio domínio da extensão.
- A ação aparece na barra de ferramentas para **todos** os participantes e é clicável de verdade, porque é um botão do Owlbear — não do iframe.
- `statusIcon()` resolve o caminho absoluto com `new URL("status-icon.svg", window.location.href)`.

#### b) Janela de ficha interativa (`status.html`)

Nova superfície, aberta por `openStatus()`:

```ts
await OBR.modal.open({
  id: STATUS_MODAL_ID,
  url: "/status.html",
  width: 430,
  height: 620,
  hideBackdrop: true,
  hidePaper: true,
  // sem disablePointerEvents: aqui os cliques são necessários
});
```

`src/status/main.ts` monta a ficha:

- cabeçalho "⸢ SISTEMA ⸥ · FICHA DO PERSONAGEM" e botão **×**;
- nome, classe e nível;
- barras de **PV / PE / MANA** (`percentOf()` limita 0–100 e evita divisão por zero);
- grade dos seis atributos (FOR/DES/CON/INT/SAB/CAR);
- EXP, pontos de atributo, esquiva passiva e redução de dano;
- ocupações e data da última atualização;
- rodapé com **ABRIR HUD** e **FECHAR**;
- atualização ao vivo por `OBR.room.onMetadataChange`, sem fechar e reabrir.

Enquanto ela está aberta, só atualiza o próprio conteúdo; o `background` é avisado pelo batimento `STATUS_ALIVE_CHANNEL` e não reabre a HUD por cima.

#### c) Central do jogador com botão e ficha completos

`renderLocked()` foi reescrito:

- `myPlayerId` vem de `OBR.player.getId()` (via `loadPlayers()`), nunca de "posição na lista";
- botão **STATUS DO PERSONAGEM** com `aria-expanded`/`aria-controls`;
- painel `#player-status-card` começa oculto e **permanece aberto** entre atualizações (`statusPanelOpen` é módulo, não DOM);
- botão **ABRIR FICHA EM JANELA** (abre `status.html`) e **REABRIR HUD**;
- botão compacto **STATUS** também no cabeçalho;
- card da ficha com barras, atributos, recursos e ocupações (`sheetPanelHtml()`);
- se não houver ficha, aparece um aviso claro em vez de "nada".

Todos os valores passam por `escapeHtml()` e por `Number(...) || 0`, então uma ficha com campo faltando **não derruba** mais a central.

---

## 4. Problema 3 — a ficha não funcionava e não era enviada

### 4.1 Causas

**Causa A — a ficha expirava em 7 segundos.**
`saveSheet()` criava a janela com `durationSeconds: 7`. A ficha aparecia por sete segundos e desaparecia — exatamente o sintoma de "não funciona / não foi enviada".

**Causa B — o ID da ficha era bloqueado para sempre.**
A HUD guardava em `localStorage` uma lista de IDs fechados/expirados e nunca liberava. Como a janela da ficha tem ID **fixo** (`sheet-<playerId>`), depois do primeiro vencimento **nenhuma** atualização futura daquele jogador voltava a aparecer, mesmo com `createdAt` novo.

**Causa C — duração inexistente na progressão.**
`grantProgress()` chamava `durationOf("#progress-duration")`, mas esse campo não existe no formulário: caía no padrão de 7 s e, somado à Causa B, matava a janela de progressão de vez.

**Causa D — dados de outro participante no formulário.**
`loadSheet()` retornava sem fazer nada quando o participante selecionado não tinha ficha, deixando na tela os valores do participante anterior. Salvar em seguida gravava a ficha errada.

**Causa E — nenhuma confirmação.**
Não havia retorno visual na HUD do jogador, então era impossível saber se a ficha havia chegado.

### 4.2 Correções

#### a) Janela permanente

`SystemWindow` ganhou `persistent?: boolean`, e a ficha é publicada por `sheetWindow()` (`src/shared/format.ts`):

```ts
{
  id: `sheet-${sheet.playerId}`,
  createdAt: Date.now(),
  durationSeconds: 0,
  persistent: true,     // não expira por tempo
  closable: true,       // o jogador fecha quando quiser
  pinned: true,
}
```

Na HUD, `isPersistent()` decide se há temporizador:

```ts
const shown = visible.filter(item =>
  !isSuppressed(item) && (isPersistent(item) || createdAt + duração > agora));
```

A ficha fica na tela (canto inferior direito, `#status-stack`) até o jogador fechar ou até o mestre publicar uma versão nova.

#### b) Fim do bloqueio permanente por ID

O `Set<string>` de IDs fechados virou um mapa **ID → `createdAt` da versão fechada**:

```ts
function isSuppressed(item: SystemWindow): boolean {
  const closedAt = closedWindows.get(item.id);
  return closedAt !== undefined && closedAt >= Number(item.createdAt || 0);
}
```

E, ao receber uma publicação nova:

```ts
if (closedAt !== undefined && closedAt < Number(item.createdAt || 0)) {
  closedWindows.delete(item.id);   // versão nova libera a janela
}
```

Leitura de dados antigos (lista de strings) continua funcionando na migração de `loadClosedWindows()`. Resultado: cada vez que o mestre salva, a ficha do jogador volta a aparecer — mesmo que ele tenha fechado a anterior.

#### c) Progressão também permanente

`grantProgress()` agora usa `durationSeconds: 0, persistent: true` e monta o corpo com quebras de linha reais (`\n`, antes estava com `\\n` literal, o que mostrava "backslash n" no texto).

#### d) `loadSheet()` limpa o formulário

```ts
if (!sheet) {
  document.querySelector<HTMLFormElement>("#sheet-form")?.reset();
  if (select) select.value = playerId;   // reset não troca o participante escolhido
  setValue("#sheet-level", "1");
  setValue("#sheet-prof", "+2");
  return;
}
```

Detalhe importante: `form.reset()` volta o `<select>` para a primeira opção; por isso o valor é **restaurado** logo depois. Assim, editar um jogador sem ficha nunca herda dados de outro.

#### e) Confirmação imediata ao jogador

`saveSheet()` passa a disparar, além da janela:

```ts
const notice = { id: id(), title: "FICHA ATUALIZADA",
  message: `${sheet.characterName} · Nível ${level}${sheet.className ? ` · ${sheet.className}` : ""}`,
  kind: "INFO", duration: 8000, createdAt: Date.now(), recipientIds: [playerId] };
```

Com isso o jogador recebe o pop-up "FICHA ATUALIZADA" e vê a ficha permanentemente.

#### f) Reenvio manual e ordem de gravação

- Novo botão **Reenviar** em cada ficha salva (`pushSheet()`) recria a janela com `createdAt` novo a partir do estado da sala (`sheetWindowFor()`), útil quando o jogador fechou a janela.
- `saveSheet()` grava **primeiro** nos metadados (fonte da verdade) e só depois publica para as HUDs. Se a gravação falhar, o erro aparece no toast em vez de dar a falsa impressão de envio.

---

## 5. Fluxos completos

### Notificação

1. Mestre preenche título, mensagem, tipo e duração.
2. `sendNotice()` monta o `SystemNotice` com `createdAt = Date.now()`.
3. `dispatchNotice()`: broadcast → prévia local → fila `state.notices` → metadados.
4. Cada HUD recebe por broadcast e mostra na hora; quem estava offline/reabriu lê `state.notices`.
5. `noticeExpiresAt()` define o fim; a barra esvazia e o card sai com `leaving`.

### Ficha

1. Mestre escolhe o participante; `loadSheet()` carrega os valores (ou limpa tudo).
2. **SALVAR FICHA E ENVIAR STATUS** → `saveSheet()` valida, atualiza `characterSheets`, cria a janela permanente e a notificação.
3. Gravação nos metadados → `publishWindow()` → `NOTICE`.
4. HUD do jogador: janela permanente no canto inferior + pop-up.
5. Central do jogador: `renderLocked()` mostra a ficha sob o botão **STATUS**; a janela interativa completa abre pelo botão da toolbar ou por **ABRIR FICHA EM JANELA**.

### Recuperação

- HUD fechada/caída → batimento ausente por 12 s → reabre.
- Notificação com HUD fechada → reabre antes e, se não abrir, o aviso fica na fila.
- Ficha fechada pelo jogador → **Reenviar** na central do mestre, ou o próximo salvamento.
- Central vazia → seção **AVISOS DO SISTEMA** e mensagem "sem ficha registrada" explicam o estado.

---

## 6. Arquivos alterados

| Arquivo | O que mudou |
|---|---|
| `src/shared/types.ts` | `notices` no estado, `persistent` nas janelas, `recipientIds` nas notificações, canais de batimento, IDs de modal/ação. |
| `src/shared/notices.ts` | **novo** — duração, prazo, destinatários e poda das notificações. |
| `src/shared/format.ts` | **novo** — `escapeHtml`, atributos, `percentOf`, corpo e janela da ficha. |
| `src/shared/room.ts` | Migração tolerante, poda de notificações, espelho em memória do que foi gravado. |
| `src/shared/hud.ts` | `openHud()` idempotente, `openStatus()`/`closeStatus()`. |
| `src/background.ts` | Batimento da HUD, reabertura automática, botão STATUS na toolbar, reação a notificações. |
| `src/hud/main.ts` | Pop-ups estilo Sistema, dedupe, pilhas separadas, janelas persistentes, correção do bloqueio por ID. |
| `src/hud/style.css` | Visual manhwa do pop-up, layout das pilhas, `prefers-reduced-motion`. |
| `src/status/main.ts` + `src/status/style.css` + `status.html` | **novos** — ficha interativa do jogador. |
| `src/admin/main.ts` | Central do jogador reescrita, ficha persistente, reenvio, teste de pop-up, `loadSheet()` seguro, `initialize()` unificado. |
| `src/admin/style.css` | Estilos da ficha na central, avisos recentes e prévia do pop-up. |
| `src/shared/version.ts` | **novo** — expõe `APP_VERSION` injetada pelo Vite (2.4.1). |
| `vite.config.ts` | `status.html` como quinta entrada de build e `define: __APP_VERSION__` a partir do `package.json` (2.4.1). |
| `public/status-icon.svg` | **novo** — ícone do botão STATUS. |
| `public/manifest.json`, `package.json`, `api/health.ts` | Versão 2.4.0 e descrição. |
| `.gitignore` | **novo** — `node_modules/`, `dist/`, `.vercel/`. |

---

## 7. Como testar

1. `npm install` → `npm run build` (ou `npm run check`).
2. Publique o `dist` (Vercel) e recarregue a extensão no Owlbear.
3. Entre com dois navegadores (mestre e jogador).
4. No mestre: **FICHA DE PERSONAGEM** → escolher participante → preencher → **SALVAR FICHA E ENVIAR STATUS**. Conferir:
   - pop-up "FICHA ATUALIZADA" na tela do jogador;
   - janela `FICHA — <nome>` no canto inferior direito do jogador;
   - botão **STATUS** na toolbar do jogador abrindo a ficha completa;
   - fechar a ficha no jogador e usar **Reenviar** no mestre → a ficha volta.
5. No mestre: **NOTIFICAÇÃO RÁPIDA** → **TESTAR POP-UP DO SISTEMA**. O pop-up deve aparecer no topo da tela de todos, com barra esvaziando e saída automática.
6. Fechar a HUD do jogador e enviar outro aviso: a HUD volta e o pop-up aparece.
7. Reabrir o Owlbear de um jogador alguns segundos depois de um aviso curto: os avisos ainda válidos aparecem; os vencidos não.

## 8. Limites conhecidos

- A HUD é click-through por decisão de projeto (`disablePointerEvents: true`). Toda interação vive no popover da extensão e na janela de Status.
- A seleção de destinatários filtra a **exibição**; os metadados da sala são compartilhados, então não é um mecanismo de sigilo.
- O estado da sala tem limite prático de 24 KB; por isso a fila de notificações é curta e podada automaticamente.
- O limite de EXP por nível continua sob controle do mestre (não há fórmula automática).

---

## 9. Histórico de versões

| Versão | O que entrou |
|---|---|
| **2.4.1** | Versão da interface passou a ser injetada pelo Vite (`__APP_VERSION__` ← `npm_package_version`), com `src/shared/version.ts` e uso no rodapé da central e no cabeçalho da ficha. Convenção de versionamento + changelog documentada neste arquivo (seção 0). |
| **2.4.0** | Pop-ups do Sistema no estilo manhwa/Solo Leveling; batimento e reabertura automática da HUD; fila de notificações nos metadados; botão **STATUS** na barra de ferramentas; janela interativa `status.html`; fichas e progressão persistentes; fim do bloqueio permanente por ID; reenvio de ficha; `loadSheet()` seguro; prévia e botão de teste do pop-up; `.gitignore`. |
| 2.3.6 | Versão anterior: notificações dependiam de uma HUD sempre aberta, botão de status sem elemento correspondente e ficha expirando em 7 s. |
