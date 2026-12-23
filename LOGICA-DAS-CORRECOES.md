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
3. **Build validado** (`npm run check` e `npm run build`) antes de publicar. Desde a 2.4.2 esse passo inclui o **validador de manifest** (`npm run check:manifest`), que roda automaticamente dentro de `check` e de `build`.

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
| `src/shared/notices.ts` | **novo** — duração, prazo, destinatários e poda das notificações; **2.4.3** — `categoryGlyph()` compartilhado com a HUD. |
| `src/shared/format.ts` | **novo** — `escapeHtml`, atributos, `percentOf`, corpo e janela da ficha; **2.4.4** — `findSheet()` com segunda via por nome e `normalizeName()`. |
| `src/shared/room.ts` | Migração tolerante, poda de notificações, espelho em memória do que foi gravado; **2.5.0** — leitura com novas tentativas e papel em cache (`currentRole`/`rememberRole`). |
| `src/shared/hud.ts` | `openHud()` idempotente, `openStatus()`/`closeStatus()`. |
| `src/background.ts` | Batimento da HUD, reabertura automática, botão STATUS na toolbar, reação a notificações. |
| `src/hud/main.ts` | **2.4.3** — construtor único `card()` para pop-ups, janelas e fichas; `windowCard()`/`sheetCardBody()`; glifo por categoria vindo de `categoryGlyph()`. Antes: dedupe, pilhas separadas, janelas persistentes. |
| `src/hud/style.css` | **2.4.3** — reescrito sobre a base `.sys-*` (card único, scan, badge, drain, mini-ficha, temas por variável). Antes: visual manhwa só do pop-up. |
| `src/status/main.ts` + `src/status/style.css` + `status.html` | **novos** — ficha interativa do jogador; **2.4.3** — badge em losango; **2.4.4** — vínculo por nome, estado vazio explicativo, **ATUALIZAR** e lista de fichas para o mestre. |
| `src/admin/main.ts` | **2.4.3** — JANELAS ATIVAS em mini-card (badge + kicker + corpo). Antes: central reescrita, ficha persistente, reenvio, teste de pop-up, `loadSheet()` seguro, `initialize()` unificado. |
| `src/admin/style.css` | Estilos da ficha na central, avisos recentes e prévia do pop-up. |
| `src/shared/version.ts` | **novo** — expõe `APP_VERSION` injetada pelo Vite (2.4.1). |
| `scripts/check-manifest.mjs` | **novo** — valida o manifest nos limites do Owlbear antes do build (2.4.2). |
| `src/shared/diagnostics.ts` | **novo** — batimentos, último erro e relatório de diagnóstico (2.4.2). |
| `src/shared/sdk.ts` | **novo (2.5.0)** — `retry()` para chamadas do SDK que podem estourar o timeout de 5 s. |
| `index.html` | Bloco de boot visível; aviso automático fora do Owlbear (2.4.2). |
| `vercel.json` | CORS para todas as rotas, mantendo o `Content-Type` de JSON no manifest (2.4.2). |
| `src/background.ts` | Reabertura de HUD conservadora: 25 s de tolerância, 2 tentativas, notificação não força (2.4.2); **2.5.0** — fecha a ficha quando ela pede (`CLOSE_STATUS`) e guarda o papel em memória. |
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

## 9. Versão 2.4.2 — a extensão que parou de carregar

### 9.1 O sintoma

No Owlbear, o card da extensão aparecia como **“Unable to load extension”** e nada mais funcionava: sem popover, sem HUD, sem ficha. Ao mesmo tempo, tudo parecia certo no navegador:

| Verificação no navegador | Resultado |
|---|---|
| `https://pokemon5e-owlbear.vercel.app/manifest.json` | 200, JSON válido, `version: 2.4.1` |
| `https://pokemon5e-owlbear.vercel.app/icon.svg` | 200, ícone renderizando |
| `https://pokemon5e-owlbear.vercel.app/assets/main-*.js` | 200, bundle novo publicado |
| Deploy do Vercel | concluído, sem erro |

Ou seja: **o problema não era o site, nem o código da extensão, nem CORS** — era o conteúdo de um campo do manifest.

### 9.2 A causa

Ao tentar recadastrar a extensão, o próprio Owlbear devolveu a mensagem exata:

