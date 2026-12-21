// ─── HUD do jogador: ficha, missões, habilidades, inventário, conquistas ───
import { notify } from "./obr";
import {
  ATTRS,
  ATTR_NAMES,
  EQUIP_SLOTS,
  MAX_LEVEL,
  SKILLS,
  attrMod,
  fmtMod,
  levelForXp,
  profForLevel,
  xpForLevel,
} from "./config";
import {
  S,
  applyToSheet,
  emit,
  hasItem,
  openWindow,
  parseMats,
  saveSheet,
  sendRequest,
} from "./store";
import { esc, fmtBody, fmtNum, fmtTime, preserveInputs } from "./util";

const TABS: [string, string][] = [
  ["status", "Status"],
  ["missions", "Missões"],
  ["abilities", "Habilidades"],
  ["inventory", "Inventário"],
  ["achievements", "Conquistas"],
  ["windows", "Janelas"],
  ["log", "Registro"],
];

export function renderHUD(app: HTMLElement): void {
  const sheet = S.sheet;
  if (!sheet) return;
  const cfg = S.room.cfg;

  app.innerHTML = `
    <div class="scanlines">
      <header class="sys-header">
        <div>
          <div class="sys-logo">${esc(cfg.name)}</div>
          <div class="sys-sub">${esc(sheet.name)} · Nível ${sheet.lvl}</div>
        </div>
        <div class="spacer"></div>
        ${sheet.pts > 0 ? `<span class="chip gold">+${sheet.pts} pontos</span>` : ""}
        <span class="chip">EXP ${fmtNum(sheet.xp)}</span>
      </header>
      <nav class="sys-tabs">
        ${TABS.map(
          ([id, label]) =>
            `<button class="tab-btn ${S.hudTab === id ? "active" : ""}" data-act="tab" data-tab="${id}">${label}</button>`
        ).join("")}
      </nav>
      <main id="hud-content"></main>
    </div>`;

  const content = app.querySelector<HTMLElement>("#hud-content")!;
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
  switch (S.hudTab) {
    case "missions":
      return tabMissions();
    case "abilities":
      return tabAbilities();
    case "inventory":
      return tabInventory();
    case "achievements":
      return tabAchievements();
    case "windows":
      return tabWindows();
    case "log":
      return tabLog();
    default:
      return tabStatus();
  }
}

// ─── Status ─────────────────────────────────────────────────────────────────

function bar(label: string, cur: number, max: number, cls: string): string {
  const pct = max > 0 ? Math.min(100, Math.max(0, (cur / max) * 100)) : 0;
  return `
    <div class="bar-label"><span>${label}</span><span>${fmtNum(cur)} / ${fmtNum(max)}</span></div>
    <div class="bar ${cls}"><i style="width:${pct}%"></i></div>`;
}

