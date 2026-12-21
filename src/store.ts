// ─── Estado global, sincronização e regras de aplicação de eventos ──────────
// Estratégia (padrão da comunidade OBR):
//  • Room metadata  = fonte da verdade persistente (escrita apenas pelo GM).
//  • Player metadata = ficha de cada jogador (escrita pelo próprio jogador).
//  • Broadcast      = caminho rápido em tempo real (efêmero).
//  • Fila pendente  = comandos com estado são persistidos na sala e aplicados
//                     por cada jogador ao conectar (entrega confiável).
//  • Deduplicação   = ids de eventos aplicados ficam na ficha (applied).
import {
  ATTRS,
  CH_ACK,
  CH_EVENT,
  CH_REQ,
  MAX_LEVEL,
  NS,
  PLAYER_KEY,
  POINTS_PER_LEVEL,
  ROOM_KEY,
  ROOM_META_SAFE,
  SKILLS,
  defaultRoom,
  defaultSheet,
  levelForXp,
  normalizeXpCurve,
} from "./config";
import {
  closePopover,
  connectionId,
  getParty,
  getPlayerMeta,
  getRoomMeta,
  notify,
  onMsg,
  onParty,
  onPlayerMeta,
  onRoomMeta,
  openPopover,
  playerId,
  playerName,
  ready,
  role,
  sendMsg,
  setBadge,
  setPlayerMeta,
  setRoomMeta,
} from "./obr";
import type { PartyPlayer } from "./obr";
import type { Role, RoomData, Sheet, SysEvent } from "./types";
import { clone, fmtBytes, jsonSize, num, str, uid } from "./util";

export const S = {
  ready: false,
  role: "PLAYER" as Role,
  myId: "",
  myConn: "",
  myName: "",
  room: defaultRoom(),
  sheet: null as Sheet | null,
  party: [] as PartyPlayer[],
  log: [] as { ts: number; title: string; body: string }[],
  openPops: new Map<string, string>(), // windowId -> popoverId
  hudTab: "status",
  gmTab: "players",
  selPlayer: "",
  listeners: new Set<() => void>(),
};

export function subscribe(fn: () => void): () => void {
  S.listeners.add(fn);
  return () => {
    S.listeners.delete(fn);
  };
}

export function emit(): void {
  S.listeners.forEach((fn) => fn());
}

// ─── Parsing defensivo ──────────────────────────────────────────────────────

function parseRoom(meta: Record<string, unknown>): RoomData {
  const base = defaultRoom();
  const raw = meta[ROOM_KEY] as Partial<RoomData> | undefined;
  if (!raw || typeof raw !== "object") return base;
  return {
    ...base,
    ...raw,
    cfg: {
      ...base.cfg,
      ...(raw.cfg ?? {}),
      xp: normalizeXpCurve(raw.cfg?.xp, base.cfg.xp),
    },
    win: Array.isArray(raw.win) ? raw.win : [],
    activeWin: Array.isArray(raw.activeWin) ? raw.activeWin : [],
    mis: Array.isArray(raw.mis) ? raw.mis : [],
    items: Array.isArray(raw.items) ? raw.items : [],
    classes: Array.isArray(raw.classes) ? raw.classes : [],
    ach: Array.isArray(raw.ach) ? raw.ach : [],
    rec: Array.isArray(raw.rec) ? raw.rec : [],
    hist: Array.isArray(raw.hist) ? raw.hist : [],
    reqs: Array.isArray(raw.reqs) ? raw.reqs : [],
    pending: raw.pending && typeof raw.pending === "object" ? raw.pending : {},
  };
}

function parseSheet(raw: unknown): Sheet | null {
  if (!raw || typeof raw !== "object") return null;
  const base = defaultSheet("");
  const r = raw as Partial<Sheet>;
  const sheet: Sheet = {
    ...base,
    ...r,
    lvl: Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(r.lvl) || 1))),
    occ: Array.isArray(r.occ) ? r.occ : ["", "", ""],
    attr: { ...base.attr, ...(r.attr ?? {}) },
    res: { ...base.res, ...(r.res ?? {}) },
    skills: { ...base.skills, ...(r.skills ?? {}) },
    inv: Array.isArray(r.inv) ? r.inv : [],
    eq: r.eq && typeof r.eq === "object" ? r.eq : {},
    abl: Array.isArray(r.abl) ? r.abl : [],
    ach: Array.isArray(r.ach) ? r.ach : [],
    cond: Array.isArray(r.cond) ? r.cond : [],
    mis: r.mis && typeof r.mis === "object" ? r.mis : {},
    titles: Array.isArray(r.titles) ? r.titles : [],
    applied: Array.isArray(r.applied) ? r.applied : [],
  };
  return sheet;
}

