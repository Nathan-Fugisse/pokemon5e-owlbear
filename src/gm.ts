// ─── Central do Mestre: administração completa da campanha ──────────────────
import {
  ATTRS,
  ATTR_NAMES,
  EQUIP_SLOTS,
  MAX_LEVEL,
  MISSION_CATS,
  PLAYER_KEY,
  RARITIES,
  ROOM_META_LIMIT,
  SKILLS,
  attrMod,
  defaultRoom,
  defaultSheet,
  fmtMod,
  levelForXp,
  profForLevel,
  xpForLevel,
} from "./config";
import {
  S,
  closeWindowCmd,
  emit,
  gmCommand,
  gmNotify,
  roomMetaSize,
  saveRoom,
  sendWindow,
} from "./store";
import { notify, type PartyPlayer } from "./obr";
import type { Sheet } from "./types";
import { esc, fmtBody, fmtBytes, fmtNum, fmtTime, preserveInputs, uid } from "./util";

const TABS: [string, string][] = [
  ["players", "Jogadores"],
  ["character", "Personagem"],
  ["windows", "Janelas"],
  ["notify", "Notificações"],
  ["missions", "Missões"],
  ["items", "Itens"],
  ["classes", "Classes"],
  ["achievements", "Conquistas"],
  ["crafting", "Crafting"],
  ["requests", "Pedidos"],
  ["history", "Histórico"],
  ["config", "Config"],
];

export function renderGM(app: HTMLElement): void {
  const cfg = S.room.cfg;
  const size = roomMetaSize();
  const pct = Math.min(100, (size / ROOM_META_LIMIT) * 100);
  const meterCls = size > ROOM_META_LIMIT * 0.85 ? "over" : size > ROOM_META_LIMIT * 0.6 ? "warn" : "";

  app.innerHTML = `
    <div class="scanlines">
      <header class="sys-header">
        <div>
          <div class="sys-logo">${esc(cfg.name)}</div>
          <div class="sys-sub">Central do Mestre</div>
        </div>
        <div class="spacer"></div>
        <div style="min-width:180px">
          <div class="bar-label"><span>METADATA DA SALA</span><span>${fmtBytes(size)} / ${fmtBytes(ROOM_META_LIMIT)}</span></div>
          <div class="meter ${meterCls}"><i style="width:${pct}%"></i></div>
        </div>
      </header>
      <nav class="sys-tabs">
        ${TABS.map(
          ([id, label]) =>
            `<button class="tab-btn ${S.gmTab === id ? "active" : ""}" data-act="tab" data-tab="${id}">${label}${id === "requests" && S.room.reqs.length ? ` (${S.room.reqs.length})` : ""}</button>`
        ).join("")}
      </nav>
      <main id="gm-content"></main>
    </div>`;

  const content = app.querySelector<HTMLElement>("#gm-content")!;
  preserveInputs(content, () => {
    content.innerHTML = renderTab();
  });

  app.onclick = (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!el) return;
    void handleAct(el.dataset.act!, el);
  };
}

function renderTab(): string {
  switch (S.gmTab) {
    case "character":
      return tabCharacter();
    case "windows":
      return tabWindows();
    case "notify":
      return tabNotify();
    case "missions":
      return tabMissions();
    case "items":
      return tabItems();
    case "classes":
      return tabClasses();
    case "achievements":
      return tabAchievements();
    case "crafting":
      return tabCrafting();
    case "requests":
      return tabRequests();
    case "history":
      return tabHistory();
    case "config":
      return tabConfig();
    default:
      return tabPlayers();
  }
}

// ─── Helpers de formulário ──────────────────────────────────────────────────

function field(label: string, inner: string): string {
  return `<div class="field"><label>${label}</label>${inner}</div>`;
}
function inp(fid: string, value: string, type = "text", ph = ""): string {
  return `<input class="input" type="${type}" data-fid="${fid}" value="${esc(value)}" placeholder="${esc(ph)}">`;
}
function sel(fid: string, opts: [string, string][], value: string): string {
  return `<select class="select" data-fid="${fid}">${opts
    .map(([v, t]) => `<option value="${esc(v)}" ${v === value ? "selected" : ""}>${esc(t)}</option>`)
    .join("")}</select>`;
}
function ta(fid: string, value: string, ph = ""): string {
  return `<textarea class="textarea" data-fid="${fid}" placeholder="${esc(ph)}">${esc(value)}</textarea>`;
}
function btn(act: string, label: string, data: Record<string, string> = {}, cls = ""): string {
  const attrs = Object.entries(data)
    .map(([k, v]) => ` data-${k}="${esc(v)}"`)
    .join("");
  return `<button class="btn ${cls}" data-act="${act}"${attrs}>${label}</button>`;
}

