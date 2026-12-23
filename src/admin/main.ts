import OBR from "@owlbear-rodeo/sdk";
import { readRoomState, rememberRole, writeRoomState } from "../shared/room";
import { retry } from "../shared/sdk";
import { openHud, openStatus } from "../shared/hud";
import { categoryGlyph, noticeKindLabel, pruneNotices } from "../shared/notices";
import { ABILITY_KEYS, ABILITY_LABELS, abilityValue, escapeHtml, findSheet, occupationsOf, percentOf, sheetWindow, sheetWindowFor } from "../shared/format";
import { APP_VERSION } from "../shared/version";
import { diagnosticsReport, hudStatus, isStateNearLimit, recordError, startDiagnostics, type DiagnosticsInput } from "../shared/diagnostics";
import { BROADCAST_CHANNEL, EMPTY_STATE, PLAYER_NAME_KEY, proficiencyForLevel, type AbilityKey, type CharacterSheet, type InventoryItem, type RoomState, type SystemAchievement, type SystemBroadcast, type SystemCondition, type SystemMission, type SystemNotice, type SystemWindow, type WindowCategory, type WindowTheme } from "../shared/types";
import "./style.css";

const app = document.querySelector<HTMLDivElement>("#app")!;
let isGM = false;
/** ID do próprio participante: usado para localizar a ficha certa. */
let myPlayerId = "";
let state: RoomState = { ...EMPTY_STATE, notices: [] };
let players: Array<{ id: string; name: string; role: string }> = [];
let selectedRecipients = new Set<string>();
/** Destinatários da missão: escolhidos no próprio formulário (2.5.0). */
let missionRecipients = new Set<string>();
/** Mantém o painel de status aberto mesmo quando a central se redesenha. */
let statusPanelOpen = false;
const id = () => crypto.randomUUID();
const durationOf = (selector: string) => Math.max(1, Math.min(3600, Number(document.querySelector<HTMLInputElement>(selector)?.value) || 7));
const valueOf = (selector: string): string => document.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(selector)?.value ?? "";
const numberOf = (selector: string): number => Math.trunc(Number(valueOf(selector)) || 0);
const field = (name: string, label: string, value = "0") => `<label>${label}<input type="number" data-attribute="${name}" value="${escapeHtml(value)}" /></label>`;

/**
 * Seletor de destinatários reutilizável.
 *
 * Antes as missões só ofereciam "Participantes selecionados acima" — uma lista
 * de checkboxes que ficava na seção de janelas, acima de tudo. Aqui o seletor
 * vive dentro do próprio formulário: `TODOS` (conjunto vazio = todos recebem)
 * ou marcação individual, com contador e aviso de seleção vazia.
 */
function pickerHtml(key: string, selected: Set<string>): string {
  const everyone = selected.size === 0;
  const options = players
    .map((player) => `<label class="player-option"><input type="checkbox" value="${escapeHtml(player.id)}" ${selected.has(player.id) ? "checked" : ""}/><span>${escapeHtml(player.name)}</span><small>${player.role === "GM" ? "Mestre" : "Jogador"}</small></label>`)
    .join("") || `<p class="hint">Nenhum participante conectado.</p>`;
  return `<fieldset class="picker" data-picker="${escapeHtml(key)}">
      <legend>DESTINATÁRIOS</legend>
      <label class="pick-all"><input type="checkbox" data-pick-all="${escapeHtml(key)}" ${everyone ? "checked" : ""}/> TODOS OS PARTICIPANTES</label>
      <div class="pick-list" data-pick-list="${escapeHtml(key)}" ${everyone ? "hidden" : ""}>${options}</div>
      <p class="pick-count" data-pick-count="${escapeHtml(key)}"></p>
    </fieldset>`;
}

/** Liga o seletor ao conjunto correspondente (e mantém contador/visibilidade). */
function bindPicker(key: string, selected: Set<string>): void {
  const box = document.querySelector<HTMLElement>(`[data-picker="${key}"]`);
  if (!box) return;
  const all = box.querySelector<HTMLInputElement>(`[data-pick-all="${key}"]`);
  const list = box.querySelector<HTMLElement>(`[data-pick-list="${key}"]`);
  const counter = box.querySelector<HTMLElement>(`[data-pick-count="${key}"]`);
  let everyone = selected.size === 0;

  const sync = () => {
    if (all) all.checked = everyone;
    if (list) list.hidden = everyone;
    box.querySelectorAll<HTMLInputElement>(`[data-pick-list="${key}"] input[type=checkbox]`).forEach((input) => {
      input.checked = selected.has(input.value);
    });
    if (counter) {
      counter.textContent = everyone
        ? "Todos os participantes recebem"
        : selected.size
          ? `${selected.size} selecionado(s)`
          : "Selecione ao menos um participante";
      counter.classList.toggle("warn", !everyone && selected.size === 0);
    }
  };

  all?.addEventListener("change", () => {
    everyone = all.checked;
    if (everyone) selected.clear();
    sync();
  });
  box.querySelectorAll<HTMLInputElement>(`[data-pick-list="${key}"] input[type=checkbox]`).forEach((input) => {
    input.addEventListener("change", () => {
      everyone = false;
      if (input.checked) selected.add(input.value); else selected.delete(input.value);
      sync();
    });
  });
  sync();
}

function diagnosticsInput(): DiagnosticsInput {
  return { version: APP_VERSION, role: isGM ? "GM" : "PLAYER", playerId: myPlayerId, state, saveError: lastWriteError };
}

function renderDiagnostics(): void {
  const body = document.querySelector<HTMLElement>("#diag-body");
  if (!body) return;
  body.textContent = diagnosticsReport(diagnosticsInput());
}

function diagnosticsHtml(): string {
  const near = isStateNearLimit(state);
  return `<section class="panel diag">
    <div class="section-heading"><h3>DIAGNÓSTICO</h3><span class="chip">V${escapeHtml(APP_VERSION)}</span></div>
    <p class="hint">Se algo não aparecer na tela, use COPIAR e envie este bloco junto do relato.</p>
    <pre class="diag-body" id="diag-body">${escapeHtml(diagnosticsReport(diagnosticsInput()))}</pre>
    <div class="diag-actions">
      <button type="button" class="mini" id="diag-refresh">ATUALIZAR</button>
      <button type="button" class="mini" id="diag-test-hud">TESTAR HUD</button>
      <button type="button" class="mini" id="diag-copy">COPIAR</button>
    </div>
    ${near ? `<p class="hint security-note">A sala está acima de 85% do limite de 24 KB dos metadados. Apague registros antigos para o mestre conseguir salvar.</p>` : ""}
  </section>`;
}

async function copyDiagnostics(): Promise<void> {
  const report = diagnosticsReport(diagnosticsInput());
  try {
    await navigator.clipboard.writeText(report);
    toast("Diagnóstico copiado.");
  } catch {
    toast("Não foi possível copiar automaticamente. Selecione o texto do painel.", true);
  }
}

async function testHud(): Promise<void> {
  renderDiagnostics();
  try {
    await openHud();
  } catch (error) {
    recordError(error instanceof Error ? error.message : "falha ao abrir a HUD");
    renderDiagnostics();
    toast("Não foi possível abrir a HUD. Veja o diagnóstico.", true);
    return;
  }
  toast("HUD solicitada. Verificando resposta em 6 segundos…");
  window.setTimeout(() => {
    renderDiagnostics();
    const hud = hudStatus();
    toast(hud.alive ? "HUD respondeu: a camada está ativa." : "A HUD não respondeu. Copie o diagnóstico e envie.", !hud.alive);
  }, 6000);
}

let diagnosticsTimer = 0;
function startDiagnosticsRefresh(): void {
  if (diagnosticsTimer) return;
  diagnosticsTimer = window.setInterval(() => {
    if (document.querySelector("#diag-body")) renderDiagnostics();
  }, 3000);
}