function tabStatus(): string {
  const sheet = S.sheet!;
  const cfg = S.room.cfg;
  const edit = cfg.permEdit;
  const atMaxLevel = sheet.lvl >= MAX_LEVEL;
  const next = atMaxLevel ? 0 : xpForLevel(sheet.lvl + 1, cfg.xp);
  const cur = xpForLevel(sheet.lvl, cfg.xp);
  const xpPct = atMaxLevel ? 100 : next > cur ? Math.min(100, Math.max(0, ((sheet.xp - cur) / (next - cur)) * 100)) : 0;
  const prof = profForLevel(sheet.lvl);

  const occInputs = sheet.occ
    .map(
      (o, i) => `
      <div class="field">
        <label>Ocupação ${i + 1}</label>
        <input class="input" data-fid="occ${i}" value="${esc(o)}" ${edit ? "" : "disabled"} placeholder="—">
      </div>`
    )
    .join("");

  const classField = edit
    ? `<div class="field"><label>Classe</label>
         <select class="select" data-fid="cls">
           <option value="">—</option>
           ${S.room.classes
             .map((c) => `<option value="${esc(c.name)}" ${c.name === sheet.cls ? "selected" : ""}>${esc(c.name)}</option>`)
             .join("")}
           ${sheet.cls && !S.room.classes.some((c) => c.name === sheet.cls) ? `<option selected>${esc(sheet.cls)}</option>` : ""}
         </select></div>`
    : `<div class="kv"><span class="k">Classe</span><span class="v">${esc(sheet.cls || "—")}</span></div>`;

  const nameField = edit
    ? `<div class="field"><label>Nome do personagem</label><input class="input" data-fid="pname" value="${esc(sheet.name)}"></div>`
    : `<div class="kv"><span class="k">Personagem</span><span class="v">${esc(sheet.name)}</span></div>`;

  const resRow = (
    key: "pv" | "pe" | "mana",
    label: string,
    cls: string,
    maxKey: "pvMax" | "peMax" | "manaMax"
  ) => `
    <div>
      ${bar(label, sheet.res[key], sheet.res[maxKey], cls)}
      <div class="row" style="margin-top:6px">
        <button class="btn sm" data-act="res" data-k="${key}" data-d="-1">−</button>
        <button class="btn sm" data-act="res" data-k="${key}" data-d="1">+</button>
        ${edit ? `<input class="input" style="width:84px" type="number" data-fid="max-${key}" value="${sheet.res[maxKey]}" title="Máximo">` : ""}
      </div>
    </div>`;

  const attrs = ATTRS.map((a) => {
    const v = sheet.attr[a] ?? 10;
    return `
      <div class="attr-card">
        <div class="a-name">${a}</div>
        <div class="a-val">${v}</div>
        <div class="a-mod">${fmtMod(attrMod(v))}</div>
        <div class="small muted">${ATTR_NAMES[a]}</div>
        <button class="btn sm" data-act="attr" data-k="${a}" ${sheet.pts > 0 ? "" : "disabled"}>+</button>
      </div>`;
  }).join("");

  const skills = SKILLS.map((sk) => {
    const bonus = sheet.skills[sk.id] ?? 0;
    const total = attrMod(sheet.attr[sk.attr] ?? 10) + bonus;
    return `
      <tr>
        <td>${sk.name}</td>
        <td class="muted">${sk.attr}</td>
        <td class="num">${fmtMod(total)}</td>
        <td>${edit ? `<input class="input" style="width:64px" type="number" data-fid="sk-${sk.id}" value="${bonus}">` : `<span class="num muted">${fmtMod(bonus)}</span>`}</td>
      </tr>`;
  }).join("");

  return `
    <div class="grid cols-2">
      <section class="card">
        <h3>Identidade</h3>
        ${nameField}
        ${classField}
        ${occInputs}
        ${sheet.titles.length ? `<div class="row">${sheet.titles.map((t) => `<span class="tag cat">${esc(t)}</span>`).join("")}</div>` : ""}
        ${edit ? `<button class="btn primary" data-act="saveIdentity">Salvar identidade</button>` : ""}
      </section>
      <section class="card">
        <h3>Progressão</h3>
        <div class="kv"><span class="k">Nível</span><span class="v">${sheet.lvl}</span></div>
        <div class="kv"><span class="k">Proficiência</span><span class="v">+${prof}</span></div>
        <div class="kv"><span class="k">Pontos de atributo</span><span class="v">${sheet.pts}</span></div>
        <div style="margin-top:10px">
          <div class="bar-label"><span>EXPERIÊNCIA</span><span>${atMaxLevel ? `NÍVEL MÁXIMO · ${fmtNum(sheet.xp)} XP` : `${fmtNum(sheet.xp)} / ${fmtNum(next)} XP`}</span></div>
          <div class="bar"><i style="width:${xpPct}%"></i></div>
        </div>
      </section>
    </div>
    <section class="card">
      <h3>Recursos</h3>
      <div class="grid cols-3">
        ${resRow("pv", "PV — Pontos de Vida", "hp", "pvMax")}
        ${resRow("pe", "PE — Pontos de Energia", "pe", "peMax")}
        ${resRow("mana", "Mana", "mana", "manaMax")}
      </div>
      <div class="grid cols-2" style="margin-top:12px">
        <div class="field"><label>Esquiva Passiva</label>
          <input class="input" type="number" data-fid="dodge" value="${sheet.res.dodge}" ${edit ? "" : "disabled"}></div>
        <div class="field"><label>Redução de Dano</label>
          <input class="input" type="number" data-fid="dr" value="${sheet.res.dr}" ${edit ? "" : "disabled"}></div>
      </div>
      ${edit ? `<button class="btn primary" data-act="saveRes">Salvar recursos</button>` : ""}
    </section>
    <section class="card">
      <h3>Atributos ${sheet.pts > 0 ? `· <span class="gold" style="color:var(--gold)">${sheet.pts} pontos disponíveis</span>` : ""}</h3>
      <div class="grid cols-6">${attrs}</div>
      <p class="small muted">O botão + gasta 1 ponto de atributo. ${cfg.permSpend ? "Você tem permissão para gastar pontos." : "Sem permissão, o gasto é enviado como pedido ao Mestre."}</p>
    </section>
    <section class="card">
      <h3>Perícias</h3>
      <table class="skills">
        <thead><tr><th>Perícia</th><th>Atributo</th><th>Total</th><th>Bônus</th></tr></thead>
        <tbody>${skills}</tbody>
      </table>
      ${edit ? `<button class="btn primary" data-act="saveSkills" style="margin-top:10px">Salvar bônus de perícias</button>` : ""}
    </section>`;
}

