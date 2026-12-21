// ─── Modelo de dados do Sistema RPG ─────────────────────────────────────────
// Estruturas persistidas em metadata (sala e jogador) e eventos de broadcast.

export type Role = "GM" | "PLAYER";

export interface Cfg {
  name: string; // nome do Sistema
  color: string; // cor de destaque (hex)
  xp: number[]; // XP acumulado necessário para cada nível (índice 0 = nível 1)
  permSpend: boolean; // jogador pode gastar pontos de atributo
  permEdit: boolean; // jogador pode editar a própria ficha
}

export interface WindowDef {
  id: string;
  title: string;
  body: string;
  color: string;
}

export interface ActiveWindow {
  id: string;
  title: string;
  body: string;
  color: string;
  ts: number;
  ttl: number; // segundos até expirar (0 = sem expiração)
}

export interface MissionDef {
  id: string;
  title: string;
  desc: string;
  cat: string;
  diff: string;
  deadline: string;
  objectives: string;
  reward: string;
  penalty: string;
}

export interface MissionState {
  st: "active" | "done" | "failed";
  prog: number; // 0–100
}

export interface ItemDef {
  id: string;
  name: string;
  desc: string;
  cat: string;
  rarity: string;
  weight: string;
  attrs: string;
  bonus: string;
  req: string;
  fx: string;
}

export interface InvItem {
  id: string;
  name: string;
  qty: number;
  rarity: string;
  desc: string;
}

export interface ClassDef {
  id: string;
  name: string;
  desc: string;
  req: string;
}

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
}

export interface RecipeDef {
  id: string;
  name: string;
  mats: string; // formato: "Nome x2; Outro x1"
  product: string;
  desc: string;
}

export interface HistEntry {
  ts: number;
  text: string;
}

export interface ReqEntry {
  id: string;
  ts: number;
  playerId: string;
  playerName: string;
  kind: string;
  text: string;
}

export interface SysEvent {
  id: string;
  ts: number;
  from: string; // connectionId do emissor
  to: string[] | "all";
  type: string;
  data: Record<string, unknown>;
}

export interface RoomData {
  v: number;
  cfg: Cfg;
  win: WindowDef[];
  activeWin: ActiveWindow[];
  mis: MissionDef[];
  items: ItemDef[];
  classes: ClassDef[];
  ach: AchievementDef[];
  rec: RecipeDef[];
  hist: HistEntry[];
  reqs: ReqEntry[];
  pending: Record<string, SysEvent[]>;
}

export interface Res {
  pv: number;
  pvMax: number;
  pe: number;
  peMax: number;
  mana: number;
  manaMax: number;
  dodge: number;
  dr: number;
}

export interface Ability {
  id: string;
  name: string;
  desc: string;
  cat: string;
  lvl: number;
  cost: string;
  cd: string;
  req: string;
  fx: string;
}

export interface Condition {
  id: string;
  name: string;
  desc: string;
  dur: string;
}

export interface Sheet {
  v: number;
  name: string;
  cls: string;
  occ: string[];
  lvl: number;
  xp: number;
  pts: number;
  attr: Record<string, number>;
  res: Res;
  skills: Record<string, number>;
  inv: InvItem[];
  eq: Record<string, string>;
  abl: Ability[];
  ach: string[];
  cond: Condition[];
  mis: Record<string, MissionState>;
  titles: string[];
  applied: string[]; // ids de eventos já aplicados (deduplicação)
}