```text
"description" length must be less than or equal to 128 characters long
```

Na 2.4.1 a descrição foi reescrita e ficou com **133 caracteres**:

```json
"description": "Sistema RPG holográfico com fichas, progressão, missões e inventário. Pop-ups do Sistema estilo manhwa e ficha interativa do jogador."
```

A 2.3.6 usava 88 caracteres e passava. O Owlbear valida o manifest por esquema **antes** de qualquer outra coisa: se um único campo viola um limite, a extensão inteira é recusada — ele nem tenta carregar `background.html` nem o popover. Por isso o sintoma parecia “quebrou tudo”.

### 9.3 A correção

```json
"description": "Sistema RPG holográfico com fichas, atributos e pop-ups estilo manhwa para Owlbear Rodeo."
```

89 caracteres, 39 de folga em relação ao limite.

### 9.4 A trava: validador de manifest no build

Erro de um caractere não pode depender de olho humano. `scripts/check-manifest.mjs` roda antes de compilar:

```jsonc
// package.json
"check:manifest": "node scripts/check-manifest.mjs --plain",
"check": "npm run check:manifest && tsc --noEmit",
"build": "npm run check:manifest && tsc --noEmit && vite build"
```

O que ele valida:

| Regra | Por quê |
|---|---|
| JSON válido e campos obrigatórios (`name`, `version`, `manifest_version`, `author`, `icon`, `action`) | Manifest incompleto é recusado do mesmo jeito. |
| `manifest_version === 1` | Único valor aceito hoje pelo Owlbear. |
| `version` em `x.y.z` | O Owlbear compara versões para atualizar a extensão. |
| **`description` ≤ 128 caracteres** | Foi exatamente esta a regressão da 2.4.1. |
| `name` ≤ 50, `author` ≤ 50, `action.title` ≤ 32 | Limites preventivos (avisos, não erro). |
| `icon`, `background_url`, `action.popover` apontam para arquivos existentes | URL quebrada também derruba o carregamento. |
| versão do `manifest.json` igual à do `package.json` | Evita publicar 2.4.2 dizendo 2.4.1. |

Saída real do validador nos dois cenários:

```text
manifest: INVÁLIDO — o Owlbear recusaria a extensão
  ✗ "description" tem 133 caracteres; o Owlbear aceita no máximo 128.   → exit 1

manifest OK — versão 2.4.2, descrição com 89/128 caracteres              → exit 0
```

Como esse passo está dentro de `npm run build` (que é o `buildCommand` do Vercel), um manifest inválido **falha o deploy** e o Vercel mantém a última versão boa no ar. Antes, o deploy “dava certo” e a extensão é que quebrava.

### 9.5 CORS liberado em todas as rotas

Antes o cabeçalho só existia em `/manifest.json`:

```json
{ "source": "/manifest.json", "headers": [{ "key": "Access-Control-Allow-Origin", "value": "*" }] }
```

Agora ele vale para qualquer rota (o `Content-Type` de JSON continua restrito ao manifest, para não estragar JS/CSS):

```json
{ "source": "/(.*)", "headers": [
  { "key": "Access-Control-Allow-Origin", "value": "*" },
  { "key": "Access-Control-Allow-Methods", "value": "GET,HEAD,OPTIONS" } ] }
```

Isso elimina a dúvida de CORS quando o Owlbear valida ícone ou outros recursos por `fetch`.

### 9.6 Fim da “tela vazia” (boot visível)

`index.html` deixou de ter `<div id="app"></div>` vazio. Agora existe um bloco de boot que **só desaparece quando a central renderiza de verdade**:

```html
<div id="app">
  <main class="boot" id="boot">
    <div class="boot-mark">M</div><h1>SISTEMA</h1>
    <p class="boot-status" id="boot-status">Conectando à sala…</p>
    <p class="boot-hint">Esta central só funciona dentro do Owlbear Rodeo…</p>
  </main>
</div>
```

E, se em 6 s o `OBR.onReady` não disparar (página aberta numa aba comum), o texto muda sozinho:

```ts
window.setTimeout(() => {
  const boot = document.querySelector("#boot");
  if (!boot) return;                       // a central já renderizou
  document.querySelector("#boot-status").textContent = "Sem resposta do Owlbear…";
}, 6000);
```