// ─── Persistência ───────────────────────────────────────────────────────────

export async function saveRoom(): Promise<boolean> {
  if (S.role !== "GM") return false;
  pruneRoom();
  const size = jsonSize(S.room);
  if (size > ROOM_META_SAFE) {
    await notify(
      `[SISTEMA] Metadata da sala muito grande (${fmtBytes(size)}). Remova itens da biblioteca antes de salvar.`,
      "ERROR"
    );
    return false;
  }
  await setRoomMeta({ [ROOM_KEY]: S.room });
  return true;
}

export async function saveSheet(): Promise<void> {
  if (!S.sheet) return;
  await setPlayerMeta({ [PLAYER_KEY]: S.sheet });
}

function pruneRoom(): void {
  const r = S.room;
  if (r.hist.length > 60) r.hist = r.hist.slice(-60);
  if (r.reqs.length > 20) r.reqs = r.reqs.slice(-20);
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  for (const pid of Object.keys(r.pending)) {
    const q = r.pending[pid].filter((e) => e.ts > cutoff);
    if (q.length) r.pending[pid] = q;
    else delete r.pending[pid];
  }
}

export function roomMetaSize(): number {
  return jsonSize(S.room);
}

// ─── Inicialização ──────────────────────────────────────────────────────────

export async function init(): Promise<void> {
  await ready();
  S.myId = playerId();
  S.myConn = await connectionId();
  S.myName = await playerName();
  S.role = await role();

  S.room = parseRoom(await getRoomMeta());
  S.sheet = parseSheet((await getPlayerMeta())[PLAYER_KEY]);
  if (!S.sheet) {
    S.sheet = defaultSheet(S.myName);
    await saveSheet();
  }
  S.party = await getParty();
  if (S.role === "GM") {
    const first = S.party.find((p) => p.role === "PLAYER");
    if (first) S.selPlayer = first.id;
  }

  onRoomMeta((meta) => {
    S.room = parseRoom(meta);
    void processPending();
    emit();
  });
  onPlayerMeta((meta) => {
    const s = parseSheet(meta[PLAYER_KEY]);
    if (s) {
      S.sheet = s;
      emit();
    }
  });
  onParty((players) => {
    S.party = players;
    if (S.role === "GM" && !S.selPlayer) {
      const first = players.find((p) => p.role === "PLAYER");
      if (first) S.selPlayer = first.id;
    }
    emit();
  });
  onMsg(CH_EVENT, (data, senderConn) => void handleEvent(data as SysEvent, senderConn));
  onMsg(CH_REQ, (data, senderConn) => void handleRequest(data as Record<string, unknown>, senderConn));
  onMsg(CH_ACK, (data, senderConn) => void handleAck(data as Record<string, unknown>, senderConn));

  await processPending();
  await updateBadge();
  S.ready = true;
}

async function updateBadge(): Promise<void> {
  if (S.role !== "GM") return;
  const n = S.room.reqs.length;
  await setBadge(n > 0 ? String(n) : undefined, S.room.cfg.color);
}

// ─── Eventos de broadcast ───────────────────────────────────────────────────

const STATE_CHANGING = new Set([
  "grantXp",
  "grantPoints",
  "setAttr",
  "setRes",
  "setSkill",
  "setName",
  "setClass",
  "setOcc",
  "addItem",
  "removeItem",
  "equip",
  "unequip",
  "addAbility",
  "addAchievement",
  "addTitle",
  "addCondition",
  "removeCondition",
  "missionAssign",
  "missionProgress",
  "missionState",
  "setSheet",
  "craft",
]);