// ─── Missões ────────────────────────────────────────────────────────────────

function tabMissions(): string {
  const sheet = S.sheet!;
  const ids = Object.keys(sheet.mis);
  if (!ids.length) return `<div class="empty">Nenhuma missão ativa. O Mestre pode atribuir missões pela Central.</div>`;
  return ids
    .map((mid) => {
      const def = S.room.mis.find((m) => m.id === mid);
      const st = sheet.mis[mid];
      if (!def) return "";
      const tag =
        st.st === "done" ? `<span class="tag done">Concluída</span>` : st.st === "failed" ? `<span class="tag failed">Fracassada</span>` : `<span class="tag cat">Ativa</span>`;
      return `
      <div class="list-item">
        <div class="row between">
          <span class="li-title">${esc(def.title)}</span>
          <span class="row">${tag}<span class="tag">${esc(def.cat)}</span><span class="tag">${esc(def.diff)}</span></span>
        </div>
        <div class="li-meta">${fmtBody(def.desc)}</div>
        <div class="li-meta"><strong>Objetivos:</strong> ${fmtBody(def.objectives)}</div>
        <div class="li-meta"><strong>Recompensa:</strong> ${fmtBody(def.reward)}</div>
        ${def.penalty ? `<div class="li-meta"><strong>Penalidade:</strong> ${fmtBody(def.penalty)}</div>` : ""}
        ${def.deadline ? `<div class="li-meta"><strong>Prazo:</strong> ${esc(def.deadline)}</div>` : ""}
        <div style="margin-top:8px">
          <div class="bar-label"><span>PROGRESSO</span><span>${st.prog}%</span></div>
          <div class="bar"><i style="width:${st.prog}%"></i></div>
        </div>
        ${st.st === "active" ? `<button class="btn sm" data-act="claim" data-id="${mid}" style="margin-top:8px">Declarar progresso ao Mestre</button>` : ""}
      </div>`;
    })
    .join("");
}

// ─── Habilidades ────────────────────────────────────────────────────────────

function tabAbilities(): string {
  const sheet = S.sheet!;
  if (!sheet.abl.length) return `<div class="empty">Nenhuma habilidade adquirida.</div>`;
  return sheet.abl
    .map(
      (a) => `
      <div class="list-item">
        <div class="row between">
          <span class="li-title">${esc(a.name)}</span>
          <span class="row"><span class="tag cat">${esc(a.cat)}</span><span class="tag">Nv. ${a.lvl}</span></span>
        </div>
        <div class="li-meta">${fmtBody(a.desc)}</div>
        <div class="li-meta">
          ${a.cost ? `<strong>Custo:</strong> ${esc(a.cost)} · ` : ""}
          ${a.cd ? `<strong>Recarga:</strong> ${esc(a.cd)} · ` : ""}
          ${a.req ? `<strong>Requisitos:</strong> ${esc(a.req)} · ` : ""}
          ${a.fx ? `<strong>Efeitos:</strong> ${fmtBody(a.fx)}` : ""}
        </div>
      </div>`
    )
    .join("");
}

// ─── Inventário / equipamentos / crafting ───────────────────────────────────