Antes, abrir a URL fora do Owlbear mostrava uma tela vazia — impossível distinguir “extensão quebrada” de “comportamento normal”.

### 9.7 Reabertura da HUD conservadora

A 2.4.0 tinha um batimento que reabria a HUD a cada 12 s e **também reabria à força a cada notificação**. Em clientes onde o batimento não chega, isso recarregava o modal em loop e derrubava janelas/pop-ups no meio da animação.

| Constante | 2.4.0 | 2.4.2 |
|---|---|---|
| `HUD_STALE_MS` | 12 s | **25 s** |
| `HUD_REOPEN_COOLDOWN_MS` | 6 s | **15 s** |
| tentativas automáticas | 6 (+ forçadas por notificação) | **2**, e notificação nunca força |
| guarda da ficha aberta | 8 s | 10 s |

```ts
async function ensureHud(startup = false): Promise<void> {
  if (hudOpening) return;
  if (Date.now() - lastStatusAlive < STATUS_GUARD_MS) return;   // ficha aberta
  const alive = lastHudAlive > 0 && Date.now() - lastHudAlive < HUD_STALE_MS;
  if (alive) return;
  if (!startup && hudAttempts >= HUD_MAX_AUTO_ATTEMPTS) return;
  ...
}
```

A recuperação continua existindo (a HUD volta se cair), mas nunca às custas de piscar a tela.

### 9.8 Modo seguro: metadados primeiro, broadcast como acelerador

Janelas e avisos já eram lidos do estado da sala em toda mudança de metadados; o broadcast só antecipa a animação. A 2.4.2 deixa isso explícito e adiciona a rede de segurança na central do jogador:

- **AVISOS DO SISTEMA** — últimos 4 avisos, mesmo com a HUD fechada;
- **JANELAS ATIVAS** — as mesmas janelas que apareceriam sobre o tabuleiro (`persistent` ou ainda dentro do prazo), com título, categoria e corpo.

```ts
const mine = state.windows
  .filter((item) => item.recipients === "all" || (item.recipientIds ?? []).includes(myPlayerId))
  .filter(isActive);
```

Resultado: se a HUD não abrir por qualquer motivo, o jogador continua recebendo missões, fichas e avisos pela central.

### 9.9 Painel de diagnóstico

Novo módulo `src/shared/diagnostics.ts` + painel no fim da central, presente para mestre e jogador:

```text
VERSÃO       2.4.2
PAPEL        MESTRE
PARTICIPANTE 3f1c…
SALA         6,4 KB / 24 KB (27%)
JANELAS      3
FICHAS       2
AVISOS       1
HUD          respondendo (há 2s)
FICHA        nunca respondeu
ÚLTIMO ERRO  nenhum erro capturado
```

Como funciona cada linha:

- **SALA**: tamanho real do JSON do estado dividido pelo limite de 24 KB dos metadados — acima de 85% o painel avisa que faltará espaço para salvar.
- **HUD / FICHA**: idade do último batimento recebido (`HUD_ALIVE_CHANNEL` / `STATUS_ALIVE_CHANNEL`), mostrando `respondendo`, `sem resposta (último: Xs)` ou `nunca respondeu`. É o teste que faltava para saber se o modal abriu de fato.
- **ÚLTIMO ERRO**: capturado por `window.onerror` e `unhandledrejection`, além das falhas ao abrir HUD/ficha.
- **ATUALIZAR / COPIAR**: regera o relatório e copia em texto puro para enviar em um relato.
- **TESTAR HUD**: abre a HUD e, após 6 s, informa se ela respondeu — diagnóstico de “a HUD aparece?” em um clique.

### 9.10 Como testar a 2.4.2

1. `npm install` → `npm run check` → `npm run build` (o validador deve imprimir `manifest OK — versão 2.4.2`).
2. Publique e reabra a extensão no Owlbear com a URL completa: `https://pokemon5e-owlbear.vercel.app/manifest.json`.
3. Se aparecer erro de campo, o próprio Owlbear diz qual; rode `npm run check:manifest` para reproduzir localmente.
4. Abra a central → fim da página → **DIAGNÓSTICO** → **TESTAR HUD**: deve passar de `nunca respondeu` para `respondendo`.
5. Abra `https://SEU-DOMINIO/` numa aba comum: deve aparecer a tela de boot com “Sem resposta do Owlbear”, não uma tela vazia.

