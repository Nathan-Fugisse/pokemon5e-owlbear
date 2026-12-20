import OBR from "@owlbear-rodeo/sdk";
import { readRoomState, writeRoomState } from "../shared/room";
import { openHud } from "../shared/hud";
import { BROADCAST_CHANNEL, PLAYER_NAME_KEY, type RoomState, type SystemNotice, type SystemWindow, type WindowCategory, type WindowTheme } from "../shared/types";
import "./style.css";

const app = document.querySelector<HTMLDivElement>("#app")!;
let isGM = false;
let state: RoomState;
let players: Array<{ id: string; name: string; role: string }> = [];
let selectedRecipients = new Set<string>();

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[char]);
const id = () => crypto.randomUUID();

function shell(content: string): void {
  app.innerHTML = `<header class="top"><div class="brand-mark">S</div><div><div class="eyebrow">INTERFACE DE ADMINISTRAÇÃO</div><h1>SISTEMA</h1></div><button type="button" class="hud-reopen" id="open-hud">ABRIR / REABRIR HUD</button><span class="role">${isGM ? "MESTRE" : "JOGADOR"}</span></header>${content}`;
  document.querySelector<HTMLButtonElement>("#open-hud")?.addEventListener("click", () => {
    void openHud().then(() => toast("HUD aberta.")).catch((error) => toast(error instanceof Error ? error.message : "Não foi possível abrir a HUD.", true));
  });
}

function renderLocked(): void {
  shell(`<main><section class="panel welcome"><div class="status-line"><i></i> SISTEMA ONLINE</div><h2>Central de comunicação</h2><p>O painel de criação e gerenciamento é exclusivo do mestre. As janelas enviadas pelo mestre aparecerão automaticamente na HUD flutuante.</p></section><section class="panel"><h3>HUD DO JOGADOR</h3><p>A HUD é carregada automaticamente pelo background da extensão. Se não estiver visível, recarregue a sala e confirme que a extensão está habilitada.</p></section></main>`);
}

function render(): void {
  if (!isGM) return renderLocked();
  const windowRows = state.windows.length ? state.windows.map((w) => `<article class="window-row"><div><strong>${escapeHtml(w.title)}</strong><small>${escapeHtml(w.category)} · ${w.recipients === "all" ? "Todos" : `${w.recipientIds.length} selecionado(s)`}</small></div><div class="row-actions"><button class="mini" data-edit="${w.id}">Editar</button><button class="mini danger" data-delete="${w.id}">Excluir</button></div></article>`).join("") : `<p class="muted">Nenhuma janela criada nesta sala.</p>`;
  const playerOptions = players.map((p) => `<label class="player-option"><input type="checkbox" value="${escapeHtml(p.id)}" ${selectedRecipients.has(p.id) ? "checked" : ""}/><span>${escapeHtml(p.name)}</span><small>${p.role === "GM" ? "Mestre" : "Jogador"}</small></label>`).join("") || `<p class="hint">Nenhum participante conectado no momento.</p>`;
  shell(`<main>
    <section class="panel welcome"><div class="status-line"><i></i> CONEXÃO COM A SALA ATIVA</div><h2>Central do Sistema</h2><p>Crie painéis holográficos e envie notificações diretamente para a HUD dos participantes.</p><div class="stats"><div><b>${state.windows.length}</b><small>JANELAS</small></div><div><b>${players.length}</b><small>PARTICIPANTES</small></div></div></section>
    <section class="panel"><div class="section-heading"><h3>CRIAR / EDITAR JANELA</h3><span class="chip">HUD</span></div>
      <form id="window-form" class="form">
        <input type="hidden" id="window-id" />
        <label>TÍTULO<input id="title" maxlength="90" placeholder="Ex.: Nova missão do sistema" required /></label>
        <div class="two"><label>CATEGORIA<select id="category"><option>MISSÃO</option><option>INFORMAÇÃO</option><option>ALERTA</option><option>STATUS</option><option>EVENTO</option></select></label><label>DIFICULDADE<input id="difficulty" maxlength="24" placeholder="Ex.: C / Nível 5" /></label></div>
        <label>CONTEÚDO<textarea id="body" maxlength="5000" rows="6" spellcheck="true" placeholder="Escreva o conteúdo que os jogadores verão..." required></textarea></label>
        <div class="two"><label>PRAZO<input id="deadline" maxlength="50" placeholder="Ex.: 12 dias" /></label><label>TEMA<select id="theme"><option value="blue">Azul</option><option value="red">Vermelho</option><option value="green">Verde</option><option value="purple">Roxo</option><option value="gold">Dourado</option></select></label></div>
        <div class="checks"><label class="check"><input type="checkbox" id="closable" checked /> Permitir fechar pela HUD</label><label class="check"><input type="checkbox" id="pinned" /> Fixar na tela</label></div>
        <label>DESTINATÁRIOS<select id="recipient-mode"><option value="all">Todos os participantes</option><option value="selected">Selecionar participantes</option></select></label>
        <div id="recipient-list" class="recipient-list">${playerOptions}</div><p class="hint security-note">A seleção individual nesta versão controla a exibição na HUD, mas não é confidencial: os metadados da sala são compartilhados com os participantes. Não envie segredos por esse recurso.</p>
        <button class="primary" type="submit">SALVAR E PUBLICAR NA HUD <span>↗</span></button>
        <button class="secondary" type="button" id="reset-form">LIMPAR FORMULÁRIO</button>
      </form>
    </section>
    <section class="panel"><div class="section-heading"><h3>NOTIFICAÇÃO RÁPIDA</h3><span class="chip">TEMPO REAL</span></div><form id="notice-form" class="form"><label>TÍTULO<input id="notice-title" maxlength="70" placeholder="Ex.: ALERTA DO SISTEMA" required /></label><label>MENSAGEM<textarea id="notice-message" maxlength="500" rows="2" spellcheck="true" placeholder="Mensagem curta..." required></textarea></label><div class="two"><label>TIPO<select id="notice-kind"><option value="MISSION">Nova missão</option><option value="WARNING">Alerta</option><option value="REWARD">Recompensa</option><option value="INFO">Informação</option></select></label><label>DURAÇÃO<select id="notice-duration"><option value="4000">4 segundos</option><option value="7000" selected>7 segundos</option><option value="12000">12 segundos</option></select></label></div><button class="primary" type="submit">ENVIAR NOTIFICAÇÃO</button></form></section>
    <section class="panel"><div class="section-heading"><h3>JANELAS PUBLICADAS</h3><span class="chip">${state.windows.length}/30</span></div><div class="window-list">${windowRows}</div></section>
    <footer> SISTEMA · OWLBEAR RODEO · V2.0.4 </footer>
  </main>`);
  bindEvents();
}