async function handleEvent(evt: SysEvent, senderConn: string): Promise<void> {
  if (!evt || typeof evt !== "object" || typeof evt.type !== "string") return;
  const sender = S.party.find((p) => p.connectionId === senderConn);
  if (!sender || sender.role !== "GM" || evt.from !== senderConn) return;
  const targeted = evt.to === "all" || (Array.isArray(evt.to) && evt.to.includes(S.myId));
  if (!targeted) return;
  if (!S.sheet) return;
  if (S.sheet.applied.includes(evt.id)) return;

  switch (evt.type) {
    case "notify": {
      const title = str(evt.data.title, S.room.cfg.name);
      const body = str(evt.data.body);
      const variant = (str(evt.data.variant, "INFO") as "INFO" | "SUCCESS" | "WARNING" | "ERROR" | "DEFAULT");
      pushLog(title, body);
      await notify(body ? `${title}: ${body}` : title, variant);
      emit();
      return;
    }
    case "window": {
      const winId = str(evt.data.windowId);
      const win = S.room.activeWin.find((w) => w.id === winId);
      if (win) await openWindow(win);
      return;
    }
    case "closeWindow": {
      const winId = str(evt.data.windowId);
      const pid = S.openPops.get(winId);
      if (pid) {
        S.openPops.delete(winId);
        await closePopover(pid);
      }
      return;
    }
    default: {
      if (!STATE_CHANGING.has(evt.type)) return;
      const notes = applyToSheet(S.sheet, evt.type, evt.data);
      markApplied(evt.id);
      await saveSheet();
      reactToNotes(notes);
      emit();
    }
  }
}

async function handleRequest(data: Record<string, unknown>, senderConn: string): Promise<void> {
  if (S.role !== "GM") return;
  const sender = S.party.find((p) => p.connectionId === senderConn);
  if (!sender || sender.role !== "PLAYER") return;
  const kind = str(data.kind).slice(0, 40);
  if (!kind) return;
  const id = str(data.id, uid()).slice(0, 100);
  if (S.room.reqs.some((r) => r.id === id)) return;
  S.room.reqs.push({
    id,
    ts: Date.now(),
    playerId: sender.id,
    playerName: sender.name,
    kind,
    text: str(data.text).slice(0, 1000),
  });
  if (S.room.reqs.length > 20) S.room.reqs = S.room.reqs.slice(-20);
  await saveRoom();
  await updateBadge();
  emit();
}

async function handleAck(data: Record<string, unknown>, senderConn: string): Promise<void> {
  if (S.role !== "GM") return;
  const sender = S.party.find((p) => p.connectionId === senderConn);
  if (!sender || sender.role !== "PLAYER") return;
  const pid = sender.id;
  const ids = Array.isArray(data.ids) ? (data.ids as unknown[]).slice(0, 50).map(String) : [];
  if (!ids.length) return;
  const q = S.room.pending[pid];
  if (!q) return;
  const next = q.filter((e) => !ids.includes(e.id));
  if (next.length) S.room.pending[pid] = next;
  else delete S.room.pending[pid];
  await saveRoom();
  emit();
}

function markApplied(id: string): void {
  if (!S.sheet) return;
  S.sheet.applied.push(id);
  if (S.sheet.applied.length > 200) {
    S.sheet.applied = S.sheet.applied.slice(-200);
  }
}

// ─── Fila pendente (entrega confiável) ──────────────────────────────────────

async function processPending(): Promise<void> {
  if (!S.sheet) return;
  const q = S.room.pending[S.myId] ?? [];
  const fresh = q.filter((e) => !S.sheet!.applied.includes(e.id));
  if (!fresh.length) return;
  const notes: string[] = [];
  for (const evt of fresh) {
    notes.push(...applyToSheet(S.sheet, evt.type, evt.data));
    markApplied(evt.id);
  }
  await saveSheet();
  await sendMsg(CH_ACK, { ids: fresh.map((e) => e.id), playerId: S.myId }, "REMOTE");
  reactToNotes(notes);
  emit();
}

// ─── Aplicação de comandos na ficha ─────────────────────────────────────────