---

## 10. Versão 2.4.3 — todos os cards falam a mesma língua

### 10.1 O pedido

A 2.4.0 acertou o pop-up de notificação rápida (badge em losango, kicker “SISTEMA · …”, título, corpo, barra de tempo), mas as **janelas** do mestre continuavam com um componente próprio (`.system-window`, cabeçalho com categoria e corpo em caixa), e a ficha aparecia como texto solto dentro dessa caixa. Resultado: dois vocabulários visuais na mesma tela. O pedido foi explícito: *“quero todos com o mesmo estilo visual”*.

### 10.2 Como o projeto desenhava as janelas antes

- `src/hud/main.ts` tinha **duas** funções de montagem de HTML: uma para `SystemNotice` (o pop-up) e outra para `SystemWindow` (a janela). Cada uma escrevia sua própria árvore de elementos com classes diferentes.
- `src/hud/style.css` estilizava as duas árvores separadamente (`.system-notice`/`.notice-*` de um lado, `.system-window`/`.window-*` do outro). Manhwa em um canto, “caixa de aviso” no outro.
- Qualquer ajuste visual (borda chanfrada, brilho, varredura) precisava ser feito duas vezes — e por isso divergia.

### 10.3 O que mudou no código

**Um único construtor de card.** `src/hud/main.ts` agora tem `card(parts: CardParts)`, que devolve o markup de *um* componente:

```html
<article class="sys-card <variante>" style="--drain-ms:7000ms">
  <span class="sys-frame"></span>   <!-- moldura interna -->
  <span class="sys-scan"></span>    <!-- varredura holográfica -->
  <span class="sys-badge">◆</span>  <!-- losango com o glifo -->
  <div class="sys-copy">
    <span class="sys-kicker">SISTEMA · MISSÃO</span>
    <strong class="sys-title">…</strong>
    <div class="sys-body">…</div>
    <div class="sys-meta">…</div>
  </div>
  <span class="sys-drain"><i></i></span>
</article>
```

- **Notificação** = `card({ variant: "system-notice notice-<kind>", drainMs: restante })` — a barra de tempo só existe aqui.
- **Janela** = `card({ variant: "system-window theme-<tema>", metaHtml: dificuldade/prazo/FIXA })`.
- **Ficha** = a mesma janela, mas o `sys-body` recebe `sheetCardBody()`: barras de PV/PE/MANA (`.sys-mini-bar`), grade de seis atributos (`.sys-attrs`) e a linha “NÍVEL · CLASSE · OCUPAÇÕES” (`.sys-line`). O título passa a ser o nome do personagem.

**Cor por variável CSS.** O card inteiro é pintado por `--accent`, `--accent-soft`, `--panel-top` e `--panel-bottom`. Tema (`theme-blue|red|green|purple|gold`), tipo de aviso (`notice-mission|warning|reward|info`) e a cor personalizada do mestre (`customColor`, aceita apenas `#RRGGBB`) só reescrevem essas quatro variáveis no `style` do próprio card — nunca precisam de CSS novo.

**Glifo compartilhado.** O mapa de glifos por categoria saiu da HUD e foi para `src/shared/notices.ts` como `categoryGlyph(category)`, para a HUD e a central do jogador mostrarem o mesmo símbolo (◆ missão, ! alerta, ✦ evento, ★ conquista, ▲ condição, ◈ status, i informação).

**Mesmo idioma fora da HUD.** `activeWindowsHtml()` em `src/admin/main.ts` (a lista JANELAS ATIVAS, que serve de fallback quando a HUD não abre) passou a desenhar mini-cards com badge, kicker e título; a ficha interativa (`src/status/main.ts`) ganhou o mesmo badge em losango e o mesmo kicker com espaçamento de 3 px.

### 10.4 O que mudou no CSS

`src/hud/style.css` foi reescrito em cima de uma base só:

| Bloco | Papel |
|---|---|
| `.sys-card` | fundo em gradiente + brilho radial do accent, borda chanfrada (`clip-path`), moldura interna (`:before`) e cantos luminosos (`:after`). |
| `.sys-scan` | faixa horizontal que desce em loop (2,6 s) — o “holograma”. |
| `.sys-badge` | losango (`clip-path`) com brilho pulsante. |
| `.sys-kicker` / `.sys-title` | Orbitron 800 no título, Rajdhani 800 com 3 px de letter-spacing no kicker, além de um glitch sutil a cada 6 s. |
| `.sys-drain` | barra inferior que esvazia em `--drain-ms` (só notificações). |
| `.sys-mini-bar`, `.sys-attrs`, `.sys-res-line`, `.sys-line` | a mini-ficha dentro do card. |
| `.system-notice.leaving` | saída em 0,34 s (a mesma duração usada pelo `setTimeout` de remoção). |
| `prefers-reduced-motion` | desliga varredura, pulso e glitch. |

As classes antigas (`.window-frame`, `.window-header`, `.window-category`, `.notice-drain` e afins) deixaram de existir junto com o markup que as usava — não há CSS órfão nem estilo duplicado.

### 10.5 Como testar a 2.4.3

1. `npm install` → `npm run check` → `npm run build` (deve imprimir `manifest OK — versão 2.4.3`).
2. No Owlbear (mestre), envie **NOTIFICAÇÃO RÁPIDA → TESTAR POP-UP DO SISTEMA**: card no topo, badge pulsando, barra esvaziando.
3. Envie uma **janela** (MISSÃO, ALERTA, EVENTO…): deve aparecer à direita com o **mesmo** card, mudando apenas a cor e o glifo, agora com a etiqueta de dificuldade/prazo.
4. Envie a **ficha** de um jogador: a janela fixa embaixo vira o card de atributos (barras + seis atributos + nível/classe/ocupações).
5. Feche a HUD e olhe a central do jogador → **JANELAS ATIVAS**: os mini-cards repetem o mesmo visual.
6. Sem abrir o Owlbear: abra `docs/preview-cards.html` no navegador. É uma galeria estática (CSS da HUD embutido, gerado a partir de `src/hud/style.css`) com pop-ups, janelas e a ficha lado a lado — serve para comparar o visual antes de publicar.

---

## 11. Versão 2.4.4 — “a ficha não está indo pra cá”

### 11.1 O sintoma

A janela **STATUS** (`status.html`, aberta pelo botão da barra de ferramentas ou por **ABRIR FICHA EM JANELA**) mostrava `SEM FICHA REGISTRADA` mesmo depois de o mestre salvar a ficha — e não havia como saber *por quê*: a tela não dizia se a sala tinha fichas, para quem estavam salvas nem qual id o jogador tinha.

### 11.2 Como o vínculo ficha ↔ jogador funcionava

1. O mestre escolhe um participante em **PARTICIPANTE** e salva; a ficha é gravada em `characterSheets` com `playerId` = id do Owlbear daquele participante.
2. A janela de Status, ao abrir, faz `OBR.player.getId()` e procura `sheet.playerId === playerId` (`findSheet()` em `src/shared/format.ts`).
3. Se não houver **igualdade exata de id**, a janela cai no texto vazio — sem distinguir “o mestre não salvou” de “salvou para outro id”.

O id do participante é do Owlbear: ele muda quando o jogador sai e volta para a sala por outro caminho, quando entra em outro navegador ou quando o mestre recarrega o convite. Nesses casos a ficha **existe na sala, mas perde o dono** — exatamente o sintoma relatado.

### 11.3 O que mudou

**a) Segunda via de vínculo: o nome.**
`CharacterSheet` ganhou `playerName` (gravado por `saveSheet()` a partir da lista de participantes) e `findSheet()` passou a aceitar o nome:

```ts
export function findSheet(state, playerId, playerName?) {
  const sheets = state?.characterSheets ?? [];
  if (playerId) {
    const byId = sheets.find((sheet) => sheet?.playerId === playerId);
    if (byId) return byId;                 // caminho normal
  }
  const wanted = normalizeName(playerName); // sem caixa/acentos/espaços
  if (!wanted) return undefined;
  return sheets.find((sheet) => normalizeName(sheet?.playerName) === wanted);
}
```

A janela de Status passou a chamar `findSheet(state, playerId, playerName)` com `OBR.player.getName()`.