function val(app: HTMLElement, fid: string): string {
  return app.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[data-fid="${fid}"]`)?.value ?? "";
}

function players(): PartyPlayer[] {
  return S.party.filter((p) => p.role === "PLAYER");
}

function sheetOf(p: PartyPlayer): Sheet {
  const raw = p.metadata[PLAYER_KEY] as Partial<Sheet> | undefined;
  if (raw && typeof raw === "object") {
    const base = defaultSheet(p.name);
    return {
      ...base,
      ...raw,
      occ: Array.isArray(raw.occ) ? raw.occ : ["", "", ""],
      attr: { ...base.attr, ...(raw.attr ?? {}) },
      res: { ...base.res, ...(raw.res ?? {}) },
      skills: { ...base.skills, ...(raw.skills ?? {}) },
      inv: Array.isArray(raw.inv) ? raw.inv : [],
      eq: raw.eq && typeof raw.eq === "object" ? raw.eq : {},
      abl: Array.isArray(raw.abl) ? raw.abl : [],
      ach: Array.isArray(raw.ach) ? raw.ach : [],
      cond: Array.isArray(raw.cond) ? raw.cond : [],
      mis: raw.mis && typeof raw.mis === "object" ? raw.mis : {},
      titles: Array.isArray(raw.titles) ? raw.titles : [],
      applied: Array.isArray(raw.applied) ? raw.applied : [],
    };
  }
  return defaultSheet(p.name);
}

function selPlayer(): PartyPlayer | undefined {
  return S.party.find((p) => p.id === S.selPlayer);
}

function targetOpts(selected: string[] = []): string {
  return players()
    .map(
      (p) => `
      <label class="check">
        <input type="checkbox" data-fid="tgt-${p.id}" ${selected.includes(p.id) ? "checked" : ""}>
        ${esc(sheetOf(p).name)} (${esc(p.name)})
      </label>`
    )
    .join("");
}

function getTargets(app: HTMLElement): string[] | "all" {
  if (val(app, "tgt-all") === "on") return "all";
  const ids = players()
    .filter((p) => val(app, `tgt-${p.id}`) === "on")
    .map((p) => p.id);
  return ids.length ? ids : "all";
}

// ─── Jogadores ──────────────────────────────────────────────────────────────

function tabPlayers(): string {
  const list = S.party
    .map((p) => {
      const sh = p.role === "PLAYER" ? sheetOf(p) : null;
      return `
      <div class="list-item">
        <div class="row between">
          <span class="li-title">${esc(p.name)} ${p.role === "GM" ? `<span class="tag cat">Mestre</span>` : ""}</span>
          ${p.role === "PLAYER" ? btn("select", "Administrar", { id: p.id }, "sm") : ""}
        </div>
        <div class="li-meta">
          ${sh ? `${esc(sh.name)} · Nível ${sh.lvl} · ${fmtNum(sh.xp)} XP · ${esc(sh.cls || "sem classe")}` : "Mestre da sala"}
        </div>
      </div>`;
    })
    .join("");
  return `<section class="card"><h3>Participantes da sala</h3>${list || `<div class="empty">Nenhum participante conectado.</div>`}</section>`;
}

// ─── Personagem ─────────────────────────────────────────────────────────────

function tabCharacter(): string {
  const p = selPlayer();
  if (!p) return `<div class="empty">Selecione um jogador na aba Jogadores.</div>`;
  const sh = sheetOf(p);
  const atMaxLevel = sh.lvl >= MAX_LEVEL;
  const next = atMaxLevel ? 0 : xpForLevel(sh.lvl + 1, S.room.cfg.xp);

  const attrFields = ATTRS.map(
    (a) => `
    <div class="field"><label>${a} · ${ATTR_NAMES[a]} (${fmtMod(attrMod(sh.attr[a] ?? 10))})</label>
      ${inp(`attr-${a}`, String(sh.attr[a] ?? 10), "number")}</div>`
  ).join("");

  const resFields = (
    [
      ["pv", "PV atual", "pvMax", "PV máx."],
      ["pe", "PE atual", "peMax", "PE máx."],
      ["mana", "Mana atual", "manaMax", "Mana máx."],
    ] as const
  )
    .map(
      ([k, lk, mk, lm]) => `
      <div class="field"><label>${lk}</label>${inp(`res-${k}`, String(sh.res[k]), "number")}</div>
      <div class="field"><label>${lm}</label>${inp(`res-${mk}`, String(sh.res[mk]), "number")}</div>`
    )
    .join("");

  const skillFields = SKILLS.map(
    (sk) => `
    <div class="field"><label>${sk.name} (${sk.attr})</label>${inp(`sk-${sk.id}`, String(sh.skills[sk.id] ?? 0), "number")}</div>`
  ).join("");

  const eqFields = EQUIP_SLOTS.map((slot) => {
    const itemId = sh.eq[slot];
    return `
    <div class="field"><label>${slot}</label>
      ${sel(`eq-${slot}`, [["", "— vazio —"], ...sh.inv.map((i) => [i.id, i.name] as [string, string])], itemId ?? "")}</div>`;
  }).join("");

  return `
  <section class="card">
    <h3>${esc(sh.name)} <span class="muted">(${esc(p.name)})</span></h3>
    <div class="grid cols-3">
      ${field("Nome do personagem", inp("c-name", sh.name))}
      ${field("Classe", sel("c-cls", [["", "—"], ...S.room.classes.map((c) => [c.name, c.name] as [string, string])], sh.cls))}
      ${field("Nível", inp("c-lvl", String(sh.lvl), "number"))}
      ${field("XP total", inp("c-xp", String(sh.xp), "number"))}
      ${field("Pontos disponíveis", inp("c-pts", String(sh.pts), "number"))}
      ${field("Ocupação 1", inp("c-occ0", sh.occ[0] ?? ""))}
      ${field("Ocupação 2", inp("c-occ1", sh.occ[1] ?? ""))}
      ${field("Ocupação 3", inp("c-occ2", sh.occ[2] ?? ""))}
    </div>
    <div class="row">
      ${btn("saveSheet", "Salvar ficha completa", {}, "primary")}
      ${btn("resetSheet", "Recriar ficha", {}, "danger")}
    </div>
    <p class="small muted">Nível ${sh.lvl}${atMaxLevel ? " · nível máximo" : ` · próximo nível em ${fmtNum(next)} XP`} · proficiência +${profForLevel(sh.lvl)}</p>
  </section>

  <section class="card">
    <h3>Atributos</h3>
    <div class="grid cols-3">${attrFields}</div>
    <h3 style="margin-top:16px">Recursos</h3>
    <div class="grid cols-3">
      ${resFields}
      ${field("Esquiva Passiva", inp("res-dodge", String(sh.res.dodge), "number"))}
      ${field("Redução de Dano", inp("res-dr", String(sh.res.dr), "number"))}
    </div>
    ${btn("saveSheet", "Salvar atributos e recursos", {}, "primary")}
  </section>

  <section class="card">
    <h3>Bônus de perícias</h3>
    <div class="grid cols-3">${skillFields}</div>
    ${btn("saveSheet", "Salvar perícias", {}, "primary")}
  </section>

  <section class="card">
    <h3>Equipamentos</h3>
    <div class="grid cols-3">${eqFields}</div>
    ${btn("saveSheet", "Salvar equipamentos", {}, "primary")}
  </section>

  <section class="card">
    <h3>Concessões rápidas</h3>
    <div class="grid cols-3">
      ${field("Conceder XP", inp("g-xp", "", "number", "ex.: 150"))}
      ${field("Conceder pontos", inp("g-pts", "", "number", "ex.: 2"))}
      ${field("Título", inp("g-title", "", "text", "ex.: Matador de Dragões"))}
    </div>
    <div class="row">
      ${btn("grantXp", "Conceder XP")}
      ${btn("grantPts", "Conceder pontos")}
      ${btn("grantTitle", "Conceder título")}
    </div>
    <hr class="divider">
    <div class="grid cols-2">
      ${field("Item da biblioteca", sel("g-item", [["", "—"], ...S.room.items.map((i) => [i.id, i.name] as [string, string])], ""))}
      ${field("Conquista", sel("g-ach", [["", "—"], ...S.room.ach.map((a) => [a.id, a.name] as [string, string])], ""))}
      ${field("Missão", sel("g-mis", [["", "—"], ...S.room.mis.map((m) => [m.id, m.title] as [string, string])], ""))}
      ${field("Classe", sel("g-cls", [["", "—"], ...S.room.classes.map((c) => [c.name, c.name] as [string, string])], ""))}
    </div>
    <div class="row">
      ${btn("grantItem", "Conceder item")}
      ${btn("grantAch", "Conceder conquista")}
      ${btn("assignMis", "Atribuir missão")}
      ${btn("setCls", "Definir classe")}
    </div>
    <hr class="divider">
    <div class="grid cols-2">
      ${field("Nova habilidade — nome", inp("ab-name", "", "text", "ex.: Golpe Flamejante"))}
      ${field("Categoria", inp("ab-cat", "", "text", "ex.: Combate"))}
      ${field("Nível", inp("ab-lvl", "1", "number"))}
      ${field("Custo", inp("ab-cost", "", "text", "ex.: 10 PE"))}
      ${field("Recarga", inp("ab-cd", "", "text", "ex.: 3 rodadas"))}
      ${field("Requisitos", inp("ab-req", "", "text"))}
    </div>
    ${field("Descrição / efeitos", ta("ab-desc", "", "Descreva a habilidade e seus efeitos"))}
    ${btn("grantAbility", "Conceder habilidade")}
    <hr class="divider">
    <div class="grid cols-3">
      ${field("Condição — nome", inp("cd-name", "", "text", "ex.: Envenenado"))}
      ${field("Duração", inp("cd-dur", "", "text", "ex.: 3 rodadas"))}
    </div>
    ${field("Descrição da condição", ta("cd-desc", ""))}
    ${btn("grantCond", "Aplicar condição")}
    <hr class="divider">
    <div class="grid cols-2">
      ${field("Progresso da missão (%)", inp("mp-prog", "", "number", "0–100"))}
      ${field("Missão", sel("mp-mis", [["", "—"], ...S.room.mis.map((m) => [m.id, m.title] as [string, string])], ""))}
    </div>
    <div class="row">
      ${btn("setProg", "Atualizar progresso")}
      ${btn("misDone", "Concluir missão", {}, "gold")}
      ${btn("misFail", "Falhar missão", {}, "danger")}
    </div>
  </section>`;
}

// ─── Janelas ────────────────────────────────────────────────────────────────

function tabWindows(): string {
  const lib = S.room.win.length
    ? S.room.win
        .map(
          (w) => `
        <div class="list-item">
          <div class="row between">
            <span class="li-title">${esc(w.title)}</span>
            <span class="row">
              ${btn("sendWin", "Enviar", { id: w.id }, "sm primary")}
              ${btn("editWin", "Editar", { id: w.id }, "sm")}
              ${btn("delWin", "Excluir", { id: w.id }, "sm danger")}
            </span>
          </div>
          <div class="li-meta">${fmtBody(w.body.slice(0, 140))}${w.body.length > 140 ? "…" : ""}</div>
        </div>`
        )
        .join("")
    : `<div class="empty">Nenhuma janela na biblioteca.</div>`;

  const active = S.room.activeWin.length
    ? S.room.activeWin
        .map(
          (w) => `
        <div class="list-item">
          <div class="row between">
            <span class="li-title">${esc(w.title)}</span>
            <span class="row">
              ${btn("reopenWin", "Reabrir", { id: w.id }, "sm")}
              ${btn("closeWin", "Encerrar", { id: w.id }, "sm danger")}
            </span>
          </div>
          <div class="li-meta">Enviada em ${fmtTime(w.ts)}${w.ttl ? ` · expira em ${w.ttl}s` : ""}</div>
        </div>`
        )
        .join("")
    : `<div class="empty">Nenhuma janela ativa.</div>`;

  return `
  <section class="card">
    <h3>Nova janela</h3>
    <div class="grid cols-2">
      ${field("Título", inp("w-title", "", "text", "ex.: ALERTA DE MISSÃO"))}
      ${field("Cor (opcional)", inp("w-color", "", "text", "ex.: #ffd54a"))}
    </div>
    ${field("Conteúdo (use **negrito** e *itálico*)", ta("w-body", "", "Texto exibido na janela holográfica"))}
    ${btn("addWin", "Adicionar à biblioteca", {}, "primary")}
  </section>
  <section class="card"><h3>Biblioteca de janelas</h3>${lib}</section>
  <section class="card">
    <h3>Envio</h3>
    ${field("Janela", sel("sw-id", [["", "—"], ...S.room.win.map((w) => [w.id, w.title] as [string, string])], ""))}
    ${field("Expiração (segundos, 0 = permanente)", inp("sw-ttl", "0", "number"))}
    <label class="check"><input type="checkbox" data-fid="tgt-all"> Enviar para todos</label>
    <div style="margin:8px 0">${targetOpts()}</div>
    ${btn("sendWinSel", "Enviar janela", {}, "primary")}
  </section>
  <section class="card"><h3>Janelas ativas (persistentes)</h3>${active}</section>`;
}

// ─── Notificações / avaliações ──────────────────────────────────────────────

function tabNotify(): string {
  return `
  <section class="card">
    <h3>Notificação rápida</h3>
    <div class="grid cols-2">
      ${field("Título", inp("n-title", "SISTEMA", "text"))}
      ${field("Estilo", sel("n-variant", [["INFO", "Informação"], ["SUCCESS", "Sucesso"], ["WARNING", "Aviso"], ["ERROR", "Erro"], ["DEFAULT", "Padrão"]], "INFO"))}
    </div>
    ${field("Mensagem", ta("n-body", "", "Mensagem exibida aos jogadores"))}
    <label class="check"><input type="checkbox" data-fid="tgt-all"> Enviar para todos</label>
    <div style="margin:8px 0">${targetOpts()}</div>
    ${btn("sendNotify", "Enviar notificação", {}, "primary")}
  </section>
  <section class="card">
    <h3>Avaliação do Sistema</h3>
    <p class="small muted">Envia uma janela de avaliação com resultado (estilo FFF-Class Trashero).</p>
    ${field("Jogador", sel("ev-player", [["", "—"], ...players().map((p) => [p.id, `${sheetOf(p).name} (${p.name})`] as [string, string])], ""))}
    ${field("Título da avaliação", inp("ev-title", "AVALIAÇÃO CONCLUÍDA", "text"))}
    ${field("Resultado", ta("ev-body", "", "Descreva o resultado da avaliação"))}
    ${btn("sendEval", "Enviar avaliação", {}, "gold")}
  </section>`;
}

// ─── Missões ────────────────────────────────────────────────────────────────

function tabMissions(): string {
  const lib = S.room.mis.length
    ? S.room.mis
        .map(
          (m) => `
        <div class="list-item">
          <div class="row between">
            <span class="li-title">${esc(m.title)}</span>
            <span class="row">
              ${btn("editMis", "Editar", { id: m.id }, "sm")}
              ${btn("delMis", "Excluir", { id: m.id }, "sm danger")}
            </span>
          </div>
          <div class="li-meta"><span class="tag cat">${esc(m.cat)}</span> <span class="tag">${esc(m.diff)}</span> ${esc(m.desc.slice(0, 90))}${m.desc.length > 90 ? "…" : ""}</div>
        </div>`
        )
        .join("")
    : `<div class="empty">Nenhuma missão na biblioteca.</div>`;

  return `
  <section class="card">
    <h3>Nova missão</h3>
    <div class="grid cols-3">
      ${field("Título", inp("m-title", "", "text", "ex.: Derrotar o Lorde Demônio"))}
      ${field("Categoria", sel("m-cat", MISSION_CATS.map((c) => [c, c] as [string, string]), "Principal"))}
      ${field("Dificuldade", inp("m-diff", "", "text", "ex.: Rank S"))}
      ${field("Prazo", inp("m-deadline", "", "text", "ex.: 3 dias"))}
    </div>
    ${field("Descrição", ta("m-desc", ""))}
    ${field("Objetivos", ta("m-obj", "", "Objetivo 1; Objetivo 2"))}
    <div class="grid cols-2">
      ${field("Recompensa", ta("m-reward", "", "ex.: 500 XP, item Lendário"))}
      ${field("Penalidade", ta("m-penalty", ""))}
    </div>
    ${btn("addMis", "Adicionar missão", {}, "primary")}
  </section>
  <section class="card"><h3>Biblioteca de missões</h3>${lib}</section>
  <section class="card">
    <h3>Atribuir missão</h3>
    ${field("Missão", sel("am-id", [["", "—"], ...S.room.mis.map((m) => [m.id, m.title] as [string, string])], ""))}
    <label class="check"><input type="checkbox" data-fid="tgt-all"> Para todos os jogadores</label>
    <div style="margin:8px 0">${targetOpts()}</div>
    ${btn("assignMisSel", "Atribuir", {}, "primary")}
  </section>`;
}

// ─── Itens ──────────────────────────────────────────────────────────────────

function tabItems(): string {
  const lib = S.room.items.length
    ? S.room.items
        .map(
          (i) => `
        <div class="list-item">
          <div class="row between">
            <span class="li-title rarity-${esc(i.rarity)}">${esc(i.name)}</span>
            <span class="row">
              ${btn("editItem", "Editar", { id: i.id }, "sm")}
              ${btn("delItem", "Excluir", { id: i.id }, "sm danger")}
            </span>
          </div>
          <div class="li-meta">${esc(i.cat)} · ${esc(i.rarity)}${i.weight ? ` · Peso: ${esc(i.weight)}` : ""}</div>
        </div>`
        )
        .join("")
    : `<div class="empty">Nenhum item na biblioteca.</div>`;

  return `
  <section class="card">
    <h3>Novo item</h3>
    <div class="grid cols-3">
      ${field("Nome", inp("i-name", "", "text", "ex.: Espada do Amanhecer"))}
      ${field("Categoria", inp("i-cat", "", "text", "ex.: Arma"))}
      ${field("Raridade", sel("i-rarity", RARITIES.map((r) => [r, r] as [string, string]), "Comum"))}
      ${field("Peso", inp("i-weight", "", "text", "ex.: 2 kg"))}
      ${field("Atributos", inp("i-attrs", "", "text", "ex.: FOR +2"))}
      ${field("Bônus", inp("i-bonus", "", "text"))}
      ${field("Requisitos", inp("i-req", "", "text", "ex.: Nível 5"))}
    </div>
    ${field("Descrição", ta("i-desc", ""))}
    ${field("Efeitos especiais", ta("i-fx", ""))}
    ${btn("addItem", "Adicionar item", {}, "primary")}
  </section>
  <section class="card"><h3>Biblioteca de itens</h3>${lib}</section>`;
}

// ─── Classes ────────────────────────────────────────────────────────────────

function tabClasses(): string {
  const lib = S.room.classes.length
    ? S.room.classes
        .map(
          (c) => `
        <div class="list-item">
          <div class="row between">
            <span class="li-title">${esc(c.name)}</span>
            <span class="row">
              ${btn("editCls", "Editar", { id: c.id }, "sm")}
              ${btn("delCls", "Excluir", { id: c.id }, "sm danger")}
            </span>
          </div>
          <div class="li-meta">${fmtBody(c.desc.slice(0, 120))}${c.desc.length > 120 ? "…" : ""}</div>
          ${c.req ? `<div class="li-meta"><strong>Requisitos:</strong> ${esc(c.req)}</div>` : ""}
        </div>`
        )
        .join("")
    : `<div class="empty">Nenhuma classe cadastrada.</div>`;

  return `
  <section class="card">
    <h3>Nova classe</h3>
    <div class="grid cols-2">
      ${field("Nome", inp("c-name", "", "text", "ex.: Cavaleiro do Abismo"))}
      ${field("Requisitos", inp("c-req", "", "text", "ex.: Nível 10, FOR 16"))}
    </div>
    ${field("Descrição", ta("c-desc", ""))}
    ${btn("addCls", "Adicionar classe", {}, "primary")}
  </section>
  <section class="card"><h3>Classes</h3>${lib}</section>`;
}

// ─── Conquistas ─────────────────────────────────────────────────────────────

function tabAchievements(): string {
  const lib = S.room.ach.length
    ? S.room.ach
        .map(
          (a) => `
        <div class="list-item">
          <div class="row between">
            <span class="li-title" style="color:var(--gold)">${esc(a.name)}</span>
            <span class="row">
              ${btn("editAch", "Editar", { id: a.id }, "sm")}
              ${btn("delAch", "Excluir", { id: a.id }, "sm danger")}
            </span>
          </div>
          <div class="li-meta">${fmtBody(a.desc)}</div>
        </div>`
        )
        .join("")
    : `<div class="empty">Nenhuma conquista cadastrada.</div>`;

  return `
  <section class="card">
    <h3>Nova conquista</h3>
    ${field("Nome", inp("a-name", "", "text", "ex.: Primeiro Sangue"))}
    ${field("Descrição", ta("a-desc", ""))}
    ${btn("addAch", "Adicionar conquista", {}, "primary")}
  </section>
  <section class="card"><h3>Conquistas</h3>${lib}</section>`;
}

// ─── Crafting ───────────────────────────────────────────────────────────────

function tabCrafting(): string {
  const lib = S.room.rec.length
    ? S.room.rec
        .map(
          (r) => `
        <div class="list-item">
          <div class="row between">
            <span class="li-title">${esc(r.name)}</span>
            <span class="row">
              ${btn("editRec", "Editar", { id: r.id }, "sm")}
              ${btn("delRec", "Excluir", { id: r.id }, "sm danger")}
            </span>
          </div>
          <div class="li-meta"><strong>Materiais:</strong> ${esc(r.mats)}</div>
          <div class="li-meta"><strong>Produto:</strong> ${esc(r.product)}</div>
        </div>`
        )
        .join("")
    : `<div class="empty">Nenhuma receita cadastrada.</div>`;

  return `
  <section class="card">
    <h3>Nova receita</h3>
    <div class="grid cols-2">
      ${field("Nome da receita", inp("r-name", "", "text", "ex.: Poção de Cura"))}
      ${field("Produto", inp("r-product", "", "text", "ex.: Poção de Cura"))}
    </div>
    ${field("Materiais (formato: Nome x2; Outro x1)", inp("r-mats", "", "text", "ex.: Erva x2; Frasco x1"))}
    ${field("Descrição", ta("r-desc", ""))}
    ${btn("addRec", "Adicionar receita", {}, "primary")}
  </section>
  <section class="card"><h3>Receitas</h3>${lib}</section>`;
}

// ─── Pedidos ────────────────────────────────────────────────────────────────

function tabRequests(): string {
  if (!S.room.reqs.length) return `<div class="empty">Nenhum pedido pendente.</div>`;
  return S.room.reqs
    .map(
      (r) => `
      <div class="list-item">
        <div class="row between">
          <span class="li-title">${esc(r.playerName)}</span>
          <span class="row">
            ${btn("reqOk", "Aprovar", { id: r.id }, "sm primary")}
            ${btn("reqNo", "Negar", { id: r.id }, "sm danger")}
          </span>
        </div>
        <div class="li-meta">${fmtTime(r.ts)} · ${esc(r.text)}</div>
      </div>`
    )
    .join("");
}

// ─── Histórico ──────────────────────────────────────────────────────────────

function tabHistory(): string {
  const items = S.room.hist.length
    ? [...S.room.hist]
        .reverse()
        .map(
          (h) => `
          <div class="log-entry">
            <div class="lt">${fmtTime(h.ts)}</div>
            <div>${esc(h.text)}</div>
          </div>`
        )
        .join("")
    : `<div class="empty">Nenhum registro no histórico.</div>`;
  return `<section class="card"><h3>Histórico do Sistema</h3>${items}
    ${S.room.hist.length ? btn("clearHist", "Limpar histórico", {}, "danger") : ""}</section>`;
}

// ─── Configurações ──────────────────────────────────────────────────────────

function tabConfig(): string {
  const cfg = S.room.cfg;
  return `
  <section class="card">
    <h3>Identidade do Sistema</h3>
    <div class="grid cols-2">
      ${field("Nome do Sistema", inp("cfg-name", cfg.name))}
      ${field("Cor de destaque", inp("cfg-color", cfg.color, "text", "ex.: #00e5ff"))}
    </div>
    <label class="check"><input type="checkbox" data-fid="cfg-spend" ${cfg.permSpend ? "checked" : ""}> Jogadores podem gastar pontos de atributo</label>
    <label class="check" style="margin-top:6px"><input type="checkbox" data-fid="cfg-edit" ${cfg.permEdit ? "checked" : ""}> Jogadores podem editar a própria ficha</label>
    <div style="margin-top:10px">${btn("saveCfg", "Salvar configurações", {}, "primary")}</div>
  </section>
  <section class="card">
    <h3>Curva de XP — nível máximo ${MAX_LEVEL}</h3>
    <p class="small muted">Cada linha N define o XP total acumulado para subir do nível N ao próximo. A fórmula padrão da tabela enviada é 100 × N²; a linha 100 é informativa, pois o nível máximo é 100. Personalize os valores mantendo-os positivos e crescentes (2 a ${MAX_LEVEL} linhas).</p>
    ${field("XP total por nível atual (uma linha por nível)", ta("cfg-xp", cfg.xp.join("\n")))}
    ${btn("saveXp", "Salvar curva de XP", {}, "primary")}
  </section>
  <section class="card">
    <h3>Zona de perigo</h3>
    <p class="small muted">Apaga toda a biblioteca, janelas ativas, histórico e pedidos da sala. As fichas dos jogadores não são alteradas.</p>
    ${btn("resetRoom", "Resetar dados da sala", {}, "danger")}
  </section>`;
}

// ─── Ações ──────────────────────────────────────────────────────────────────

async function handleAct(act: string, el: HTMLElement): Promise<void> {
  const app = el.closest("#app") as HTMLElement;
  const room = S.room;

  switch (act) {
    case "tab":
      S.gmTab = el.dataset.tab!;
      emit();
      break;

    case "select":
      S.selPlayer = el.dataset.id!;
      S.gmTab = "character";
      emit();
      break;

    // ── Ficha do jogador ──
    case "saveSheet": {
      const p = selPlayer();
      if (!p) break;
      const sh = sheetOf(p);
      sh.name = val(app, "c-name") || sh.name;
      sh.cls = val(app, "c-cls");
      sh.lvl = Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(val(app, "c-lvl")) || 1)));
      sh.xp = Math.max(0, Number(val(app, "c-xp")) || 0);
      sh.pts = Math.max(0, Number(val(app, "c-pts")) || 0);
      sh.occ = [val(app, "c-occ0"), val(app, "c-occ1"), val(app, "c-occ2")];
      for (const a of ATTRS) sh.attr[a] = Number(val(app, `attr-${a}`)) || 10;
      sh.res.pv = Number(val(app, "res-pv")) || 0;
      sh.res.pvMax = Number(val(app, "res-pvMax")) || 0;
      sh.res.pe = Number(val(app, "res-pe")) || 0;
      sh.res.peMax = Number(val(app, "res-peMax")) || 0;
      sh.res.mana = Number(val(app, "res-mana")) || 0;
      sh.res.manaMax = Number(val(app, "res-manaMax")) || 0;
      sh.res.dodge = Number(val(app, "res-dodge")) || 0;
      sh.res.dr = Number(val(app, "res-dr")) || 0;
      for (const sk of SKILLS) sh.skills[sk.id] = Number(val(app, `sk-${sk.id}`)) || 0;
      for (const slot of EQUIP_SLOTS) {
        const v = val(app, `eq-${slot}`);
        if (v) sh.eq[slot] = v;
        else delete sh.eq[slot];
      }
      await gmCommand("setSheet", { sheet: sh }, [p.id], `Ficha de ${sh.name} atualizada`);
      emit();
      break;
    }
    case "resetSheet": {
      const p = selPlayer();
      if (!p) break;
      await gmCommand("setSheet", { sheet: defaultSheet(p.name) }, [p.id], `Ficha de ${p.name} recriada`);
      emit();
      break;
    }
    case "grantXp": {
      const p = selPlayer();
      const amt = Number(val(app, "g-xp")) || 0;
      if (!p || !amt) break;
      await gmCommand("grantXp", { amount: amt }, [p.id], `${sheetOf(p).name} recebeu ${amt} XP`);
      emit();
      break;
    }
    case "grantPts": {
      const p = selPlayer();
      const amt = Number(val(app, "g-pts")) || 0;
      if (!p || !amt) break;
      await gmCommand("grantPoints", { amount: amt }, [p.id], `${sheetOf(p).name} recebeu ${amt} pontos`);
      emit();
      break;
    }
    case "grantTitle": {
      const p = selPlayer();
      const t = val(app, "g-title").trim();
      if (!p || !t) break;
      await gmCommand("addTitle", { title: t }, [p.id], `Título "${t}" concedido a ${sheetOf(p).name}`);
      emit();
      break;
    }
    case "grantItem": {
      const p = selPlayer();
      const item = room.items.find((i) => i.id === val(app, "g-item"));
      if (!p || !item) break;
      await gmCommand(
        "addItem",
        { item: { name: item.name, qty: 1, rarity: item.rarity, desc: item.desc } },
        [p.id],
        `${sheetOf(p).name} recebeu o item ${item.name}`
      );
      emit();
      break;
    }
    case "grantAch": {
      const p = selPlayer();
      const ach = room.ach.find((a) => a.id === val(app, "g-ach"));
      if (!p || !ach) break;
      await gmCommand("addAchievement", { id: ach.id }, [p.id], `Conquista "${ach.name}" concedida a ${sheetOf(p).name}`);
      emit();
      break;
    }
    case "assignMis": {
      const p = selPlayer();
      const mis = room.mis.find((m) => m.id === val(app, "g-mis"));
      if (!p || !mis) break;
      await gmCommand("missionAssign", { missionId: mis.id }, [p.id], `Missão "${mis.title}" atribuída a ${sheetOf(p).name}`);
      emit();
      break;
    }
    case "setCls": {
      const p = selPlayer();
      const cls = val(app, "g-cls");
      if (!p || !cls) break;
      await gmCommand("setClass", { value: cls }, [p.id], `Classe de ${sheetOf(p).name} definida como ${cls}`);
      emit();
      break;
    }
    case "grantAbility": {
      const p = selPlayer();
      const name = val(app, "ab-name").trim();
      if (!p || !name) break;
      await gmCommand(
        "addAbility",
        {
          ability: {
            name,
            cat: val(app, "ab-cat") || "Geral",
            lvl: Number(val(app, "ab-lvl")) || 1,
            cost: val(app, "ab-cost"),
            cd: val(app, "ab-cd"),
            req: val(app, "ab-req"),
            desc: val(app, "ab-desc"),
            fx: "",
          },
        },
        [p.id],
        `Habilidade "${name}" concedida a ${sheetOf(p).name}`
      );
      emit();
      break;
    }
    case "grantCond": {
      const p = selPlayer();
      const name = val(app, "cd-name").trim();
      if (!p || !name) break;
      await gmCommand(
        "addCondition",
        { name, dur: val(app, "cd-dur"), desc: val(app, "cd-desc") },
        [p.id],
        `Condição "${name}" aplicada a ${sheetOf(p).name}`
      );
      emit();
      break;
    }
    case "setProg": {
      const p = selPlayer();
      const mis = room.mis.find((m) => m.id === val(app, "mp-mis"));
      const prog = Number(val(app, "mp-prog")) || 0;
      if (!p || !mis) break;
      await gmCommand("missionProgress", { missionId: mis.id, prog }, [p.id], `Progresso de "${mis.title}" (${sheetOf(p).name}): ${prog}%`);
      emit();
      break;
    }
    case "misDone": {
      const p = selPlayer();
      const mis = room.mis.find((m) => m.id === val(app, "mp-mis"));
      if (!p || !mis) break;
      await gmCommand("missionState", { missionId: mis.id, st: "done" }, [p.id], `Missão "${mis.title}" concluída por ${sheetOf(p).name}`);
      emit();
      break;
    }
    case "misFail": {
      const p = selPlayer();
      const mis = room.mis.find((m) => m.id === val(app, "mp-mis"));
      if (!p || !mis) break;
      await gmCommand("missionState", { missionId: mis.id, st: "failed" }, [p.id], `Missão "${mis.title}" fracassada por ${sheetOf(p).name}`);
      emit();
      break;
    }

    // ── Janelas ──
    case "addWin": {
      const title = val(app, "w-title").trim();
      const body = val(app, "w-body").trim();
      if (!title || !body) break;
      room.win.push({ id: uid(), title, body, color: val(app, "w-color").trim() || S.room.cfg.color });
      await saveRoom();
      emit();
      break;
    }
    case "editWin": {
      const w = room.win.find((x) => x.id === el.dataset.id);
      if (!w) break;
      w.title = val(app, "w-title") || w.title;
      w.body = val(app, "w-body") || w.body;
      w.color = val(app, "w-color") || w.color;
      await saveRoom();
      emit();
      break;
    }
    case "delWin":
      room.win = room.win.filter((x) => x.id !== el.dataset.id);
      await saveRoom();
      emit();
      break;
    case "sendWin": {
      const w = room.win.find((x) => x.id === el.dataset.id);
      if (!w) break;
      const aw = { id: uid(), title: w.title, body: w.body, color: w.color, ts: Date.now(), ttl: 0 };
      room.activeWin.push(aw);
      await saveRoom();
      await sendWindow(aw.id, "all", `Janela "${w.title}" enviada para todos`);
      emit();
      break;
    }
    case "sendWinSel": {
      const w = room.win.find((x) => x.id === val(app, "sw-id"));
      if (!w) break;
      const ttl = Number(val(app, "sw-ttl")) || 0;
      const aw = { id: uid(), title: w.title, body: w.body, color: w.color, ts: Date.now(), ttl };
      room.activeWin.push(aw);
      await saveRoom();
      await sendWindow(aw.id, getTargets(app), `Janela "${w.title}" enviada`);
      emit();
      break;
    }
    case "reopenWin": {
      const aw = room.activeWin.find((x) => x.id === el.dataset.id);
      if (aw) await sendWindow(aw.id, "all");
      break;
    }
    case "closeWin": {
      const id = el.dataset.id!;
      room.activeWin = room.activeWin.filter((x) => x.id !== id);
      await saveRoom();
      await closeWindowCmd(id);
      emit();
      break;
    }

    // ── Notificações / avaliação ──
    case "sendNotify": {
      const title = val(app, "n-title") || S.room.cfg.name;
      const body = val(app, "n-body");
      const variant = val(app, "n-variant") as "INFO" | "SUCCESS" | "WARNING" | "ERROR" | "DEFAULT";
      await gmNotify(title, body, variant, getTargets(app));
      emit();
      break;
    }
    case "sendEval": {
      const pid = val(app, "ev-player");
      const title = val(app, "ev-title") || "AVALIAÇÃO CONCLUÍDA";
      const body = val(app, "ev-body");
      if (!pid || !body) break;
      const aw = { id: uid(), title, body, color: "#ffd54a", ts: Date.now(), ttl: 0 };
      room.activeWin.push(aw);
      await saveRoom();
      await sendWindow(aw.id, [pid], `Avaliação enviada para ${sheetOf(S.party.find((p) => p.id === pid)!)?.name ?? "jogador"}`);
      await gmNotify(title, body, "INFO", [pid]);
      emit();
      break;
    }

    // ── Missões ──
    case "addMis": {
      const title = val(app, "m-title").trim();
      if (!title) break;
      room.mis.push({
        id: uid(),
        title,
        cat: val(app, "m-cat"),
        diff: val(app, "m-diff"),
        deadline: val(app, "m-deadline"),
        desc: val(app, "m-desc"),
        objectives: val(app, "m-obj"),
        reward: val(app, "m-reward"),
        penalty: val(app, "m-penalty"),
      });
      await saveRoom();
      emit();
      break;
    }
    case "editMis": {
      const m = room.mis.find((x) => x.id === el.dataset.id);
      if (!m) break;
      m.title = val(app, "m-title") || m.title;
      m.cat = val(app, "m-cat");
      m.diff = val(app, "m-diff");
      m.deadline = val(app, "m-deadline");
      m.desc = val(app, "m-desc");
      m.objectives = val(app, "m-obj");
      m.reward = val(app, "m-reward");
      m.penalty = val(app, "m-penalty");
      await saveRoom();
      emit();
      break;
    }
    case "delMis":
      room.mis = room.mis.filter((x) => x.id !== el.dataset.id);
      await saveRoom();
      emit();
      break;
    case "assignMisSel": {
      const mis = room.mis.find((m) => m.id === val(app, "am-id"));
      if (!mis) break;
      await gmCommand("missionAssign", { missionId: mis.id }, getTargets(app), `Missão "${mis.title}" atribuída`);
      emit();
      break;
    }

    // ── Itens ──
    case "addItem": {
      const name = val(app, "i-name").trim();
      if (!name) break;
      room.items.push({
        id: uid(),
        name,
        cat: val(app, "i-cat"),
        rarity: val(app, "i-rarity"),
        weight: val(app, "i-weight"),
        attrs: val(app, "i-attrs"),
        bonus: val(app, "i-bonus"),
        req: val(app, "i-req"),
        desc: val(app, "i-desc"),
        fx: val(app, "i-fx"),
      });
      await saveRoom();
      emit();
      break;
    }
    case "editItem": {
      const i = room.items.find((x) => x.id === el.dataset.id);
      if (!i) break;
      i.name = val(app, "i-name") || i.name;
      i.cat = val(app, "i-cat");
      i.rarity = val(app, "i-rarity");
      i.weight = val(app, "i-weight");
      i.attrs = val(app, "i-attrs");
      i.bonus = val(app, "i-bonus");
      i.req = val(app, "i-req");
      i.desc = val(app, "i-desc");
      i.fx = val(app, "i-fx");
      await saveRoom();
      emit();
      break;
    }
    case "delItem":
      room.items = room.items.filter((x) => x.id !== el.dataset.id);
      await saveRoom();
      emit();
      break;

    // ── Classes ──
    case "addCls": {
      const name = val(app, "c-name").trim();
      if (!name) break;
      room.classes.push({ id: uid(), name, req: val(app, "c-req"), desc: val(app, "c-desc") });
      await saveRoom();
      emit();
      break;
    }
    case "editCls": {
      const c = room.classes.find((x) => x.id === el.dataset.id);
      if (!c) break;
      c.name = val(app, "c-name") || c.name;
      c.req = val(app, "c-req");
      c.desc = val(app, "c-desc");
      await saveRoom();
      emit();
      break;
    }
    case "delCls":
      room.classes = room.classes.filter((x) => x.id !== el.dataset.id);
      await saveRoom();
      emit();
      break;

    // ── Conquistas ──
    case "addAch": {
      const name = val(app, "a-name").trim();
      if (!name) break;
      room.ach.push({ id: uid(), name, desc: val(app, "a-desc") });
      await saveRoom();
      emit();
      break;
    }
    case "editAch": {
      const a = room.ach.find((x) => x.id === el.dataset.id);
      if (!a) break;
      a.name = val(app, "a-name") || a.name;
      a.desc = val(app, "a-desc");
      await saveRoom();
      emit();
      break;
    }
    case "delAch":
      room.ach = room.ach.filter((x) => x.id !== el.dataset.id);
      await saveRoom();
      emit();
      break;

    // ── Crafting ──
    case "addRec": {
      const name = val(app, "r-name").trim();
      if (!name) break;
      room.rec.push({ id: uid(), name, product: val(app, "r-product") || name, mats: val(app, "r-mats"), desc: val(app, "r-desc") });
      await saveRoom();
      emit();
      break;
    }
    case "editRec": {
      const r = room.rec.find((x) => x.id === el.dataset.id);
      if (!r) break;
      r.name = val(app, "r-name") || r.name;
      r.product = val(app, "r-product") || r.product;
      r.mats = val(app, "r-mats");
      r.desc = val(app, "r-desc");
      await saveRoom();
      emit();
      break;
    }
    case "delRec":
      room.rec = room.rec.filter((x) => x.id !== el.dataset.id);
      await saveRoom();
      emit();
      break;

    // ── Pedidos ──
    case "reqOk": {
      const r = room.reqs.find((x) => x.id === el.dataset.id);
      if (!r) break;
      if (r.kind === "spend") {
        const m = r.text.match(/\b(FOR|DES|CON|INT|SAB|CAR)\b/);
        if (m) {
          await gmCommand("setAttr", { key: m[1], value: (sheetOf(S.party.find((p) => p.id === r.playerId)!)?.attr[m[1]] ?? 10) + 1 }, [r.playerId]);
          await gmCommand("grantPoints", { amount: -1 }, [r.playerId]);
        }
      }
      await gmNotify("SISTEMA", "Seu pedido foi aprovado pelo Mestre.", "SUCCESS", [r.playerId]);
      room.reqs = room.reqs.filter((x) => x.id !== r.id);
      await saveRoom();
      emit();
      break;
    }
    case "reqNo": {
      const r = room.reqs.find((x) => x.id === el.dataset.id);
      if (!r) break;
      await gmNotify("SISTEMA", "Seu pedido foi negado pelo Mestre.", "WARNING", [r.playerId]);
      room.reqs = room.reqs.filter((x) => x.id !== r.id);
      await saveRoom();
      emit();
      break;
    }

    // ── Histórico / config ──
    case "clearHist":
      room.hist = [];
      await saveRoom();
      emit();
      break;
    case "saveCfg": {
      room.cfg.name = val(app, "cfg-name") || "SISTEMA";
      room.cfg.color = val(app, "cfg-color") || "#00e5ff";
      room.cfg.permSpend = val(app, "cfg-spend") === "on";
      room.cfg.permEdit = val(app, "cfg-edit") === "on";
      await saveRoom();
      emit();
      break;
    }
    case "saveXp": {
      const raw = val(app, "cfg-xp").split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
      const nums = raw.map(Number);
      const valid = nums.length >= 2 && nums.length <= MAX_LEVEL &&
        nums.every((n, i) => Number.isFinite(n) && n > 0 && (i === 0 || n > nums[i - 1]));
      if (!valid) {
        await notify(`[SISTEMA] Curva inválida. Informe de 2 a ${MAX_LEVEL} valores positivos, finitos e estritamente crescentes.`, "ERROR");
        break;
      }
      room.cfg.xp = nums;
      await saveRoom();
      emit();
      break;
    }
    case "resetRoom": {
      const fresh = defaultRoom();
      fresh.cfg = room.cfg;
      S.room = fresh;
      await saveRoom();
      emit();
      break;
    }
  }
}

// Reexporta helpers usados internamente
export { levelForXp };
