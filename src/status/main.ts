import OBR from "@owlbear-rodeo/sdk";
import { readRoomState } from "../shared/room";
import { openHud, closeStatus } from "../shared/hud";
import { ABILITY_KEYS, ABILITY_LABELS, abilityValue, escapeHtml, findSheet, occupationsOf, percentOf } from "../shared/format";
import { APP_VERSION } from "../shared/version";
import { ROOM_KEY, STATUS_ALIVE_CHANNEL, type CharacterSheet, type RoomState } from "../shared/types";
import "./style.css";

const root = document.querySelector<HTMLDivElement>("#status-root")!;
let playerId = "";
let playerName = "";
let isGm = false;
let state: RoomState | undefined;
/** Nome de cada participante, para identificar o dono da ficha na lista do mestre. */
let partyNames = new Map<string, string>();

function bar(label: string, value: number, max: number, tone: string): string {
  return `
    <div class="res-line">
      <span class="res-label">${escapeHtml(label)}</span>
      <div class="res-bar tone-${tone}"><i style="width:${percentOf(value, max)}%"></i></div>
      <span class="res-value">${Number(value) || 0}<b>/${Number(max) || 0}</b></span>
    </div>`;
}

function sheetHtml(sheet: CharacterSheet): string {
  const occupations = occupationsOf(sheet);
  const attributes = ABILITY_KEYS
    .map((key) => `<div class="attr"><span>${ABILITY_LABELS[key]}</span><b>${abilityValue(sheet, key)}</b></div>`)
    .join("");
  const mini = [
    ["ESQUIVA", sheet.passiveDodge],
    ["RED. DANO", sheet.damageReduction],
    ["EXP", sheet.experience ?? 0],
    ["PONTOS", sheet.attributePoints ?? 0],
  ]
    .map(([label, value]) => `<div class="mini"><span>${label}</span><b>${Number(value) || 0}</b></div>`)
    .join("");

  return `
    <div class="identity">
      <div>
        <span class="kicker">CLASSE</span>
        <p class="class-name">${escapeHtml(sheet.className || "Não definida")}</p>
      </div>
      <div class="level-badge"><span>NÍVEL</span><b>${Number(sheet.level) || 1}</b></div>
    </div>
    <h1>${escapeHtml(sheet.characterName)}</h1>
    <div class="resources">
      ${bar("PV", sheet.hp, sheet.hpMax, "hp")}
      ${bar("PE", sheet.pe, sheet.peMax, "pe")}
      ${bar("MANA", sheet.mana, sheet.manaMax, "mana")}
    </div>
    <h2>ATRIBUTOS</h2>
    <div class="attributes">${attributes}</div>
    <div class="minis">${mini}</div>
    <h2>OCUPAÇÕES</h2>
    <p class="occupations">${occupations.length ? occupations.map(escapeHtml).join(" · ") : "Não definidas"}</p>
    <p class="updated">ATUALIZADO EM ${new Date(Number(sheet.updatedAt) || Date.now()).toLocaleString("pt-BR")}</p>`;
}

/** Nome de quem é a ficha (participante), tolerante a id antigo. */
function ownerOf(sheet: CharacterSheet): string {
  return partyNames.get(sheet.playerId) || sheet.playerName || "participante desconhecido";
}

/** Linha compacta com a ficha de outro participante (usada pelo mestre). */
function sheetRowHtml(sheet: CharacterSheet): string {
  return `<div class="sheet-row">
      <b>${escapeHtml(sheet.characterName)}</b>
      <span>${escapeHtml(ownerOf(sheet))} · NÍVEL ${Number(sheet.level) || 1}${sheet.className ? ` · ${escapeHtml(sheet.className)}` : ""}</span>
    </div>`;
}

/**
 * Estado vazio explicativo.
 *
 * Antes a janela só dizia "SEM FICHA REGISTRADA" — impossível saber se o mestre
 * ainda não salvou, se a ficha foi salva para outro participante ou se o id do
 * jogador mudou. Aqui a própria janela responde: quem você é, quantas fichas a
 * sala tem e quais são.
 */