**b) A janela explica o próprio vazio.**
Em vez de um texto genérico, o estado vazio mostra *quem você é* e *o que existe na sala*:

| Situação | O que a janela diz |
|---|---|
| Nenhuma ficha na sala | “A sala ainda não tem nenhuma ficha salva” + `VOCÊ: nome · id abcd1234 · FICHAS NA SALA: 0`. |
| Fichas existem, mas nenhuma é sua | Lista as fichas salvas e pede para o mestre salvar de novo escolhendo o seu nome. |
| Você é o mestre | Explica que a janela mostra a ficha do participante e lista as fichas salvas (com o dono de cada uma). |

**c) Botão ATUALIZAR.**
`refresh()` relê `readRoomState()` e `OBR.party.getPlayers()` e redesenha o painel — o jogador não precisa mais fechar e reabrir a janela para ver uma ficha salva depois que ela abriu. A lista do mestre também acompanha `OBR.party.onChange`.

**d) Falha de gravação deixou de ser invisível.**
O erro de `writeRoomState()` (por exemplo, o limite de 24 KB dos metadados) aparecia só em um `toast` que sumia em segundos. Agora:

- `writeState()` envolve **todas** as gravações da central e, quando falha, fixa uma faixa vermelha no topo: `NÃO FOI POSSÍVEL SALVAR NA SALA: <motivo>`, que só desaparece quando uma gravação dá certo;
- o painel **DIAGNÓSTICO** ganhou a linha `GRAVAÇÃO` (`ok` ou `FALHOU — motivo`) e passou a listar as fichas salvas com o dono de cada uma (`Personagem→participante`);
- a lista de fichas na central mostra também os 8 primeiros caracteres do `playerId`, para comparar com o id exibido na janela do jogador.

Isso fecha a dúvida que gerou o relato: se a ficha chegou à sala, a janela do jogador mostra o motivo de não estar vinculada; se não chegou, a central avisa que a gravação falhou.

### 11.4 Como testar a 2.4.4

1. `npm install` → `npm run check` → `npm run build` (deve imprimir `manifest OK — versão 2.4.4`).
2. Como mestre, salve uma ficha para um participante. A central deve manter `FICHA …` na lista e o pop-up **FICHA ATUALIZADA** deve aparecer no jogador.
3. No jogador, abra **STATUS**: a ficha completa aparece. Se não aparecer, a própria janela mostra `VOCÊ: … · FICHAS NA SALA: N` e a lista de fichas — use **ATUALIZAR** antes de qualquer outra coisa.
4. No mestre, abra **STATUS**: a janela agora explica que ela é do participante e lista as fichas salvas.
5. Central → **DIAGNÓSTICO**: confira `GRAVAÇÃO ok` e a linha `FICHAS` com os donos.

---

## 12. Versão 2.5.0 — escolher destinatários na missão e sobreviver ao SDK lento

Esta versão junta três pedidos/problemas que apareceram juntos: (a) o seletor de participantes não existia dentro do formulário de missão; (b) a janela de ficha lia a sala vazia e o × não fechava; (c) a central inteira morria quando uma única chamada ao SDK passava dos 5 s.

### 12.1 Destinatários dentro do formulário de missão

**Como era.** O formulário de missão tinha apenas:

```html
<label>DESTINATÁRIOS<select id="mission-recipients">
  <option value="all">Todos</option>
  <option value="selected">Participantes selecionados acima</option>
</select></label>
```

A escolha real ficava no formulário de **janelas**, muito acima (a lista `#recipient-list`), e a missão reaproveitava `selectedRecipients`. Quem rolava até MISSÕES não tinha como marcar ninguém naquele ponto.

**Como ficou.** Um seletor reutilizável (`pickerHtml()` + `bindPicker()` em `src/admin/main.ts`) desenhado no próprio campo:

```html
<fieldset class="picker" data-picker="mission">
  <legend>DESTINATÁRIOS</legend>
  <label class="pick-all"><input type="checkbox" data-pick-all="mission" checked/> TODOS OS PARTICIPANTES</label>
  <div class="pick-list" data-pick-list="mission">…checkbox por participante…</div>
  <p class="pick-count" data-pick-count="mission">Todos os participantes recebem</p>
</fieldset>
```

Regras:

- **TODOS** marcado ⇒ conjunto vazio ⇒ `recipients: "all"` (sem `recipientIds`), que é como o resto do sistema já representa “todos”;
- marcar alguém desmarca TODOS automaticamente e passa a `recipients: "selected"` com `[...missionRecipients]`;
- o contador mostra `N selecionado(s)` ou, se ficar vazio, `Selecione ao menos um participante` em vermelho (o envio também bloqueia com mensagem clara);
- a seleção da missão é **independente** da seleção de janelas/conquistas (`missionRecipients` × `selectedRecipients`), então preparar uma janela não muda o destino da missão;
- `createMission()` lê `[data-pick-all="mission"]` e `missionRecipients`, e a seleção é limpa após publicar.

### 12.2 Inicialização à prova de timeout

**Sintoma.** Tela “Não foi possível iniciar o Sistema — Message OBR_PLAYER_GET_ROLE took longer than 5000ms to get a result”. O `initialize()` começava com `isGM = (await OBR.player.getRole()) === "GM"`: uma mensagem lenta do SDK derrubava a central inteira.

**Correções:**

- `src/shared/sdk.ts` (**novo**) — `retry(run, tentativas, intervalo)`, usado em toda chamada que pode estourar o timeout.
- `src/shared/room.ts` — `currentRole()`/`rememberRole()`: o papel fica em memória e `writeRoomState()` para de perguntar `getRole()` a cada gravação (era um timeout em potencial por comando).
- `src/admin/main.ts` — `initialize()` resolve o papel em camadas: **cache local** (`localStorage`, abre na hora) → **SDK com 5 tentativas** → **tela de reconexão** com botão **TENTAR AGORA** e novas tentativas automáticas a cada 2,5 s. `verifyRole()` confirma o papel em segundo plano e redesenha se mudou. `loadPlayers()` usa `retry` em `getPlayers()`/`getId()`/`getName()`.
- Listeners (`party.onChange`, `room.onMetadataChange`) são registrados **uma vez** (`listenersBound`), então repetir a inicialização não duplica eventos.

### 12.3 Leitura da sala e fechamento da janela de ficha

**a) `readRoomState()` com novas tentativas.** Um iframe recém-aberto recebe `OBR.onReady` antes de a sala ser sincronizada; `getMetadata()` respondia `{}` e o painel mostrava “nenhuma ficha salva” mesmo com a ficha na sala (`onMetadataChange` não dispara para essa sincronização). Agora a leitura repete enquanto o objeto vier completamente vazio (6 × 200 ms) e devolve vazio na hora quando a sala já tem outras chaves. A janela de Status ainda se auto-atualiza (`ensureLoaded()`: 0,8/2/4/8 s e a cada 5 s enquanto não houver ficha) e o painel vazio mostra `SALA: N janela(s) · N ficha(s)`.

**b) Fechar em duas vias.** `OBR.modal.close()` chamado de dentro do próprio modal pode não ter efeito. `requestClose()` tenta o fechamento direto **e sempre** envia `{ type: "CLOSE_STATUS", playerId }`; o processo de fundo (`src/background.ts`, que é quem abre o modal) fecha `STATUS_MODAL_ID`. O `playerId` evita fechar a janela de outros participantes.

**c) × morto na HUD.** A camada é `disablePointerEvents: true`, então o × desenhado nos cards nunca receberia clique: `.sys-close` ficou `display: none`. Quem fecha agora é a central do jogador (**JANELAS ATIVAS → FECHAR NA HUD**), que envia `HUD_DISMISS` e a HUD trata com `closeWindow()` (registra o `createdAt` fechado; publicar de novo libera).

### 12.4 Como testar a 2.5.0

1. `npm install` → `npm run check` → `npm run build` (deve imprimir `manifest OK — versão 2.5.0`).
2. Central → **MISSÕES** → em **DESTINATÁRIOS** desmarque **TODOS**, marque dois jogadores (o contador muda) e publique: só eles recebem a janela; sem ninguém marcado, o envio avisa.
3. Feche o painel e reabra logo em seguida (para forçar o SDK a responder devagar): se estourar o timeout, deve aparecer **RECONECTANDO AO OWLBEAR** com **TENTAR AGORA**, e a central volta sozinha.
4. Jogador → **STATUS**: a ficha aparece de primeira; o **×** e **FECHAR** fecham a janela.
5. Central do jogador → **JANELAS ATIVAS** → **FECHAR NA HUD**: o card sai da camada holográfica.