function bindEvents(): void {
  const recipientMode = document.querySelector<HTMLSelectElement>("#recipient-mode")!;
  const recipientList = document.querySelector<HTMLDivElement>("#recipient-list")!;
  recipientMode.addEventListener("change", () => recipientList.classList.toggle("hidden", recipientMode.value !== "selected"));
  recipientList.classList.toggle("hidden", recipientMode.value !== "selected");
  recipientList.querySelectorAll<HTMLInputElement>("input[type=checkbox]").forEach((input) => input.addEventListener("change", () => input.checked ? selectedRecipients.add(input.value) : selectedRecipients.delete(input.value)));
  document.querySelector<HTMLFormElement>("#window-form")!.addEventListener("submit", (event) => { event.preventDefault(); void saveWindow(); });
  document.querySelector<HTMLButtonElement>("#reset-form")!.addEventListener("click", resetForm);
  document.querySelector<HTMLFormElement>("#notice-form")!.addEventListener("submit", (event) => { event.preventDefault(); void sendNotice(); });
  document.querySelectorAll<HTMLButtonElement>("[data-delete]").forEach((button) => button.addEventListener("click", () => void deleteWindow(button.dataset.delete!)));
  document.querySelectorAll<HTMLButtonElement>("[data-edit]").forEach((button) => button.addEventListener("click", () => editWindow(button.dataset.edit!)));
}

function resetForm(): void {
  (document.querySelector<HTMLFormElement>("#window-form")!).reset();
  (document.querySelector<HTMLInputElement>("#window-id")!).value = "";
  selectedRecipients.clear();
  const recipientList = document.querySelector<HTMLDivElement>("#recipient-list")!;
  recipientList.querySelectorAll<HTMLInputElement>("input").forEach((input) => input.checked = false);
}