function shell(content: string): void {
  app.innerHTML = `<header class="top"><div class="brand-mark">S</div><div><div class="eyebrow">${isGM ? "INTERFACE DE ADMINISTRAÇÃO" : "CENTRAL DO JOGADOR"}</div><h1>SISTEMA</h1></div>${isGM ? "" : `<button type="button" class="hud-reopen" id="header-status">STATUS</button>`}<button type="button" class="hud-reopen" id="open-hud">${isGM ? "ABRIR / REABRIR HUD" : "ABRIR HUD"}</button><span class="role">${isGM ? "MESTRE" : "JOGADOR"}</span></header>${content}${diagnosticsHtml()}`;
  document.querySelector<HTMLButtonElement>("#open-hud")?.addEventListener("click", () => void openHud().then(() => toast("HUD aberta.")).catch((error) => {
    recordError(error instanceof Error ? error.message : "falha ao abrir a HUD");
    toast(error instanceof Error ? error.message : "Não foi possível abrir a HUD.", true);
    renderDiagnostics();
  }));
  document.querySelector<HTMLButtonElement>("#header-status")?.addEventListener("click", () => void openStatus().catch((error) => toast(error instanceof Error ? error.message : "Não foi possível abrir a ficha.", true)));
  document.querySelector<HTMLButtonElement>("#diag-refresh")?.addEventListener("click", () => { renderDiagnostics(); toast("Diagnóstico atualizado."); });
  document.querySelector<HTMLButtonElement>("#diag-copy")?.addEventListener("click", () => void copyDiagnostics());
  document.querySelector<HTMLButtonElement>("#diag-test-hud")?.addEventListener("click", () => void testHud());
  startDiagnosticsRefresh();
}
function sheetPanelHtml(sheet: CharacterSheet | undefined): string {
  if (!sheet) {
    return `<div class="sheet-empty"><b>SEM FICHA REGISTRADA</b><p>Seu mestre ainda não cadastrou sua ficha. Este painel se atualiza sozinho quando ele salvar.</p><p class="sheet-empty-meta">Você: ${escapeHtml(players.find((player) => player.id === myPlayerId)?.name || "participante")} · ${escapeHtml((myPlayerId || "").slice(0, 8))} · fichas na sala: ${state.characterSheets.length}</p></div>`;
  }
  const occupations = occupationsOf(sheet);
  const resources: Array<[string, number, number, string]> = [
    ["PV", sheet.hp, sheet.hpMax, "hp"],
    ["PE", sheet.pe, sheet.peMax, "pe"],
    ["MANA", sheet.mana, sheet.manaMax, "mana"],
  ];
  return `
    <div class="sheet-identity">
      <div><span class="sheet-kicker">PERSONAGEM</span><h2>${escapeHtml(sheet.characterName)}</h2><p class="sheet-class">${escapeHtml(sheet.className || "Sem classe")} · NÍVEL ${Number(sheet.level) || 1}</p></div>
      <div class="sheet-level"><span>NV.</span><b>${Number(sheet.level) || 1}</b></div>
    </div>
    ${resources.map(([label, value, max, tone]) => `<div class="sheet-res"><span class="sheet-res-label">${label}</span><div class="sheet-bar tone-${tone}"><i style="width:${percentOf(value, max)}%"></i></div><span class="sheet-res-value">${Number(value) || 0}<b>/${Number(max) || 0}</b></span></div>`).join("")}
    <div class="sheet-stats">${ABILITY_KEYS.map((key) => `<div class="sheet-stat"><span>${ABILITY_LABELS[key]}</span><b>${abilityValue(sheet, key)}</b></div>`).join("")}</div>
    <div class="sheet-extras">
      <div><span>EXP</span><b>${sheet.experience ?? 0}</b></div>
      <div><span>PONTOS</span><b>${sheet.attributePoints ?? 0}</b></div>
      <div><span>ESQUIVA</span><b>${sheet.passiveDodge}</b></div>
      <div><span>RED. DANO</span><b>${sheet.damageReduction}</b></div>
    </div>
    <p class="sheet-occupations"><span>OCUPAÇÕES</span> ${occupations.length ? occupations.map(escapeHtml).join(" · ") : "Não definidas"}</p>`;
}

function recentNoticesHtml(): string {
  const notices = [...(state.notices ?? [])].slice(-4).reverse();
  if (!notices.length) return `<p class="hint">Nenhum aviso recente do Sistema.</p>`;
  return notices.map((notice) => `<article class="notice-row kind-${String(notice.kind).toLowerCase()}"><div><strong>${escapeHtml(notice.title)}</strong><small>${escapeHtml(notice.message)}</small></div><span class="notice-time">${new Date(Number(notice.createdAt) || Date.now()).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span></article>`).join("");
}

/** Janelas que o jogador veria na HUD agora — listadas também na central. */
function activeWindowsHtml(): string {
  const now = Date.now();
  const isActive = (item: SystemWindow) => {
    if (item.persistent === true || Number(item.durationSeconds) === 0) return true;
    const seconds = Math.max(1, Math.min(3600, Number(item.durationSeconds) || 7));
    return Number(item.createdAt) + seconds * 1000 > now;
  };
  const mine = state.windows
    .filter((item) => item.recipients === "all" || (item.recipientIds ?? []).includes(myPlayerId))
    .filter(isActive);
  if (!mine.length) return `<p class="hint">Nenhuma janela ativa neste momento.</p>`;
  return mine.slice(-6).reverse().map((item) => `<article class="window-row mini-card theme-${escapeHtml(item.theme)}"><span class="mini-badge" aria-hidden="true">${categoryGlyph(item.category)}</span><div class="mini-copy"><span class="mini-kicker">SISTEMA · ${escapeHtml(item.category)}</span><strong>${escapeHtml(item.title)}</strong><small class="window-body-mini">${escapeHtml(String(item.body).slice(0, 400))}</small><button type="button" class="mini" data-dismiss-window="${escapeHtml(item.id)}" data-dismiss-created="${Number(item.createdAt) || 0}">FECHAR NA HUD</button></div></article>`).join("");
}