export function applyToSheet(sheet: Sheet, type: string, d: Record<string, unknown>): string[] {
  const notes: string[] = [];
  switch (type) {
    case "grantXp": {
      const amt = num(d.amount);
      sheet.xp = Math.max(0, sheet.xp + amt);
      const newLvl = levelForXp(sheet.xp, S.room.cfg.xp);
      if (newLvl > sheet.lvl) {
        const gained = newLvl - sheet.lvl;
        sheet.lvl = newLvl;
        sheet.pts += gained * POINTS_PER_LEVEL;
        notes.push(`levelup:${newLvl}`);
      }
      break;
    }
    case "grantPoints":
      sheet.pts = Math.max(0, sheet.pts + num(d.amount));
      break;
    case "setAttr":
      if (typeof d.key === "string" && d.key in sheet.attr) sheet.attr[d.key] = num(d.value);
      break;
    case "setRes":
      if (typeof d.key === "string" && d.key in sheet.res) {
        (sheet.res as unknown as Record<string, number>)[d.key] = num(d.value);
      }
      break;
    case "setSkill":
      if (typeof d.key === "string" && SKILLS.some((s) => s.id === d.key)) {
        sheet.skills[d.key] = num(d.value);
      }
      break;
    case "setName":
      sheet.name = str(d.value, sheet.name);
      break;
    case "setClass":
      sheet.cls = str(d.value);
      break;
    case "setOcc":
      sheet.occ = [str(d.v0), str(d.v1), str(d.v2)];
      break;
    case "addItem": {
      const it = d.item as Record<string, unknown> | undefined;
      if (it && str(it.name)) {
        const name = str(it.name);
        const ex = sheet.inv.find((i) => i.name === name);
        if (ex) ex.qty += num(it.qty, 1);
        else
          sheet.inv.push({
            id: uid(),
            name,
            qty: num(it.qty, 1),
            rarity: str(it.rarity, "Comum"),
            desc: str(it.desc),
          });
      }
      break;
    }
    case "removeItem":
      sheet.inv = sheet.inv.filter((i) => i.id !== str(d.itemId));
      break;
    case "equip":
      if (str(d.slot) && str(d.itemId)) sheet.eq[str(d.slot)] = str(d.itemId);
      break;
    case "unequip":
      if (str(d.slot)) delete sheet.eq[str(d.slot)];
      break;
    case "addAbility": {
      const a = d.ability as Record<string, unknown> | undefined;
      if (a && str(a.name)) {
        sheet.abl.push({
          id: uid(),
          name: str(a.name),
          desc: str(a.desc),
          cat: str(a.cat, "Geral"),
          lvl: num(a.lvl, 1),
          cost: str(a.cost),
          cd: str(a.cd),
          req: str(a.req),
          fx: str(a.fx),
        });
      }
      break;
    }
    case "addAchievement":
      if (str(d.id) && !sheet.ach.includes(str(d.id))) {
        sheet.ach.push(str(d.id));
        notes.push(`ach:${str(d.id)}`);
      }
      break;
    case "addTitle":
      if (str(d.title) && !sheet.titles.includes(str(d.title))) sheet.titles.push(str(d.title));
      break;
    case "addCondition":
      if (str(d.name)) {
        sheet.cond.push({ id: uid(), name: str(d.name), desc: str(d.desc), dur: str(d.dur) });
      }
      break;
    case "removeCondition":
      sheet.cond = sheet.cond.filter((c) => c.id !== str(d.id));
      break;
    case "missionAssign":
      if (str(d.missionId)) {
        sheet.mis[str(d.missionId)] = { st: "active", prog: 0 };
        notes.push(`mission:${str(d.missionId)}`);
      }
      break;
    case "missionProgress": {
      const m = sheet.mis[str(d.missionId)];
      if (m) m.prog = Math.min(100, Math.max(0, num(d.prog)));
      break;
    }
    case "missionState": {
      const m = sheet.mis[str(d.missionId)];
      if (m) {
        m.st = str(d.st, "active") as "active" | "done" | "failed";
        notes.push(`missionState:${str(d.missionId)}:${m.st}`);
      }
      break;
    }
    case "setSheet": {
      const incoming = d.sheet as Partial<Sheet> | undefined;
      if (incoming && typeof incoming === "object") {
        const applied = sheet.applied;
        const merged = parseSheet({ ...clone(sheet), ...incoming, applied }) ?? sheet;
        Object.assign(sheet, merged);
      }
      break;
    }
    case "craft": {
      const recipe = S.room.rec.find((r) => r.id === str(d.recipeId));
      if (recipe) {
        const mats = parseMats(recipe.mats);
        if (mats.every((m) => hasItem(sheet, m.name, m.qty))) {
          for (const m of mats) consumeItem(sheet, m.name, m.qty);
          const ex = sheet.inv.find((i) => i.name === recipe.product);
          if (ex) ex.qty += 1;
          else sheet.inv.push({ id: uid(), name: recipe.product, qty: 1, rarity: "Comum", desc: "" });
          notes.push(`craft:${recipe.product}`);
        }
      }
      break;
    }
  }
  return notes;
}