function editWindow(windowId: string): void {
  const w = state.windows.find((item) => item.id === windowId);
  if (!w) return;
  (document.querySelector<HTMLInputElement>("#window-id")!).value = w.id;
  (document.querySelector<HTMLInputElement>("#title")!).value = w.title;
  (document.querySelector<HTMLSelectElement>("#category")!).value = w.category;
  (document.querySelector<HTMLInputElement>("#difficulty")!).value = w.difficulty;
  (document.querySelector<HTMLTextAreaElement>("#body")!).value = w.body;
  (document.querySelector<HTMLInputElement>("#deadline")!).value = w.deadline;
  (document.querySelector<HTMLSelectElement>("#theme")!).value = w.theme;
  (document.querySelector<HTMLInputElement>("#closable")!).checked = w.closable;
  (document.querySelector<HTMLInputElement>("#pinned")!).checked = w.pinned;
  (document.querySelector<HTMLSelectElement>("#recipient-mode")!).value = w.recipients;
  selectedRecipients = new Set(w.recipientIds);
  document.querySelectorAll<HTMLInputElement>("#recipient-list input").forEach((input) => input.checked = selectedRecipients.has(input.value));
  document.querySelector<HTMLDivElement>("#recipient-list")!.classList.toggle("hidden", w.recipients !== "selected");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function saveWindow(): Promise<void> {
  try {
    const existingId = (document.querySelector<HTMLInputElement>("#window-id")!).value;
    const current = state.windows.find((w) => w.id === existingId);
    const recipients = (document.querySelector<HTMLSelectElement>("#recipient-mode")!).value as "all" | "selected";
    if (recipients === "selected" && selectedRecipients.size === 0) throw new Error("Selecione ao menos um participante.");
    const item: SystemWindow = {
      id: existingId || id(), title: (document.querySelector<HTMLInputElement>("#title")!).value.trim(),
      category: (document.querySelector<HTMLSelectElement>("#category")!).value as WindowCategory,
      body: (document.querySelector<HTMLTextAreaElement>("#body")!).value,
      theme: (document.querySelector<HTMLSelectElement>("#theme")!).value as WindowTheme,
      difficulty: (document.querySelector<HTMLInputElement>("#difficulty")!).value.trim(), deadline: (document.querySelector<HTMLInputElement>("#deadline")!).value.trim(),
      recipients, recipientIds: recipients === "selected" ? [...selectedRecipients] : [], createdAt: current?.createdAt ?? Date.now(),
      closable: (document.querySelector<HTMLInputElement>("#closable")!).checked, minimizedByDefault: false, pinned: (document.querySelector<HTMLInputElement>("#pinned")!).checked,
    };
    if (!item.title.trim() || !item.body.trim()) throw new Error("Preencha o título e o conteúdo.");
    const next = current ? state.windows.map((w) => w.id === existingId ? item : w) : [item, ...state.windows];
    await writeRoomState({ ...state, windows: next });
    state = await readRoomState(); resetForm(); render(); toast("Janela publicada na HUD.");
  } catch (error) { toast(error instanceof Error ? error.message : "Não foi possível salvar.", true); }
}

async function deleteWindow(windowId: string): Promise<void> {
  if (!confirm("Excluir esta janela para todos os destinatários?")) return;
  try { await writeRoomState({ ...state, windows: state.windows.filter((w) => w.id !== windowId) }); state = await readRoomState(); render(); }
  catch (error) { toast(error instanceof Error ? error.message : "Falha ao excluir.", true); }
}

async function sendNotice(): Promise<void> {
  try {
    const notice: SystemNotice = { id: id(), title: (document.querySelector<HTMLInputElement>("#notice-title")!).value.trim(), message: (document.querySelector<HTMLTextAreaElement>("#notice-message")!).value, kind: (document.querySelector<HTMLSelectElement>("#notice-kind")!).value as SystemNotice["kind"], duration: Number((document.querySelector<HTMLSelectElement>("#notice-duration")!).value), createdAt: Date.now() };
    if (!notice.title.trim() || !notice.message.trim()) throw new Error("Preencha o título e a mensagem.");
    await OBR.broadcast.sendMessage(BROADCAST_CHANNEL, notice, { destination: "ALL" });
    (document.querySelector<HTMLFormElement>("#notice-form")!).reset(); toast("Notificação enviada.");
  } catch (error) { toast(error instanceof Error ? error.message : "Falha ao enviar notificação.", true); }
}

function toast(message: string, error = false): void {
  let node = document.querySelector<HTMLDivElement>("#toast");
  if (!node) { node = document.createElement("div"); node.id = "toast"; document.body.append(node); }
  node.textContent = message; node.className = error ? "toast error" : "toast visible";
  window.setTimeout(() => node?.classList.remove("visible", "error"), 3500);
}

async function loadPlayers(): Promise<void> {
  const [list, selfId, selfName, selfRole] = await Promise.all([
    OBR.party.getPlayers(),
    OBR.player.getId(),
    OBR.player.getName(),
    OBR.player.getRole(),
  ]);
  const others = list.map((p) => {
    const storedName = (p.metadata as Record<string, unknown> | undefined)?.[PLAYER_NAME_KEY];
    return {
      id: p.id,
      name: typeof storedName === "string" && storedName.trim() ? storedName.trim() : "Sincronizando nome…",
      role: p.role,
    };
  });
  players = [{ id: selfId, name: selfName.trim() || "Mestre", role: selfRole }, ...others];
}

async function initialize(): Promise<void> {
  isGM = (await OBR.player.getRole()) === "GM";
  state = await readRoomState();
  if (isGM) { await loadPlayers(); render(); OBR.party.onChange(() => { void loadPlayers().then(render).catch((error) => console.error("Sistema: falha ao atualizar participantes", error)); }); OBR.room.onMetadataChange((metadata) => { const next = metadata[`${"com.projetosistema.owlbear"}/room-state`] as RoomState | undefined; if (next?.schemaVersion === 1) { state = next; render(); } }); }
  else renderLocked();
}

OBR.onReady(() => { void initialize().catch((error) => { console.error(error); app.innerHTML = `<main><section class="panel"><h2>Não foi possível iniciar o Sistema</h2><p>${escapeHtml(error instanceof Error ? error.message : "Erro desconhecido")}</p></section></main>`; }); });