function tabInventory(): string {
  const sheet = S.sheet!;
  const eq = EQUIP_SLOTS.map((slot) => {
    const itemId = sheet.eq[slot];
    const item = sheet.inv.find((i) => i.id === itemId);
    return `
      <div class="list-item">
        <div class="row between">
          <span class="li-title">${slot}</span>
          ${item ? `<button class="btn sm" data-act="unequip" data-slot="${slot}">Remover</button>` : ""}
        </div>
        <div class="li-meta">${item ? `<span class="rarity-${esc(item.rarity)}">${esc(item.name)}</span>` : "— vazio —"}</div>
      </div>`;
  }).join("");

  const inv = sheet.inv.length
    ? sheet.inv
        .map(
          (i) => `
        <div class="list-item">
          <div class="row between">
            <span class="li-title rarity-${esc(i.rarity)}">${esc(i.name)}</span>
            <span class="row">
              <span class="tag">x${i.qty}</span>
              <button class="btn sm" data-act="equip" data-id="${i.id}">Equipar</button>
              <button class="btn sm danger" data-act="drop" data-id="${i.id}">Descartar</button>
            </span>
          </div>
          ${i.desc ? `<div class="li-meta">${fmtBody(i.desc)}</div>` : ""}
        </div>`
        )
        .join("")
    : `<div class="empty">Inventário vazio.</div>`;

  const recipes = S.room.rec.length
    ? S.room.rec
        .map((r) => {
          const mats = parseMats(r.mats);
          const can = mats.every((m) => hasItem(sheet, m.name, m.qty));
          return `
        <div class="list-item">
          <div class="row between">
            <span class="li-title">${esc(r.name)}</span>
            <button class="btn sm gold" data-act="craft" data-id="${r.id}" ${can ? "" : "disabled"}>Criar</button>
          </div>
          <div class="li-meta"><strong>Materiais:</strong> ${esc(r.mats)}</div>
          <div class="li-meta"><strong>Produto:</strong> ${esc(r.product)}</div>
          ${r.desc ? `<div class="li-meta">${fmtBody(r.desc)}</div>` : ""}
        </div>`;
        })
        .join("")
    : `<div class="empty">Nenhuma receita disponível.</div>`;

  return `
    <section class="card"><h3>Equipamentos</h3><div class="grid cols-3">${eq}</div></section>
    <section class="card"><h3>Inventário</h3>${inv}</section>
    <section class="card"><h3>Crafting / Profissões</h3>${recipes}</section>`;
}

// ─── Conquistas / títulos / condições ───────────────────────────────────────

function tabAchievements(): string {
  const sheet = S.sheet!;
  const unlocked = S.room.ach.filter((a) => sheet.ach.includes(a.id));
  const achHtml = unlocked.length
    ? unlocked
        .map(
          (a) => `
        <div class="list-item">
          <div class="li-title" style="color:var(--gold)">${esc(a.name)}</div>
          <div class="li-meta">${fmtBody(a.desc)}</div>
        </div>`
        )
        .join("")
    : `<div class="empty">Nenhuma conquista desbloqueada.</div>`;

  const condHtml = sheet.cond.length
    ? sheet.cond
        .map(
          (c) => `
        <div class="list-item">
          <div class="row between">
            <span class="li-title" style="color:var(--danger)">${esc(c.name)}</span>
            ${S.room.cfg.permEdit ? `<button class="btn sm danger" data-act="rmcond" data-id="${c.id}">Remover</button>` : ""}
          </div>
          <div class="li-meta">${fmtBody(c.desc)} ${c.dur ? `· <strong>Duração:</strong> ${esc(c.dur)}` : ""}</div>
        </div>`
        )
        .join("")
    : `<div class="empty">Nenhuma condição ativa.</div>`;

  return `
    <section class="card">
      <h3>Conquistas</h3>${achHtml}
      ${sheet.titles.length ? `<h4 style="margin-top:14px">Títulos</h4><div class="row">${sheet.titles.map((t) => `<span class="tag cat">${esc(t)}</span>`).join("")}</div>` : ""}
    </section>
    <section class="card"><h3>Condições ativas</h3>${condHtml}</section>`;
}

// ─── Janelas ativas ─────────────────────────────────────────────────────────

function tabWindows(): string {
  const wins = S.room.activeWin;
  if (!wins.length) return `<div class="empty">Nenhuma janela ativa no momento.</div>`;
  return wins
    .map(
      (w) => `
      <div class="list-item">
        <div class="row between">
          <span class="li-title">${esc(w.title)}</span>
          <button class="btn sm" data-act="openwin" data-id="${w.id}">Abrir</button>
        </div>
        <div class="li-meta">Recebida em ${fmtTime(w.ts)}${w.ttl ? ` · expira em ${w.ttl}s` : ""}</div>
      </div>`
    )
    .join("");
}

// ─── Registro local ─────────────────────────────────────────────────────────

function tabLog(): string {
  if (!S.log.length) return `<div class="empty">Nenhum registro ainda.</div>`;
  return [...S.log]
    .reverse()
    .map(
      (l) => `
      <div class="log-entry">
        <div class="lt">${fmtTime(l.ts)} · ${esc(l.title)}</div>
        <div>${fmtBody(l.body)}</div>
      </div>`
    )
    .join("");
}