function emptyHtml(): string {
  const sheets = state?.characterSheets ?? [];
  const who = `${escapeHtml(playerName || "você")}${playerId ? ` · id ${escapeHtml(playerId.slice(0, 8))}` : ""}`;

  if (!sheets.length) {
    return `<div class="empty">
        <b>SEM FICHA REGISTRADA</b>
        <p>A sala ainda não tem nenhuma ficha salva. Peça ao mestre para preencher <i>FICHA DE PERSONAGEM</i> e clicar em <b>SALVAR FICHA E ENVIAR STATUS</b>.</p>
        <p class="empty-meta">VOCÊ: ${who} · FICHAS NA SALA: 0</p>
      </div>`;
  }

  if (isGm) {
    return `<div class="empty">
        <b>VOCÊ É O MESTRE</b>
        <p>Esta janela mostra a ficha do participante conectado — por isso ela fica vazia na conta do mestre. As fichas salvas na sala estão abaixo; para ver uma delas por inteiro, use <i>Abrir ficha</i> na central.</p>
        <p class="empty-meta">FICHAS NA SALA: ${sheets.length}</p>
        <div class="sheet-rows">${sheets.map(sheetRowHtml).join("")}</div>
      </div>`;
  }

  return `<div class="empty">
      <b>NENHUMA FICHA VINCULADA A VOCÊ</b>
      <p>A sala tem ${sheets.length} ficha(s) salva(s), mas nenhuma está ligada ao seu nome. Peça ao mestre para salvar de novo, escolhendo <b>${escapeHtml(playerName || "seu nome")}</b> em PARTICIPANTE.</p>
      <p class="empty-meta">VOCÊ: ${who} · FICHAS NA SALA: ${sheets.length}</p>
      <div class="sheet-rows">${sheets.map((sheet) => `<div class="sheet-row"><b>${escapeHtml(sheet.characterName)}</b><span>nível ${Number(sheet.level) || 1}</span></div>`).join("")}</div>
    </div>`;
}

function render(): void {
  const sheet = findSheet(state, playerId, playerName);
  root.innerHTML = `
    <div class="sheet-panel">
      <span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span>
      <header>
        <span class="status-badge" aria-hidden="true">◈</span>
        <div class="title-block">
          <span class="system-kicker">SISTEMA · FICHA DO PERSONAGEM</span>
          <span class="system-sub">${escapeHtml(playerName || "PARTICIPANTE")} · CONEXÃO DIRETA COM A SALA · v${escapeHtml(APP_VERSION)}</span>
        </div>
        <button type="button" class="close" id="close-status" aria-label="Fechar ficha">×</button>
      </header>
      <div class="scroll">
        ${sheet ? sheetHtml(sheet) : emptyHtml()}
      </div>
      <footer>
        <button type="button" class="ghost" id="refresh-status">ATUALIZAR</button>
        <button type="button" class="ghost" id="open-hud">ABRIR HUD</button>
        <button type="button" class="primary" id="close-footer">FECHAR</button>
      </footer>
    </div>`;

  document.querySelector<HTMLButtonElement>("#close-status")?.addEventListener("click", () => void closeStatus());
  document.querySelector<HTMLButtonElement>("#close-footer")?.addEventListener("click", () => void closeStatus());
  document.querySelector<HTMLButtonElement>("#open-hud")?.addEventListener("click", () => void openHud().catch(() => undefined));
  document.querySelector<HTMLButtonElement>("#refresh-status")?.addEventListener("click", () => void refresh());
}

/** Relê a sala do zero (o mestre pode ter salvado antes desta janela abrir). */
async function refresh(): Promise<void> {
  try {
    state = await readRoomState();
    partyNames = new Map((await OBR.party.getPlayers().catch(() => [])).map((player) => [player.id, player.name]));
    render();
  } catch (error) {
    console.error("Sistema status:", error);
  }
}

OBR.onReady(() => {
  void (async () => {
    playerId = await OBR.player.getId();
    playerName = await OBR.player.getName().catch(() => "");
    isGm = (await OBR.player.getRole().catch(() => "PLAYER")) === "GM";
    await refresh();

    // Enquanto esta janela existir, o processo de fundo não reabre a HUD em cima
    // dela (evita disputa de modais). Ao fechar, os batimentos param.
    const ping = () => {
      try {
        void OBR.broadcast
          .sendMessage(STATUS_ALIVE_CHANNEL, { playerId, at: Date.now() }, { destination: "ALL" })
          .catch(() => undefined);
      } catch {
        // Sem broadcast a janela continua funcionando; só não anuncia presença.
      }
    };
    ping();
    window.setInterval(ping, 3000);

    OBR.room.onMetadataChange((metadata: Record<string, unknown>) => {
      const next = metadata[ROOM_KEY] as RoomState | undefined;
      if (!next) return;
      state = { ...(state ?? next), ...next };
      render();
    });

    // Participantes entram e saem: mantém os nomes da lista do mestre em dia.
    OBR.party.onChange((players) => {
      partyNames = new Map(players.map((player) => [player.id, player.name]));
      render();
    });
  })().catch((error) => {
    console.error("Sistema status:", error);
    root.innerHTML = `<div class="sheet-panel"><div class="scroll"><div class="empty"><b>FALHA AO CARREGAR</b><p>${escapeHtml(error instanceof Error ? error.message : "Erro desconhecido")}</p></div></div></div>`;
  });
});