---

## 13. Histórico de versões

| Versão | O que entrou |
|---|---|
| **2.5.0** | **Destinatários no formulário**: `pickerHtml()`/`bindPicker()` colocam TODOS + checkboxes de participantes dentro de DESTINATÁRIOS da missão, com contador, bloqueio de envio vazio e conjunto próprio (`missionRecipients`). **Inicialização resiliente**: `src/shared/sdk.ts` (`retry`), papel em cache (`currentRole`/`rememberRole`), `initialize()` com cache → SDK → tela RECONECTANDO AO OWLBEAR (TENTAR AGORA + retentativa automática), `loadPlayers()` com retry e listeners registrados uma única vez. **Leitura da sala**: `readRoomState()` repete enquanto os metadados vierem `{}` e a janela de Status se auto-atualiza. **Fechar a ficha**: `CLOSE_STATUS` fecha o modal pelo processo de fundo; `.sys-close` escondido na HUD (click-through) e novo **FECHAR NA HUD** nos mini-cards (`HUD_DISMISS`). |
| **2.4.4** | **Ficha que não chegava ao jogador**: `findSheet()` passou a aceitar o nome quando o id do participante muda (`CharacterSheet.playerName`, gravado por `saveSheet()`); a janela de Status e o painel MEU STATUS mostram quem você é, quantas fichas a sala tem e a quais participantes elas pertencem, com botão **ATUALIZAR**; falhas de `writeRoomState()` (limite de 24 KB) agora ficam fixas em uma faixa vermelha na central e na linha `GRAVAÇÃO` do DIAGNÓSTICO, em vez de só em um toast passageiro. |
| **2.4.3** | **Visual unificado**: um único construtor de card (`card()` em `src/hud/main.ts`) desenha pop-ups, janelas e fichas com as mesmas classes `.sys-card/.sys-frame/.sys-scan/.sys-badge/.sys-copy/.sys-kicker/.sys-title/.sys-body/.sys-meta/.sys-drain/.sys-close`; cor por variável (`--accent`/`--accent-soft`/`--panel-*`) trocada por tema, tipo de aviso ou cor personalizada; ficha vira card de atributos (PV/PE/MANA + seis atributos + nível/classe/ocupações); glifo por categoria centralizado em `categoryGlyph()` (`src/shared/notices.ts`); central do jogador e janela de Status adotam o mesmo idioma; `src/hud/style.css` reescrito sobre a base `.sys-*`, com varredura, glitch e `prefers-reduced-motion`. |
| **2.4.2** | **Corrige o bloqueio de carregamento**: `description` com 89 caracteres (o limite do Owlbear é 128; a 2.4.1 publicou 133 e a extensão passou a ser recusada). Adiciona o validador `scripts/check-manifest.mjs` dentro de `check`/`build`, CORS em todas as rotas, tela de boot no `index.html`, reabertura de HUD conservadora (25 s / 15 s / 2 tentativas), seção JANELAS ATIVAS na central do jogador e painel de DIAGNÓSTICO com TESTAR HUD/COPIAR. |
| **2.4.1** | Versão da interface passou a ser injetada pelo Vite (`__APP_VERSION__` ← `npm_package_version`), com `src/shared/version.ts` e uso no rodapé da central e no cabeçalho da ficha. Convenção de versionamento + changelog documentada neste arquivo (seção 0). *Regressão:* a descrição do manifest foi para 133 caracteres e estourou o limite de 128 do Owlbear — corrigida na 2.4.2. |
| **2.4.0** | Pop-ups do Sistema no estilo manhwa/Solo Leveling; batimento e reabertura automática da HUD; fila de notificações nos metadados; botão **STATUS** na barra de ferramentas; janela interativa `status.html`; fichas e progressão persistentes; fim do bloqueio permanente por ID; reenvio de ficha; `loadSheet()` seguro; prévia e botão de teste do pop-up; `.gitignore`. |
| 2.3.6 | Versão anterior: notificações dependiam de uma HUD sempre aberta, botão de status sem elemento correspondente e ficha expirando em 7 s. |