// ─── Ações ──────────────────────────────────────────────────────────────────

function val(app: HTMLElement, fid: string): string {
  return app.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[data-fid="${fid}"]`)?.value ?? "";
}

async function handleAct(act: string, el: HTMLElement): Promise<void> {
  const app = el.closest("#app") as HTMLElement;
  const sheet = S.sheet;
  if (!sheet) return;

  switch (act) {
    case "tab":
      S.hudTab = el.dataset.tab!;
      emit();
      break;
    case "res": {
      const k = el.dataset.k as "pv" | "pe" | "mana";
      const d = Number(el.dataset.d);
      const maxKey = (k + "Max") as "pvMax" | "peMax" | "manaMax";
      sheet.res[k] = Math.max(0, Math.min(sheet.res[maxKey], sheet.res[k] + d));
      await saveSheet();
      emit();
      break;
    }
    case "attr": {
      const k = el.dataset.k!;
      if (sheet.pts <= 0) break;
      if (S.room.cfg.permSpend) {
        sheet.pts -= 1;
        sheet.attr[k] = (sheet.attr[k] ?? 10) + 1;
        await saveSheet();
        emit();
      } else {
        await sendRequest("spend", `Gastar 1 ponto em ${k} (${ATTR_NAMES[k]})`);
        await notify("[SISTEMA] Pedido enviado ao Mestre.", "INFO");
      }
      break;
    }
    case "saveIdentity": {
      sheet.name = val(app, "pname") || sheet.name;
      sheet.cls = val(app, "cls");
      sheet.occ = [val(app, "occ0"), val(app, "occ1"), val(app, "occ2")];
      await saveSheet();
      emit();
      break;
    }
    case "saveRes": {
      sheet.res.pvMax = Math.max(0, Number(val(app, "max-pv")) || 0);
      sheet.res.peMax = Math.max(0, Number(val(app, "max-pe")) || 0);
      sheet.res.manaMax = Math.max(0, Number(val(app, "max-mana")) || 0);
      sheet.res.dodge = Number(val(app, "dodge")) || 0;
      sheet.res.dr = Number(val(app, "dr")) || 0;
      await saveSheet();
      emit();
      break;
    }
    case "saveSkills": {
      for (const sk of SKILLS) {
        const v = val(app, `sk-${sk.id}`);
        if (v !== "") sheet.skills[sk.id] = Number(v) || 0;
      }
      await saveSheet();
      emit();
      break;
    }
    case "claim": {
      const mid = el.dataset.id!;
      const def = S.room.mis.find((m) => m.id === mid);
      await sendRequest("mission", `Declarar progresso na missão "${def?.title ?? mid}"`);
      await notify("[SISTEMA] Declaração enviada ao Mestre.", "INFO");
      break;
    }
    case "equip": {
      const id = el.dataset.id!;
      const item = sheet.inv.find((i) => i.id === id);
      if (!item) break;
      const slot = EQUIP_SLOTS.find((s) => !sheet.eq[s]) ?? "Arma";
      sheet.eq[slot] = id;
      await saveSheet();
      emit();
      break;
    }
    case "unequip": {
      const slot = el.dataset.slot!;
      delete sheet.eq[slot];
      await saveSheet();
      emit();
      break;
    }
    case "drop": {
      const id = el.dataset.id!;
      sheet.inv = sheet.inv.filter((i) => i.id !== id);
      for (const slot of Object.keys(sheet.eq)) {
        if (sheet.eq[slot] === id) delete sheet.eq[slot];
      }
      await saveSheet();
      emit();
      break;
    }
    case "craft": {
      const rid = el.dataset.id!;
      const recipe = S.room.rec.find((r) => r.id === rid);
      if (!recipe) break;
      const mats = parseMats(recipe.mats);
      if (!mats.every((m) => hasItem(sheet, m.name, m.qty))) break;
      applyToSheet(sheet, "craft", { recipeId: rid });
      await saveSheet();
      emit();
      break;
    }
    case "rmcond": {
      sheet.cond = sheet.cond.filter((c) => c.id !== el.dataset.id);
      await saveSheet();
      emit();
      break;
    }
    case "openwin": {
      const win = S.room.activeWin.find((w) => w.id === el.dataset.id);
      if (win) await openWindow(win);
      break;
    }
  }
}

// Reexporta para uso interno
export { levelForXp };