function renderLocked(): void {
  const sheet = findSheet(state, myPlayerId);
  const playerName = players.find((player) => player.id === myPlayerId)?.name || "Jogador";
  shell(`<main>
    <section class="panel welcome">
      <div class="status-line"><i></i> SISTEMA ONLINE</div>
      <h2>Central do jogador</h2>
      <p>${escapeHtml(playerName)}, consulte sua ficha e abra o painel em janela quando quiser.</p>
      <div class="player-actions">
        <button type="button" class="primary" id="player-status-button" aria-expanded="${statusPanelOpen ? "true" : "false"}" aria-controls="player-status-card">STATUS DO PERSONAGEM</button>
        <button type="button" class="secondary" id="player-sheet-window">ABRIR FICHA EM JANELA</button>
      </div>
    </section>
    <section class="panel status-card" id="player-status-card" ${statusPanelOpen ? "" : "hidden"}>
      <div class="section-heading"><h3>MEU STATUS</h3><button type="button" class="mini" id="player-status-close">FECHAR</button></div>
      ${sheetPanelHtml(sheet)}
    </section>
    <section class="panel">
      <div class="section-heading"><h3>AVISOS DO SISTEMA</h3><span class="chip">ÚLTIMOS RECEBIDOS</span></div>
      ${recentNoticesHtml()}
    </section>
    <section class="panel">
      <div class="section-heading"><h3>JANELAS ATIVAS</h3><span class="chip">MESMO SEM HUD</span></div>
      <p class="hint">As mesmas janelas que aparecem sobre o tabuleiro. Se a HUD não abrir, o conteúdo continua aqui.</p>
      ${activeWindowsHtml()}
    </section>
    <section class="panel">
      <div class="section-heading"><h3>HUD DO JOGADOR</h3><span class="chip">SOBRE O TABULEIRO</span></div>
      <p class="hint">As janelas e os pop-ups do Sistema aparecem sobre o tabuleiro. Se você fechar a HUD, reabra pelos botões abaixo.</p>
      <button type="button" class="secondary" id="player-open-hud">REABRIR HUD</button>
      <p class="hint">Durante a sessão, o botão <b>STATUS</b> também fica na barra de ferramentas do Owlbear.</p>
    </section>
  </main>`);

  const statusButton = document.querySelector<HTMLButtonElement>("#player-status-button");
  const statusCard = document.querySelector<HTMLElement>("#player-status-card");
  const setOpen = (open: boolean) => {
    statusPanelOpen = open;
    if (statusCard) statusCard.hidden = !open;
    statusButton?.setAttribute("aria-expanded", String(open));
  };
  statusButton?.addEventListener("click", () => {
    setOpen(!statusPanelOpen);
    if (statusPanelOpen && statusCard) statusCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  document.querySelector<HTMLButtonElement>("#player-status-close")?.addEventListener("click", () => setOpen(false));
  document.querySelector<HTMLButtonElement>("#player-sheet-window")?.addEventListener("click", () => void openStatus().then(() => setOpen(false)).catch((error) => toast(error instanceof Error ? error.message : "Não foi possível abrir a ficha.", true)));
  document.querySelector<HTMLButtonElement>("#player-open-hud")?.addEventListener("click", () => void openHud().then(() => toast("HUD reaberta.")).catch((error) => toast(error instanceof Error ? error.message : "Não foi possível abrir a HUD.", true)));
  // Fechar na HUD: a camada é click-through, então o comando parte daqui.
  document.querySelectorAll<HTMLButtonElement>("[data-dismiss-window]").forEach((button) => button.addEventListener("click", () => {
    void sendBroadcast({
      type: "HUD_DISMISS",
      windowId: button.dataset.dismissWindow ?? "",
      createdAt: Number(button.dataset.dismissCreated) || 0,
      playerId: myPlayerId,
    }).then(() => toast("Janela fechada na HUD. Ela volta se o mestre reenviar.")).catch((error) => toast(error instanceof Error ? error.message : "Não foi possível fechar a janela.", true));
  }));
}
function render(): void {
  if (!isGM) return renderLocked();
  const windowRows = state.windows.map(w => `<article class="window-row"><div><strong>${escapeHtml(w.title)}</strong><small>${escapeHtml(w.category)} · ${w.recipients === "all" ? "Todos" : `${w.recipientIds.length} selecionado(s)`}</small></div><div class="row-actions"><button class="mini" data-edit="${w.id}">Editar</button><button class="mini danger" data-delete="${w.id}">Excluir</button></div></article>`).join("") || `<p class="muted">Nenhuma janela criada.</p>`;
  const playerOptions = players.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${p.role === "GM" ? "Mestre" : "Jogador"})</option>`).join("");
  const savedSheetRows = state.characterSheets.map(sheet => `<article class="window-row"><div><strong>${escapeHtml(sheet.characterName)}</strong><small>${escapeHtml(players.find(p => p.id === sheet.playerId)?.name || sheet.playerName || "Jogador desconectado")} · ${escapeHtml(sheet.playerId.slice(0, 8))} · Nível ${sheet.level} · ${escapeHtml(sheet.className || "Sem classe")}</small></div><div class="row-actions"><button class="mini" data-push-sheet="${escapeHtml(sheet.playerId)}">Reenviar</button><button class="mini" data-open-sheet="${escapeHtml(sheet.playerId)}">Abrir ficha</button></div></article>`).join("") || `<p class="muted">Nenhuma ficha salva ainda. As fichas criadas ficarão disponíveis aqui para o mestre.</p>`;
  const recipientOptions = players.map(p => `<label class="player-option"><input type="checkbox" value="${escapeHtml(p.id)}" ${selectedRecipients.has(p.id) ? "checked" : ""}/><span>${escapeHtml(p.name)}</span><small>${p.role === "GM" ? "Mestre" : "Jogador"}</small></label>`).join("") || `<p class="hint">Nenhum participante conectado.</p>`;
  const missionRows = state.missions.map(m => `<article class="window-row"><div><strong>${escapeHtml(m.title)}</strong><small>${escapeHtml(m.status)} · ${escapeHtml(m.difficulty || "Sem dificuldade")}</small></div><div class="row-actions"><button class="mini" data-mission-status="${m.id}" data-status="${m.status}">Alterar status</button><button class="mini danger" data-mission-delete="${m.id}">Excluir</button></div></article>`).join("") || `<p class="muted">Nenhuma missão cadastrada.</p>`;
  const achievements = state.achievements.map(a => `<article class="window-row"><div><strong>${escapeHtml(a.title)}</strong><small>${escapeHtml(a.description)}</small></div><button class="mini danger" data-achievement-delete="${a.id}">Excluir</button></article>`).join("") || `<p class="muted">Nenhuma conquista registrada.</p>`;
  const conditions = state.conditions.map(c => `<article class="window-row"><div><strong>${escapeHtml(c.name)}</strong><small>${escapeHtml(c.duration)} · ${escapeHtml(c.description)}</small></div><button class="mini danger" data-condition-delete="${c.id}">Excluir</button></article>`).join("") || `<p class="muted">Nenhuma condição ativa.</p>`;
  const inventoryRows = state.inventory.map(item => `<article class="window-row"><div><strong>${escapeHtml(item.name)} × ${item.quantity}</strong><small>${escapeHtml(players.find(p => p.id === item.playerId)?.name || "Participante")}: ${escapeHtml(item.description)}</small></div><button class="mini danger" data-inventory-delete="${item.id}">Remover</button></article>`).join("") || `<p class="muted">Nenhum item distribuído.</p>`;
  const history = state.history.slice(-12).reverse().map(h => `<article class="window-row"><div><strong>${escapeHtml(h.title)}</strong><small>${escapeHtml(h.kind)} · ${new Date(h.createdAt).toLocaleString()}</small><small>${escapeHtml(h.message)}</small></div></article>`).join("") || `<p class="muted">O histórico será preenchido conforme o Sistema for utilizado.</p>`;
  shell(`<main>
    <section class="panel welcome"><div class="status-line"><i></i> CONEXÃO COM A SALA ATIVA</div><h2>Central do Sistema</h2><p>Gerencie a interface holográfica, fichas de personagem e progressão da campanha.</p><div class="stats"><div><b>${state.windows.length}</b><small>JANELAS</small></div><div><b>${players.length}</b><small>PARTICIPANTES</small></div><div><b>${state.missions.length}</b><small>MISSÕES</small></div><div><b>${state.characterSheets.length}</b><small>FICHAS</small></div></div></section>
    <section class="panel"><div class="section-heading"><h3>CRIAR / EDITAR JANELA</h3><span class="chip">ENVIO IMEDIATO</span></div><p class="hint">Publicar envia a janela em tempo real para a HUD e também salva na sala para continuar disponível.</p>
      <form id="window-form" class="form"><input type="hidden" id="window-id"/><label>TÍTULO<input id="title" maxlength="90" placeholder="Ex.: Nova missão do sistema" required/></label><div class="two"><label>CATEGORIA<select id="category"><option>MISSÃO</option><option>INFORMAÇÃO</option><option>ALERTA</option><option>STATUS</option><option>EVENTO</option><option>CONQUISTA</option><option>CONDIÇÃO</option><option>RECOMPENSA</option></select></label><label>DIFICULDADE / RANK<input id="difficulty" maxlength="24" placeholder="Ex.: C / Nível 5 / Rank A"/></label></div><label>CONTEÚDO<textarea id="body" maxlength="5000" rows="6" placeholder="Escreva o conteúdo..." required></textarea></label><div class="two"><label>PRAZO<input id="deadline" maxlength="50" placeholder="Ex.: 12 dias"/></label><label>TEMPO NA TELA (SEGUNDOS)<input id="window-duration" type="number" min="1" max="3600" step="1" value="7" required/></label><label>TEMA BASE<select id="theme"><option value="blue">Azul</option><option value="red">Vermelho</option><option value="green">Verde</option><option value="purple">Roxo</option><option value="gold">Dourado</option></select></label><label>COR PERSONALIZADA<input id="custom-color" type="color" value="#0879c9" aria-label="Escolher qualquer cor para a janela"/></label></div><div class="checks"><label class="check"><input type="checkbox" id="closable" checked/> Permitir fechar pela HUD</label><label class="check"><input type="checkbox" id="pinned"/> Fixar na tela</label><label class="check"><input type="checkbox" id="minimized"/> Iniciar minimizada</label></div><label>DESTINATÁRIOS<select id="recipient-mode"><option value="all">Todos os participantes</option><option value="selected">Selecionar participantes</option></select></label><div id="recipient-list" class="recipient-list">${recipientOptions}</div><p class="hint security-note">A seleção individual filtra a HUD, mas não é confidencial: os metadados da sala são compartilhados.</p><button class="primary" type="submit">ENVIAR JANELA PARA A HUD ↗</button><button class="secondary" type="button" id="reset-form">LIMPAR FORMULÁRIO</button></form></section>
    <section class="panel"><div class="section-heading"><h3>NOTIFICAÇÃO RÁPIDA</h3><span class="chip">TEMPO REAL</span></div><form id="notice-form" class="form"><label>TÍTULO<input id="notice-title" maxlength="70" required/></label><label>MENSAGEM<textarea id="notice-message" maxlength="500" rows="2" required></textarea></label><div class="two"><label>TIPO<select id="notice-kind"><option value="MISSION">Nova missão</option><option value="WARNING">Alerta</option><option value="REWARD">Recompensa</option><option value="INFO">Informação</option></select></label><label>DURAÇÃO<select id="notice-duration"><option value="4000">4 segundos</option><option value="7000" selected>7 segundos</option><option value="12000">12 segundos</option></select></label></div><button class="primary" type="submit">ENVIAR NOTIFICAÇÃO</button><button class="secondary" type="button" id="test-notice">TESTAR POP-UP DO SISTEMA</button><p class="hint">O pop-up aparece no topo da tela de cada jogador. Ele desaparece sozinho no tempo escolhido.</p></form></section>
    <section class="panel"><div class="section-heading"><h3>FICHAS DOS JOGADORES</h3><span class="chip">SALVAS NA SALA</span></div><p class="hint">Arquivo permanente da campanha: consulte, edite e reenvie as fichas mesmo depois que o jogador desconectar. Fichas ficam na HUD do jogador até ele fechar.</p>${savedSheetRows}</section>
    <section class="panel"><div class="section-heading"><h3>FICHA DE PERSONAGEM</h3><span class="chip">ATRIBUTOS / RECURSOS</span></div><form id="sheet-form" class="form"><label>PARTICIPANTE<select id="sheet-player" required>${playerOptions}</select></label><label>NOME DO PERSONAGEM<input id="character-name" maxlength="70" placeholder="Nome do personagem" required/></label><div class="two"><label>NÍVEL<input id="sheet-level" type="number" min="1" value="1" required/></label><label>PROFICIÊNCIA (automática)<input id="sheet-prof" value="+2" readonly/></label></div><div class="three"><label>CLASSE<input id="class-name" maxlength="60" placeholder="Ex.: Cavaleiro Rúnico"/></label><label>EXP ATUAL<input id="sheet-exp" type="number" min="0" value="0"/></label><label>PONTOS DE ATRIBUTO<input id="attribute-points" type="number" min="0" value="0"/></label></div><div class="three"><label>OCUPAÇÃO 1<input id="occupation1" maxlength="40"/></label><label>OCUPAÇÃO 2<input id="occupation2" maxlength="40"/></label><label>OCUPAÇÃO 3<input id="occupation3" maxlength="40"/></label></div><h4>ATRIBUTOS</h4><div class="three">${field("for","FORÇA")}${field("des","DESTREZA")}${field("con","CONSTITUIÇÃO")}${field("int","INTELIGÊNCIA")}${field("sab","SABEDORIA")}${field("car","CARISMA")}</div><h4>RECURSOS E DEFESAS</h4><div class="three"><label>PV ATUAL<input id="hp" type="number" value="0"/></label><label>PV MÁXIMO<input id="hp-max" type="number" value="0"/></label><label>PE ATUAL<input id="pe" type="number" value="0"/></label><label>PE MÁXIMO<input id="pe-max" type="number" value="0"/></label><label>MANA ATUAL<input id="mana" type="number" value="0"/></label><label>MANA MÁXIMA<input id="mana-max" type="number" value="0"/></label><label>ESQUIVA PASSIVA<input id="passive-dodge" type="number" value="0"/></label><label>REDUÇÃO DE DANO<input id="damage-reduction" type="number" value="0"/></label></div><button class="primary" type="submit">SALVAR FICHA E ENVIAR STATUS</button></form></section>
    <section class="panel"><div class="section-heading"><h3>PROGRESSÃO DO PERSONAGEM</h3><span class="chip">EXP / NÍVEL</span></div><p class="hint">Atribua experiência e ajuste níveis. A quantidade necessária para subir de nível permanece sob controle do Mestre.</p><form id="progress-form" class="form"><label>PARTICIPANTE<select id="progress-player" required>${playerOptions}</select></label><div class="two"><label>EXP A CONCEDER<input id="progress-exp" type="number" min="0" value="100" required/></label><label>NOVO NÍVEL (opcional)<input id="progress-level" type="number" min="1" placeholder="Manter atual"/></label></div><label>OBSERVAÇÃO<input id="progress-reason" maxlength="120" placeholder="Ex.: missão concluída"/></label><button class="primary" type="submit">CONCEDER EXP / ATUALIZAR PROGRESSÃO</button></form></section>
    <section class="panel"><div class="section-heading"><h3>MISSÕES</h3><span class="chip">OBJETIVOS / RECOMPENSAS</span></div><form id="mission-form" class="form"><label>TÍTULO<input id="mission-title" maxlength="90" required/></label><label>DESCRIÇÃO<textarea id="mission-description" maxlength="1600" rows="3" required></textarea></label><div class="two"><label>DIFICULDADE / RANK<input id="mission-difficulty" maxlength="30" placeholder="Rank C"/></label><label>PRAZO<input id="mission-deadline" maxlength="50" placeholder="3 dias"/></label></div><label>OBJETIVOS (um por linha)<textarea id="mission-objectives" rows="3" placeholder="Derrotar o guardião&#10;Encontrar a relíquia"></textarea></label><label>RECOMPENSAS<textarea id="mission-rewards" rows="2" placeholder="Experiência, moedas, itens..."></textarea></label><label>TEMPO DA JANELA (SEGUNDOS)<input id="mission-duration" type="number" min="1" max="3600" value="7"/></label>${pickerHtml("mission", missionRecipients)}<button class="primary" type="submit">CRIAR E PUBLICAR MISSÃO</button></form><div class="window-list">${missionRows}</div></section>
    <section class="panel"><div class="section-heading"><h3>CONQUISTAS</h3><span class="chip">RECOMPENSAS</span></div><form id="achievement-form" class="form"><label>NOME<input id="achievement-title" maxlength="70" required/></label><label>DESCRIÇÃO<textarea id="achievement-description" maxlength="500" rows="2" required></textarea></label><label>RECOMPENSA<input id="achievement-reward" maxlength="200"/></label><label>TEMPO NA TELA (SEGUNDOS)<input id="achievement-duration" type="number" min="1" max="3600" value="9"/></label><button class="primary" type="submit">CONCEDER CONQUISTA</button></form><div class="window-list">${achievements}</div></section>
    <section class="panel"><div class="section-heading"><h3>CONDIÇÕES / EFEITOS</h3><span class="chip">ESTADOS</span></div><form id="condition-form" class="form"><label>CONDIÇÃO<input id="condition-name" maxlength="60" placeholder="Envenenado, queimando, fortalecido..." required/></label><label>EFEITO / DESCRIÇÃO<textarea id="condition-description" maxlength="500" rows="2" required></textarea></label><label>DURAÇÃO DO EFEITO<input id="condition-duration" maxlength="50" placeholder="2 rodadas / até descanso"/></label><label>TEMPO DA JANELA (SEGUNDOS)<input id="condition-window-duration" type="number" min="1" max="3600" value="7"/></label><label>APLICAR A<select id="condition-player" required>${playerOptions}</select></label><button class="primary" type="submit">APLICAR CONDIÇÃO</button></form><div class="window-list">${conditions}</div></section>
    <section class="panel"><div class="section-heading"><h3>INVENTÁRIO / ITENS</h3><span class="chip">DISTRIBUIR ITEM</span></div><form id="inventory-form" class="form"><label>PARTICIPANTE<select id="inventory-player" required>${playerOptions}</select></label><label>NOME DO ITEM<input id="inventory-name" maxlength="80" required/></label><div class="two"><label>QUANTIDADE<input id="inventory-quantity" type="number" min="1" value="1" required/></label><label>DETALHES<input id="inventory-description" maxlength="300" placeholder="Raridade, efeito, observação..."/></label></div><button class="primary" type="submit">ENTREGAR ITEM E NOTIFICAR</button></form><div class="window-list">${inventoryRows}</div></section>
    <section class="panel"><div class="section-heading"><h3>HISTÓRICO DO SISTEMA</h3><span class="chip">ÚLTIMOS EVENTOS</span></div><div class="window-list">${history}</div></section>
    <section class="panel"><div class="section-heading"><h3>JANELAS PUBLICADAS</h3><span class="chip">${state.windows.length}/30</span></div><div class="window-list">${windowRows}</div></section><footer>SISTEMA · OWLBEAR RODEO · V${APP_VERSION}</footer></main>`);
  bindEvents();
}
function bindEvents(): void {
  const recipientMode = document.querySelector<HTMLSelectElement>("#recipient-mode")!; const recipientList = document.querySelector<HTMLDivElement>("#recipient-list")!;
  recipientMode.addEventListener("change", () => recipientList.classList.toggle("hidden", recipientMode.value !== "selected"));
  recipientList.classList.toggle("hidden", recipientMode.value !== "selected");
  recipientList.querySelectorAll<HTMLInputElement>("input[type=checkbox]").forEach(input => input.addEventListener("change", () => input.checked ? selectedRecipients.add(input.value) : selectedRecipients.delete(input.value)));
  document.querySelector<HTMLFormElement>("#window-form")!.addEventListener("submit", e => { e.preventDefault(); void saveWindow(); });
  document.querySelector<HTMLButtonElement>("#reset-form")!.addEventListener("click", resetForm);
  document.querySelector<HTMLFormElement>("#notice-form")!.addEventListener("submit", e => { e.preventDefault(); void sendNotice(); });
  document.querySelector<HTMLFormElement>("#sheet-form")!.addEventListener("submit", e => { e.preventDefault(); void saveSheet(); });
  document.querySelector<HTMLSelectElement>("#sheet-player")!.addEventListener("change", () => loadSheet());
  document.querySelectorAll<HTMLButtonElement>("[data-open-sheet]").forEach(button => button.addEventListener("click", () => { const select = document.querySelector<HTMLSelectElement>("#sheet-player")!; select.value = button.dataset.openSheet!; loadSheet(); document.querySelector("#sheet-form")?.scrollIntoView({ behavior: "smooth", block: "start" }); }));
  loadSheet();
  document.querySelector<HTMLFormElement>("#progress-form")!.addEventListener("submit", e => { e.preventDefault(); void grantProgress(); });
  document.querySelector<HTMLFormElement>("#mission-form")!.addEventListener("submit", e => { e.preventDefault(); void createMission(); });
  bindPicker("mission", missionRecipients);
  document.querySelector<HTMLFormElement>("#achievement-form")!.addEventListener("submit", e => { e.preventDefault(); void createAchievement(); });
  document.querySelector<HTMLFormElement>("#condition-form")!.addEventListener("submit", e => { e.preventDefault(); void createCondition(); });
  document.querySelector<HTMLInputElement>("#sheet-level")!.addEventListener("input", e => { const level = Math.max(1, Number((e.target as HTMLInputElement).value) || 1); document.querySelector<HTMLInputElement>("#sheet-prof")!.value = `+${proficiencyForLevel(level)}`; });
  document.querySelectorAll<HTMLButtonElement>("[data-delete]").forEach(b => b.addEventListener("click", () => void deleteWindow(b.dataset.delete!)));
  document.querySelectorAll<HTMLButtonElement>("[data-edit]").forEach(b => b.addEventListener("click", () => editWindow(b.dataset.edit!)));
  document.querySelectorAll<HTMLButtonElement>("[data-mission-status]").forEach(b => b.addEventListener("click", () => void cycleMission(b.dataset.missionStatus!)));
  document.querySelectorAll<HTMLButtonElement>("[data-mission-delete]").forEach(b => b.addEventListener("click", () => void deleteModuleWindow("mission", b.dataset.missionDelete!)));
  document.querySelectorAll<HTMLButtonElement>("[data-achievement-delete]").forEach(b => b.addEventListener("click", () => void deleteModuleWindow("achievement", b.dataset.achievementDelete!)));
  document.querySelectorAll<HTMLButtonElement>("[data-condition-delete]").forEach(b => b.addEventListener("click", () => void deleteModuleWindow("condition", b.dataset.conditionDelete!)));
  document.querySelectorAll<HTMLButtonElement>("[data-inventory-delete]").forEach(b => b.addEventListener("click", () => void removeInventoryItem(b.dataset.inventoryDelete!)));
  document.querySelector<HTMLFormElement>("#inventory-form")!.addEventListener("submit", e => { e.preventDefault(); void giveInventoryItem(); });
  document.querySelector<HTMLButtonElement>("#test-notice")?.addEventListener("click", () => void sendTestNotice());
  document.querySelectorAll<HTMLButtonElement>("[data-push-sheet]").forEach(button => button.addEventListener("click", () => void pushSheet(button.dataset.pushSheet!)));
}
function resetForm(): void { document.querySelector<HTMLFormElement>("#window-form")!.reset(); document.querySelector<HTMLInputElement>("#window-id")!.value = ""; selectedRecipients.clear(); document.querySelectorAll<HTMLInputElement>("#recipient-list input").forEach(i => i.checked = false); const duration = document.querySelector<HTMLInputElement>("#window-duration"); if (duration) duration.value = "7"; }
function editWindow(windowId: string): void {
  const w = state.windows.find(x => x.id === windowId); if (!w) return;
  (document.querySelector<HTMLInputElement>("#window-id")!).value = w.id;
  (document.querySelector<HTMLInputElement>("#title")!).value = w.title;
  (document.querySelector<HTMLSelectElement>("#category")!).value = w.category;
  (document.querySelector<HTMLInputElement>("#difficulty")!).value = w.difficulty;
  (document.querySelector<HTMLTextAreaElement>("#body")!).value = w.body;
  (document.querySelector<HTMLInputElement>("#deadline")!).value = w.deadline;
  (document.querySelector<HTMLInputElement>("#window-duration")!).value = String(w.durationSeconds ?? 7);
  (document.querySelector<HTMLSelectElement>("#theme")!).value = w.theme;
  (document.querySelector<HTMLInputElement>("#custom-color")!).value = /^#[0-9a-fA-F]{6}$/.test(w.customColor || "") ? w.customColor! : "#0879c9";
  (document.querySelector<HTMLInputElement>("#closable")!).checked = w.closable;
  (document.querySelector<HTMLInputElement>("#pinned")!).checked = w.pinned;
  (document.querySelector<HTMLInputElement>("#minimized")!).checked = w.minimizedByDefault;
  (document.querySelector<HTMLSelectElement>("#recipient-mode")!).value = w.recipients;
  selectedRecipients = new Set(w.recipientIds);
  document.querySelectorAll<HTMLInputElement>("#recipient-list input").forEach(i => i.checked = selectedRecipients.has(i.value));
  document.querySelector<HTMLDivElement>("#recipient-list")!.classList.toggle("hidden", w.recipients !== "selected");
  window.scrollTo({ top: 0, behavior: "smooth" });
}
/**
 * Última falha de gravação nos metadados da sala.
 *
 * O `toast` de erro some em segundos e, sem ele, "salvei e não chegou" vira um
 * mistério. Este aviso fica na tela até uma gravação dar certo.
 */
let lastWriteError = "";

function showSaveError(message: string): void {
  lastWriteError = message;
  const existing = document.querySelector<HTMLElement>("#save-banner");
  const node = existing ?? document.createElement("p");
  node.id = "save-banner";
  node.className = "save-banner";
  node.textContent = `NÃO FOI POSSÍVEL SALVAR NA SALA: ${message}`;
  if (!existing) app.prepend(node);
}

/** Grava o estado e mantém o aviso de erro coerente com o resultado. */
async function writeState(): Promise<void> {
  try {
    await writeRoomState(state);
    lastWriteError = "";
    document.querySelector("#save-banner")?.remove();
  } catch (error) {
    showSaveError(error instanceof Error ? error.message : String(error));
    throw error;
  }
}

async function persist(historyMessage: string): Promise<void> {
  state.history.push({ id: id(), kind: "SISTEMA", title: historyMessage, message: historyMessage, createdAt: Date.now() });
  await writeState(); render();
}
async function mutate(fn: () => Promise<void>): Promise<void> { try { await fn(); } catch (e) { toast(e instanceof Error ? e.message : "Falha ao atualizar", true); } }
async function sendBroadcast(message: SystemBroadcast): Promise<void> { await OBR.broadcast.sendMessage(BROADCAST_CHANNEL, message, { destination: "ALL" }); }
async function publishWindow(item: SystemWindow): Promise<void> { await sendBroadcast({ type: "WINDOW_UPSERT", window: item }); }
async function saveWindow(): Promise<void> {
  try {
    const existingId = (document.querySelector<HTMLInputElement>("#window-id")!).value;
    const current = state.windows.find(w => w.id === existingId);
    const recipients = (document.querySelector<HTMLSelectElement>("#recipient-mode")!).value as "all" | "selected";
    if (recipients === "selected" && selectedRecipients.size === 0) throw new Error("Selecione ao menos um participante.");
    const item: SystemWindow = { id: existingId || id(), title: (document.querySelector<HTMLInputElement>("#title")!).value.trim(), category: (document.querySelector<HTMLSelectElement>("#category")!).value as WindowCategory, body: (document.querySelector<HTMLTextAreaElement>("#body")!).value, difficulty: (document.querySelector<HTMLInputElement>("#difficulty")!).value.trim(), deadline: (document.querySelector<HTMLInputElement>("#deadline")!).value.trim(), theme: (document.querySelector<HTMLSelectElement>("#theme")!).value as WindowTheme, customColor: (document.querySelector<HTMLInputElement>("#custom-color")!).value, recipients, recipientIds: recipients === "all" ? [] : [...selectedRecipients], createdAt: current?.createdAt ?? Date.now(), durationSeconds: Math.max(1, Math.min(3600, Number((document.querySelector<HTMLInputElement>("#window-duration")!).value) || 7)), closable: (document.querySelector<HTMLInputElement>("#closable")!).checked, minimizedByDefault: (document.querySelector<HTMLInputElement>("#minimized")!).checked, pinned: (document.querySelector<HTMLInputElement>("#pinned")!).checked };
    if (!item.title || !item.body.trim()) throw new Error("Preencha o título e o conteúdo.");
    state.windows = current ? state.windows.map(w => w.id === item.id ? item : w) : [...state.windows, item];
    state.history.push({ id: id(), kind: "JANELA", title: item.title, message: "Janela publicada na HUD", createdAt: Date.now() });
    await writeState(); await publishWindow(item); resetForm(); render(); toast("Janela enviada imediatamente para a HUD e salva na sala.");
  } catch (e) { toast(e instanceof Error ? e.message : "Falha ao publicar janela", true); }
}
async function deleteWindow(windowId: string): Promise<void> {
  try { state.windows = state.windows.filter(w => w.id !== windowId); state.history.push({ id: id(), kind: "JANELA", title: "Janela removida", message: windowId, createdAt: Date.now() }); await writeState(); await sendBroadcast({ type: "WINDOW_DELETE", windowId }); render(); toast("Janela excluída."); }
  catch (e) { toast(e instanceof Error ? e.message : "Falha ao excluir", true); }
}
function previewSystemNotice(notice: SystemNotice): void {
  const node = document.createElement("article");
  node.className = `system-preview kind-${String(notice.kind).toLowerCase()}`;
  node.innerHTML = `<span class="preview-kicker">SISTEMA · ${escapeHtml(noticeKindLabel(notice.kind))}</span><strong>${escapeHtml(notice.title)}</strong><p>${escapeHtml(notice.message)}</p>`;
  document.body.append(node);
  window.setTimeout(() => {
    node.classList.add("leaving");
    window.setTimeout(() => node.remove(), 420);
  }, Math.max(2500, Number(notice.duration) || 7000));
}

/**
 * Entrega o pop-up e também guarda uma cópia curta na sala: se a HUD do
 * jogador estiver fechada ou recarregando, ela exibe o aviso ao voltar.
 */
async function dispatchNotice(notice: SystemNotice): Promise<void> {
  await sendBroadcast({ type: "NOTICE", notice });
  previewSystemNotice(notice);
  state.notices = pruneNotices([...(state.notices ?? []), notice], 6);
  state.history.push({ id: id(), kind: "NOTIFICAÇÃO", title: notice.title, message: notice.message, createdAt: Date.now() });
  try {
    await writeState();
  } catch (error) {
    // A notificação já foi entregue; só a cópia persistida falhou.
    console.warn("Sistema: notificação entregue, mas não foi possível guardá-la na sala.", error);
  }
}

async function sendNotice(): Promise<void> {
  try {
    const notice: SystemNotice = {
      id: id(),
      title: valueOf("#notice-title").trim(),
      message: valueOf("#notice-message"),
      kind: valueOf("#notice-kind") as SystemNotice["kind"],
      duration: Math.max(2000, Math.min(30000, Number(valueOf("#notice-duration")) || 7000)),
      createdAt: Date.now(),
    };
    if (!notice.title || !notice.message.trim()) throw new Error("Preencha o título e a mensagem.");
    await dispatchNotice(notice);
    (document.querySelector<HTMLFormElement>("#notice-form")!).reset();
    toast("Notificação enviada para todos os jogadores.");
  } catch (e) { toast(e instanceof Error ? e.message : "Falha ao enviar", true); }
}

async function sendTestNotice(): Promise<void> {
  try {
    await dispatchNotice({
      id: id(),
      title: "NOVA MISSÃO DISPONÍVEL",
      message: "O Sistema detectou uma nova missão. Consulte a janela de missões para ver os detalhes.",
      kind: "MISSION",
      duration: 7000,
      createdAt: Date.now(),
    });
    toast("Pop-up de teste enviado. Se ele apareceu aqui, apareceu para os jogadores.");
  } catch (e) { toast(e instanceof Error ? e.message : "Falha ao enviar o teste", true); }
}
async function saveSheet(): Promise<void> {
  try {
    const playerId = valueOf("#sheet-player");
    if (!playerId) throw new Error("Selecione o participante da ficha.");
    const level = Math.max(1, numberOf("#sheet-level") || 1);
    const attributes = {} as Record<AbilityKey, number>;
    document.querySelectorAll<HTMLInputElement>("[data-attribute]").forEach(input => { attributes[input.dataset.attribute as AbilityKey] = Math.trunc(Number(input.value) || 0); });
    const owner = players.find((player) => player.id === playerId);
    const sheet: CharacterSheet = {
      playerId,
      // Nome do participante: permite reencontrar a ficha mesmo se o Owlbear
      // atribuir outro id ao jogador em uma reconexão.
      playerName: owner?.name ?? "",
      characterName: valueOf("#character-name").trim(),
      className: valueOf("#class-name").trim(),
      level,
      experience: Math.max(0, numberOf("#sheet-exp")),
      attributePoints: Math.max(0, numberOf("#attribute-points")),
      occupation1: valueOf("#occupation1").trim(),
      occupation2: valueOf("#occupation2").trim(),
      occupation3: valueOf("#occupation3").trim(),
      attributes,
      hp: numberOf("#hp"),
      hpMax: numberOf("#hp-max"),
      pe: numberOf("#pe"),
      peMax: numberOf("#pe-max"),
      mana: numberOf("#mana"),
      manaMax: numberOf("#mana-max"),
      passiveDodge: numberOf("#passive-dodge"),
      damageReduction: numberOf("#damage-reduction"),
      updatedAt: Date.now(),
    };
    if (!sheet.characterName) throw new Error("Informe o nome do personagem.");

    state.characterSheets = state.characterSheets.filter(s => s.playerId !== playerId).concat(sheet);
    // Janela permanente: a ficha fica na HUD do jogador até ele fechar ou até
    // o mestre publicar uma versão nova (não expira mais em 7 segundos).
    const window = sheetWindow(sheet);
    state.windows = state.windows.filter(x => x.id !== window.id).concat(window);
    const notice: SystemNotice = {
      id: id(),
      title: "FICHA ATUALIZADA",
      message: `${sheet.characterName} · Nível ${level}${sheet.className ? ` · ${sheet.className}` : ""}`,
      kind: "INFO",
      duration: 8000,
      createdAt: Date.now(),
      recipientIds: [playerId],
    };
    state.notices = pruneNotices([...(state.notices ?? []), notice], 6);
    state.history.push({ id: id(), kind: "FICHA", title: sheet.characterName, message: `Ficha atualizada · nível ${level}`, createdAt: Date.now() });

    // Grava primeiro (fonte da verdade) e só então avisa as HUDs.
    await writeState();
    await publishWindow(window);
    await sendBroadcast({ type: "NOTICE", notice });
    render();
    toast("Ficha salva e enviada ao participante.");
  } catch (e) { toast(e instanceof Error ? e.message : "Falha ao salvar ficha", true); }
}

/** Reenvia uma ficha já salva (útil quando o jogador fechou a janela). */
async function pushSheet(playerId: string): Promise<void> {
  await mutate(async () => {
    const window = sheetWindowFor(state, playerId);
    if (!window) throw new Error("Nenhuma ficha salva para esse participante.");
    state.windows = state.windows.filter(x => x.id !== window.id).concat(window);
    state.history.push({ id: id(), kind: "FICHA", title: window.title, message: "Ficha reenviada para a HUD", createdAt: Date.now() });
    await writeState();
    await publishWindow(window);
    render();
    toast("Ficha reenviada para o jogador.");
  });
}
async function grantProgress(): Promise<void> {
  await mutate(async () => {
    const playerId = (document.querySelector<HTMLSelectElement>("#progress-player")!).value;
    const sheet = state.characterSheets.find(x => x.playerId === playerId);
    if (!sheet) throw new Error("Cadastre uma ficha para esse participante antes de conceder EXP.");
    const amount = Math.max(0, Number((document.querySelector<HTMLInputElement>("#progress-exp")!).value) || 0);
    const requestedLevel = Number((document.querySelector<HTMLInputElement>("#progress-level")!).value);
    sheet.experience = Math.max(0, (sheet.experience ?? 0) + amount);
    if (Number.isFinite(requestedLevel) && requestedLevel >= 1) sheet.level = Math.floor(requestedLevel);
    sheet.updatedAt = Date.now();
    const reason = (document.querySelector<HTMLInputElement>("#progress-reason")!).value.trim();
    const body = `PERSONAGEM: ${sheet.characterName}\nNÍVEL: ${sheet.level} · EXP: ${sheet.experience}\nPROFICIÊNCIA: +${proficiencyForLevel(sheet.level)}\nCLASSE: ${sheet.className || "Não definida"}\nPONTOS DE ATRIBUTO: ${sheet.attributePoints ?? 0}${reason ? `\nORIGEM: ${reason}` : ""}`;
    const w: SystemWindow = { id: `sheet-${playerId}`, title: `PROGRESSÃO — ${sheet.characterName}`, category: "STATUS", body, theme: "gold", difficulty: `Nível ${sheet.level}`, deadline: "", recipients: "selected", recipientIds: [playerId], createdAt: Date.now(), durationSeconds: 0, persistent: true, closable: true, minimizedByDefault: false, pinned: true };
    state.windows = state.windows.filter(x => x.id !== w.id).concat(w);
    state.history.push({ id: id(), kind: "PROGRESSÃO", title: sheet.characterName, message: `+${amount} EXP · nível ${sheet.level}${reason ? ` · ${reason}` : ""}`, createdAt: Date.now() });
    await writeState(); await publishWindow(w);
    await sendBroadcast({ type: "NOTICE", notice: { id: id(), title: "PROGRESSÃO ATUALIZADA", message: `${sheet.characterName}: +${amount} EXP`, kind: "REWARD", duration: 7000, createdAt: Date.now() } });
    render(); toast("Progressão atualizada e enviada ao jogador.");
  });
}
async function createMission(): Promise<void> {
  try {
    // "TODOS" marcado = conjunto vazio (todos recebem); senão, os marcados.
    const everyone = document.querySelector<HTMLInputElement>('[data-pick-all="mission"]')?.checked ?? true;
    const recipients: "all" | "selected" = everyone ? "all" : "selected";
    if (recipients === "selected" && missionRecipients.size === 0) throw new Error("Marque ao menos um participante nos DESTINATÁRIOS da missão.");
    const m: SystemMission = { id: id(), title: (document.querySelector<HTMLInputElement>("#mission-title")!).value.trim(), description: (document.querySelector<HTMLTextAreaElement>("#mission-description")!).value.trim(), difficulty: (document.querySelector<HTMLInputElement>("#mission-difficulty")!).value.trim(), deadline: (document.querySelector<HTMLInputElement>("#mission-deadline")!).value.trim(), objectives: (document.querySelector<HTMLTextAreaElement>("#mission-objectives")!).value.split("\n").map(x => x.trim()).filter(Boolean), rewards: (document.querySelector<HTMLTextAreaElement>("#mission-rewards")!).value.trim(), status: "DISPONÍVEL", recipients, recipientIds: recipients === "all" ? [] : [...missionRecipients], createdAt: Date.now() };
    if (!m.title || !m.description) throw new Error("Preencha título e descrição da missão."); state.missions.push(m);
    const body = `${m.description}\n\nOBJETIVOS\n${m.objectives.map((x,i) => `${i+1}. ${x}`).join("\n") || "Sem objetivos detalhados."}\n\nRECOMPENSAS\n${m.rewards || "A definir"}`;
    const w: SystemWindow = { id: `mission-${m.id}`, title: m.title, category: "MISSÃO", body, theme: "gold", difficulty: m.difficulty, deadline: m.deadline, recipients: m.recipients, recipientIds: m.recipientIds, createdAt: Date.now(), durationSeconds: durationOf("#mission-duration"), closable: true, minimizedByDefault: false, pinned: true };
    state.windows = state.windows.filter(x => x.id !== w.id).concat(w); state.history.push({ id: id(), kind: "MISSÃO", title: m.title, message: "Nova missão publicada", createdAt: Date.now() });
    await writeState(); await publishWindow(w); (document.querySelector<HTMLFormElement>("#mission-form")!).reset(); missionRecipients.clear(); render(); toast("Missão publicada na HUD.");
  } catch (e) { toast(e instanceof Error ? e.message : "Falha ao criar missão", true); }
}
async function createAchievement(): Promise<void> {
  try { const a: SystemAchievement = { id: id(), title: (document.querySelector<HTMLInputElement>("#achievement-title")!).value.trim(), description: (document.querySelector<HTMLTextAreaElement>("#achievement-description")!).value.trim(), reward: (document.querySelector<HTMLInputElement>("#achievement-reward")!).value.trim(), recipientIds: [...selectedRecipients], createdAt: Date.now() }; if (!a.title || !a.description) throw new Error("Preencha nome e descrição."); state.achievements.push(a); const w: SystemWindow = { id: `achievement-${a.id}`, title: `CONQUISTA DESBLOQUEADA: ${a.title}`, category: "CONQUISTA", body: `${a.description}\n\nRECOMPENSA: ${a.reward || "Nenhuma recompensa definida."}`, theme: "gold", difficulty: "CONQUISTA", deadline: "", recipients: a.recipientIds.length ? "selected" : "all", recipientIds: a.recipientIds, createdAt: Date.now(), durationSeconds: durationOf("#achievement-duration"), closable: true, minimizedByDefault: false, pinned: false }; state.windows.push(w); state.history.push({ id: id(), kind: "CONQUISTA", title: a.title, message: "Conquista concedida", createdAt: Date.now() }); await writeState(); await publishWindow(w); render(); toast("Conquista concedida."); }
  catch (e) { toast(e instanceof Error ? e.message : "Falha ao conceder conquista", true); }
}
async function createCondition(): Promise<void> {
  try { const playerId = (document.querySelector<HTMLSelectElement>("#condition-player")!).value; const c: SystemCondition = { id: id(), name: (document.querySelector<HTMLInputElement>("#condition-name")!).value.trim(), description: (document.querySelector<HTMLTextAreaElement>("#condition-description")!).value.trim(), duration: (document.querySelector<HTMLInputElement>("#condition-duration")!).value.trim(), recipientIds: [playerId], createdAt: Date.now() }; if (!c.name || !c.description) throw new Error("Preencha condição e efeito."); state.conditions.push(c); const player = players.find(p => p.id === playerId); const w: SystemWindow = { id: `condition-${c.id}`, title: `CONDIÇÃO: ${c.name}`, category: "CONDIÇÃO", body: `${c.description}\n\nDURAÇÃO: ${c.duration || "Até ser removida"}`, theme: "red", difficulty: "EFEITO DE STATUS", deadline: c.duration, recipients: "selected", recipientIds: [playerId], createdAt: Date.now(), durationSeconds: durationOf("#condition-window-duration"), closable: true, minimizedByDefault: false, pinned: true }; state.windows.push(w); state.history.push({ id: id(), kind: "CONDIÇÃO", title: c.name, message: `Aplicada a ${player?.name || "participante"}`, createdAt: Date.now() }); await writeState(); await publishWindow(w); render(); toast("Condição aplicada e enviada."); }
  catch (e) { toast(e instanceof Error ? e.message : "Falha ao aplicar condição", true); }
}
async function giveInventoryItem(): Promise<void> { try { const playerId = (document.querySelector<HTMLSelectElement>("#inventory-player")!).value; const item: InventoryItem = { id: id(), playerId, name: (document.querySelector<HTMLInputElement>("#inventory-name")!).value.trim(), quantity: Math.max(1, Number((document.querySelector<HTMLInputElement>("#inventory-quantity")!).value) || 1), description: (document.querySelector<HTMLInputElement>("#inventory-description")!).value.trim(), createdAt: Date.now() }; if (!item.name) throw new Error("Informe o nome do item."); state.inventory.push(item); const w: SystemWindow = { id: `item-${item.id}`, title: `ITEM ADQUIRIDO: ${item.name}`, category: "RECOMPENSA", body: `Quantidade: ${item.quantity}\n${item.description || "Item adicionado ao inventário."}`, theme: "gold", difficulty: "INVENTÁRIO", deadline: "", recipients: "selected", recipientIds: [playerId], createdAt: Date.now(), durationSeconds: 7, closable: true, minimizedByDefault: false, pinned: false }; state.windows.push(w); state.history.push({ id: id(), kind: "INVENTÁRIO", title: item.name, message: `Quantidade ${item.quantity} entregue`, createdAt: Date.now() }); await writeState(); await publishWindow(w); (document.querySelector<HTMLFormElement>("#inventory-form")!).reset(); render(); toast("Item entregue e participante notificado."); } catch (e) { toast(e instanceof Error ? e.message : "Falha ao entregar item", true); } }
async function removeInventoryItem(itemId: string): Promise<void> { await mutate(async () => { const item = state.inventory.find(x => x.id === itemId); state.inventory = state.inventory.filter(x => x.id !== itemId); if (item) { const windowId = `item-${item.id}`; state.windows = state.windows.filter(w => w.id !== windowId); await writeState(); await sendBroadcast({ type: "WINDOW_DELETE", windowId }); } await persist("Item removido do inventário"); }); }
async function cycleMission(missionId: string): Promise<void> { await mutate(async () => { const m = state.missions.find(x => x.id === missionId); if (!m) return; const order: SystemMission["status"][] = ["DISPONÍVEL", "EM ANDAMENTO", "CONCLUÍDA", "FALHOU"]; m.status = order[(order.indexOf(m.status) + 1) % order.length]; const w = state.windows.find(x => x.id === `mission-${m.id}`); if (w) { w.body = `${m.description}\n\nSTATUS: ${m.status}\n\nOBJETIVOS\n${m.objectives.map((x,i) => `${i+1}. ${x}`).join("\n") || "Sem objetivos detalhados."}\n\nRECOMPENSAS\n${m.rewards || "A definir"}`; await writeState(); await publishWindow(w); state.history.push({ id: id(), kind: "MISSÃO", title: m.title, message: `Status alterado para ${m.status}`, createdAt: Date.now() }); await writeState(); render(); } else await persist(`Missão ${m.title}: ${m.status}`); }); }
async function deleteModuleWindow(kind: "mission" | "achievement" | "condition", moduleId: string): Promise<void> { await mutate(async () => { const windowId = `${kind}-${moduleId}`; state.windows = state.windows.filter(w => w.id !== windowId); if (kind === "mission") state.missions = state.missions.filter(x => x.id !== moduleId); if (kind === "achievement") state.achievements = state.achievements.filter(x => x.id !== moduleId); if (kind === "condition") state.conditions = state.conditions.filter(x => x.id !== moduleId); await writeState(); await sendBroadcast({ type: "WINDOW_DELETE", windowId }); state.history.push({ id: id(), kind: "SISTEMA", title: "Registro removido", message: windowId, createdAt: Date.now() }); await writeState(); render(); }); }
function loadSheet(): void {
  const select = document.querySelector<HTMLSelectElement>("#sheet-player");
  const playerId = select?.value ?? "";
  const sheet = findSheet(state, playerId);
  const setValue = (selector: string, value: string) => {
    const input = document.querySelector<HTMLInputElement>(selector);
    if (input) input.value = value;
  };

  if (!sheet) {
    // Sem ficha salva: limpa o formulário para não copiar os dados do
    // participante anterior para este.
    document.querySelector<HTMLFormElement>("#sheet-form")?.reset();
    if (select) select.value = playerId;
    setValue("#sheet-level", "1");
    setValue("#sheet-prof", "+2");
    return;
  }

  setValue("#character-name", sheet.characterName);
  setValue("#class-name", sheet.className || "");
  setValue("#sheet-exp", String(sheet.experience ?? 0));
  setValue("#attribute-points", String(sheet.attributePoints ?? 0));
  setValue("#sheet-level", String(sheet.level));
  setValue("#sheet-prof", `+${proficiencyForLevel(sheet.level)}`);
  setValue("#occupation1", sheet.occupation1 ?? "");
  setValue("#occupation2", sheet.occupation2 ?? "");
  setValue("#occupation3", sheet.occupation3 ?? "");
  for (const key of ABILITY_KEYS) setValue(`[data-attribute="${key}"]`, String(abilityValue(sheet, key)));
  for (const [selector, value] of [["#hp", sheet.hp], ["#hp-max", sheet.hpMax], ["#pe", sheet.pe], ["#pe-max", sheet.peMax], ["#mana", sheet.mana], ["#mana-max", sheet.manaMax], ["#passive-dodge", sheet.passiveDodge], ["#damage-reduction", sheet.damageReduction]] as const) {
    setValue(selector, String(value));
  }
}
function toast(message: string, error = false): void { let node = document.querySelector<HTMLDivElement>("#toast"); if (!node) { node = document.createElement("div"); node.id = "toast"; document.body.append(node); } node.textContent = message; node.className = error ? "toast error" : "toast visible"; window.setTimeout(() => node?.classList.remove("visible", "error"), 3500); }
async function loadPlayers(): Promise<void> {
  // Cada uma destas chamadas é uma mensagem para o Owlbear e pode estourar o
  // timeout de 5 s do SDK; `retry` repete antes de desistir.
  const [list, selfId, selfName] = await Promise.all([
    retry(() => OBR.party.getPlayers(), 3, 400),
    retry(() => OBR.player.getId(), 3, 400),
    retry(() => OBR.player.getName(), 2, 300).catch(() => ""),
  ]);
  myPlayerId = selfId;
  const others = list.map((player) => {
    const storedName = (player.metadata as Record<string, unknown> | undefined)?.[PLAYER_NAME_KEY];
    return { id: player.id, name: typeof storedName === "string" && storedName.trim() ? storedName.trim() : player.name || "Jogador", role: player.role };
  });
  players = [{ id: selfId, name: selfName.trim() || (isGM ? "Mestre" : "Você"), role: isGM ? "GM" : "PLAYER" }, ...others.filter((player) => player.id !== selfId)];
}
/**
 * Papel do participante com cache local.
 *
 * O Owlbear pode demorar mais que os 5 s de timeout do SDK para responder
 * `OBR_PLAYER_GET_ROLE` (visto na prática: a central morria com "Não foi
 * possível iniciar o Sistema"). Fluxo: cache local → SDK com novas tentativas
 * → (se tudo falhar) tela de reconexão com tentativas automáticas.
 */
const ROLE_CACHE_KEY = "com.projetosistema.owlbear/role";

function cachedRole(): string {
  try {
    return localStorage.getItem(ROLE_CACHE_KEY) || "";
  } catch {
    return "";
  }
}

function cacheRole(role: string): void {
  try {
    localStorage.setItem(ROLE_CACHE_KEY, role);
  } catch {
    // Sem cache: a próxima abertura pergunta de novo ao SDK.
  }
}

async function resolveRole(): Promise<boolean> {
  const role = await retry(() => OBR.player.getRole(), 5, 500);
  rememberRole(role);
  cacheRole(role);
  return role === "GM";
}

/** Confirma em segundo plano o papel vindo do cache e corrige a tela se mudou. */
async function verifyRole(): Promise<void> {
  try {
    const role = await retry(() => OBR.player.getRole(), 3, 600);
    rememberRole(role);
    cacheRole(role);
    const gm = role === "GM";
    if (gm !== isGM) {
      isGM = gm;
      render();
    }
  } catch {
    // Segue com o papel em cache; nada aqui pode travar a central.
  }
}

let listenersBound = false;
let retryBootTimer = 0;

async function initialize(): Promise<void> {
  const known = cachedRole();
  if (known === "GM" || known === "PLAYER") {
    isGM = known === "GM";
    rememberRole(known);
  } else {
    isGM = await resolveRole();
  }
  state = await readRoomState();
  await loadPlayers();
  startDiagnostics(myPlayerId);
  render();
  if (known) void verifyRole();

  if (listenersBound) return;
  listenersBound = true;

  if (isGM) {
    // Preserva integralmente os dados existentes da sala; a inicialização não
    // apaga módulos nem histórico.
    OBR.party.onChange(() => void loadPlayers().then(() => render()).catch(error => console.error("Sistema: falha ao atualizar participantes", error)));
    OBR.room.onMetadataChange((metadata: Record<string, unknown>) => {
      const next = metadata[`${"com.projetosistema.owlbear"}/room-state`] as RoomState | undefined;
      if (next?.windows) state = { ...state, ...next };
      // Não recria o DOM ao receber metadados: isso apagaria o texto digitado.
    });
    return;
  }

  // Jogador: a central é pequena e pode ser redesenhada sem perder digitação.
  OBR.party.onChange(() => void loadPlayers().then(() => renderLocked()).catch(error => console.error("Sistema: falha ao atualizar participantes", error)));
  OBR.room.onMetadataChange((metadata: Record<string, unknown>) => {
    const next = metadata[`${"com.projetosistema.owlbear"}/room-state`] as RoomState | undefined;
    if (!next) return;
    state = { ...state, ...next };
    renderLocked();
  });
}
// A página só desenha de verdade dentro do Owlbear (OBR.onReady).
// Este aviso evita a "tela vazia" quando ela é aberta numa aba comum.
window.setTimeout(() => {
  const boot = document.querySelector<HTMLElement>("#boot");
  if (!boot) return;
  const status = document.querySelector<HTMLElement>("#boot-status");
  if (status) status.textContent = "Sem resposta do Owlbear. Abra a extensão pelo ícone dela dentro da sala.";
}, 6000);

/**
 * Tela de reconexão.
 *
 * Em vez de uma parede sem saída ("Não foi possível iniciar o Sistema"), o
 * painel explica que o Owlbear não respondeu a tempo, oferece TENTAR AGORA e
 * repete sozinho a cada 2,5 s até conseguir.
 */
function renderStartFailure(message: string): void {
  app.innerHTML = `<main><section class="panel start-fail">
      <div class="status-line"><i></i> RECONECTANDO AO OWLBEAR</div>
      <h2>O Owlbear não respondeu a tempo</h2>
      <p>${escapeHtml(message)}</p>
      <p class="hint">Isso costuma acontecer logo depois de abrir o painel ou com muitas janelas abertas. Tentando de novo automaticamente…</p>
      <button type="button" class="primary" id="retry-init">TENTAR AGORA</button>
    </section></main>`;
  document.querySelector<HTMLButtonElement>("#retry-init")?.addEventListener("click", () => boot());
  if (!retryBootTimer) {
    retryBootTimer = window.setTimeout(() => {
      retryBootTimer = 0;
      boot();
    }, 2500);
  }
}

function boot(): void {
  void initialize().catch((error) => {
    const message = error instanceof Error ? error.message : "Erro desconhecido";
    recordError(message);
    console.error("Sistema: falha ao iniciar a central.", error);
    renderStartFailure(message);
  });
}

OBR.onReady(() => boot());