// ─── Crafting ───────────────────────────────────────────────────────────────

export interface Mat {
  name: string;
  qty: number;
}

export function parseMats(s: string): Mat[] {
  return s
    .split(";")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const m = p.match(/^(.*?)\s*x\s*(\d+)$/i);
      if (m) return { name: m[1].trim(), qty: Number(m[2]) };
      return { name: p, qty: 1 };
    });
}

export function hasItem(sheet: Sheet, name: string, qty: number): boolean {
  const it = sheet.inv.find((i) => i.name === name);
  return !!it && it.qty >= qty;
}

export function consumeItem(sheet: Sheet, name: string, qty: number): void {
  const it = sheet.inv.find((i) => i.name === name);
  if (!it) return;
  it.qty -= qty;
  if (it.qty <= 0) sheet.inv = sheet.inv.filter((i) => i.id !== it.id);
}

// ─── Comandos do GM ─────────────────────────────────────────────────────────

export async function gmCommand(
  type: string,
  data: Record<string, unknown>,
  to: string[] | "all",
  histText?: string
): Promise<void> {
  if (S.role !== "GM") return;
  const evt: SysEvent = { id: uid(), ts: Date.now(), from: S.myConn, to, type, data };
  if (STATE_CHANGING.has(type)) {
    const targets =
      to === "all" ? S.party.filter((p) => p.role === "PLAYER").map((p) => p.id) : to;
    for (const pid of targets) {
      const q = S.room.pending[pid] ?? [];
      q.push(evt);
      if (q.length > 50) q.splice(0, q.length - 50);
      S.room.pending[pid] = q;
    }
    await saveRoom();
  }
  await sendMsg(CH_EVENT, evt, "ALL");
  if (histText) addHistory(histText);
}

export async function gmNotify(
  title: string,
  body: string,
  variant: "INFO" | "SUCCESS" | "WARNING" | "ERROR" | "DEFAULT",
  to: string[] | "all"
): Promise<void> {
  if (S.role !== "GM") return;
  const evt: SysEvent = {
    id: uid(),
    ts: Date.now(),
    from: S.myConn,
    to,
    type: "notify",
    data: { title, body, variant },
  };
  await sendMsg(CH_EVENT, evt, "ALL");
  addHistory(`Notificação enviada: ${title}`);
}

export async function sendWindow(
  windowId: string,
  to: string[] | "all",
  histText?: string
): Promise<void> {
  if (S.role !== "GM") return;
  const evt: SysEvent = {
    id: uid(),
    ts: Date.now(),
    from: S.myConn,
    to,
    type: "window",
    data: { windowId },
  };
  await sendMsg(CH_EVENT, evt, "ALL");
  if (histText) addHistory(histText);
}

export async function closeWindowCmd(windowId: string): Promise<void> {
  if (S.role !== "GM") return;
  const evt: SysEvent = {
    id: uid(),
    ts: Date.now(),
    from: S.myConn,
    to: "all",
    type: "closeWindow",
    data: { windowId },
  };
  await sendMsg(CH_EVENT, evt, "ALL");
}

export async function sendRequest(kind: string, text: string): Promise<void> {
  const evt = {
    id: uid(),
    ts: Date.now(),
    playerId: S.myId,
    playerName: S.sheet?.name || S.myName,
    kind,
    text,
  };
  await sendMsg(CH_REQ, evt, "REMOTE");
}

export function addHistory(text: string): void {
  S.room.hist.push({ ts: Date.now(), text });
  if (S.room.hist.length > 60) S.room.hist = S.room.hist.slice(-60);
  void saveRoom();
}

// ─── Janelas holográficas ───────────────────────────────────────────────────

export async function openWindow(win: { id: string }): Promise<void> {
  const pid = `${NS}/win/${win.id}/${uid()}`;
  S.openPops.set(win.id, pid);
  await openPopover({
    id: pid,
    url: `/window.html?id=${encodeURIComponent(win.id)}&pid=${encodeURIComponent(pid)}`,
    width: 440,
    height: 320,
    hidePaper: true,
    disableClickAway: true,
  });
}

export function openLocalWindow(title: string, body: string, color?: string, big = false): void {
  const id = uid();
  try {
    localStorage.setItem(
      `${NS}/localwin/${id}`,
      JSON.stringify({ title, body, color: color ?? S.room.cfg.color, ts: Date.now() })
    );
  } catch {
    /* armazenamento indisponível: segue sem a janela local */
  }
  const pid = `${NS}/lwin/${id}`;
  void openPopover({
    id: pid,
    url: `/window.html?local=${id}&pid=${encodeURIComponent(pid)}`,
    width: big ? 540 : 440,
    height: big ? 380 : 320,
    hidePaper: true,
    disableClickAway: true,
  });
}

// ─── Reações locais a eventos (level-up, conquistas, missões) ───────────────

function pushLog(title: string, body: string): void {
  S.log.push({ ts: Date.now(), title, body });
  if (S.log.length > 100) S.log = S.log.slice(-100);
}

function reactToNotes(notes: string[]): void {
  for (const note of notes) {
    const [kind, a, b] = note.split(":");
    if (kind === "levelup") {
      const lvl = num(a, 1);
      pushLog("LEVEL UP", `Você alcançou o nível ${lvl}!`);
      void notify(`[SISTEMA] LEVEL UP! Você alcançou o nível ${lvl}.`, "SUCCESS");
      openLocalWindow(
        "LEVEL UP",
        `**Parabéns, ${S.sheet?.name ?? "viajante"}!**\n\nVocê alcançou o **nível ${lvl}**.\n\n+${POINTS_PER_LEVEL} pontos de atributo disponíveis.\nProficiência atual: +${profForLevel(lvl)}`,
        undefined,
        true
      );
    } else if (kind === "ach") {
      const def = S.room.ach.find((x) => x.id === a);
      if (def) {
        pushLog("Conquista desbloqueada", def.name);
        void notify(`[SISTEMA] Conquista desbloqueada: ${def.name}`, "SUCCESS");
        openLocalWindow("CONQUISTA DESBLOQUEADA", `**${def.name}**\n\n${def.desc}`, "#ffd54a");
      }
    } else if (kind === "mission") {
      const def = S.room.mis.find((x) => x.id === a);
      if (def) {
        pushLog("Nova missão", def.title);
        void notify(`[SISTEMA] Nova missão: ${def.title}`, "INFO");
        openLocalWindow(
          "NOVA MISSÃO",
          `**${def.title}**\n\n${def.desc}\n\nObjetivos: ${def.objectives}\nRecompensa: ${def.reward}`,
          undefined
        );
      }
    } else if (kind === "missionState") {
      const def = S.room.mis.find((x) => x.id === a);
      if (def) {
        if (b === "done") {
          pushLog("Missão concluída", def.title);
          void notify(`[SISTEMA] Missão concluída: ${def.title}`, "SUCCESS");
          openLocalWindow(
            "MISSÃO CONCLUÍDA",
            `**${def.title}**\n\nRecompensa: ${def.reward}\n\n${def.penalty ? `Penalidade: ${def.penalty}` : ""}`,
            "#7CFC00",
            true
          );
        } else if (b === "failed") {
          pushLog("Missão fracassada", def.title);
          void notify(`[SISTEMA] Missão fracassada: ${def.title}`, "WARNING");
          openLocalWindow("MISSÃO FRACASSADA", `**${def.title}**\n\n${def.penalty}`, "#ff5252");
        }
      }
    } else if (kind === "craft") {
      pushLog("Item criado", a);
      void notify(`[SISTEMA] Você criou: ${a}`, "SUCCESS");
    }
  }
}

function profForLevel(lvl: number): number {
  if (lvl <= 10) return 2;
  if (lvl <= 20) return 3;
  if (lvl <= 30) return 4;
  return 5;
}

// Reexporta helpers usados pelas telas
export { ATTRS, SKILLS };
export type { Sheet };
export { clone };
