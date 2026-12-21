// ─── Constantes e regras do Sistema ─────────────────────────────────────────
import type { Cfg, RoomData, Sheet } from "./types";

export const NS = "com.sistema-rpg";
export const ROOM_KEY = `${NS}/metadata`;
export const PLAYER_KEY = `${NS}/metadata`;
export const CH_EVENT = `${NS}/event`;
export const CH_REQ = `${NS}/request`;
export const CH_ACK = `${NS}/ack`;

// Limite oficial do room metadata: 16 KB no total (todas as extensões).
// Mantemos margem para outras extensões da sala.
export const ROOM_META_LIMIT = 16 * 1024;
export const ROOM_META_SAFE = 13 * 1024;

export const ATTRS = ["FOR", "DES", "CON", "INT", "SAB", "CAR"] as const;

export const ATTR_NAMES: Record<string, string> = {
  FOR: "Força",
  DES: "Destreza",
  CON: "Constituição",
  INT: "Inteligência",
  SAB: "Sabedoria",
  CAR: "Carisma",
};

export interface SkillDef {
  id: string;
  name: string;
  attr: string;
}

// As 18 perícias (padrão D&D 5e em PT-BR), cada uma com atributo vinculado.
export const SKILLS: SkillDef[] = [
  { id: "acr", name: "Acrobacia", attr: "DES" },
  { id: "ani", name: "Adestrar Animais", attr: "SAB" },
  { id: "arc", name: "Arcanismo", attr: "INT" },
  { id: "atl", name: "Atletismo", attr: "FOR" },
  { id: "eng", name: "Enganação", attr: "CAR" },
  { id: "his", name: "História", attr: "INT" },
  { id: "int", name: "Intuição", attr: "SAB" },
  { id: "itm", name: "Intimidação", attr: "CAR" },
  { id: "inv", name: "Investigação", attr: "INT" },
  { id: "med", name: "Medicina", attr: "SAB" },
  { id: "nat", name: "Natureza", attr: "INT" },
  { id: "per", name: "Percepção", attr: "SAB" },
  { id: "prf", name: "Performance", attr: "CAR" },
  { id: "prs", name: "Persuasão", attr: "CAR" },
  { id: "rel", name: "Religião", attr: "INT" },
  { id: "pre", name: "Prestidigitação", attr: "DES" },
  { id: "fur", name: "Furtividade", attr: "DES" },
  { id: "sob", name: "Sobrevivência", attr: "SAB" },
];

export const EQUIP_SLOTS = [
  "Cabeça",
  "Peito",
  "Pernas",
  "Mãos",
  "Arma",
  "Escudo",
  "Amuleto",
  "Anel",
  "Botas",
  "Capa",
];

export const MISSION_CATS = [
  "Principal",
  "Secundária",
  "Diária",
  "Especial",
  "Oculta",
  "Desafio",
  "Evento Temporário",
];

export const RARITIES = ["Comum", "Incomum", "Raro", "Épico", "Lendário", "Mítico"];

export const POINTS_PER_LEVEL = 2;
export const MAX_LEVEL = 100;

// XP acumulado total necessário para subir do nível atual (N) ao próximo:
// 100 × N². O nível máximo é 100; a linha 100 fica documentada na tabela,
// mas não permite ultrapassar o limite.
export const DEFAULT_XP = Array.from(
  { length: MAX_LEVEL },
  (_, index) => 100 * (index + 1) ** 2
);

export function defaultCfg(): Cfg {
  return {
    name: "SISTEMA",
    color: "#00e5ff",
    xp: [...DEFAULT_XP],
    permSpend: true,
    permEdit: false,
  };
}

export function defaultRoom(): RoomData {
  return {
    v: 1,
    cfg: defaultCfg(),
    win: [],
    activeWin: [],
    mis: [],
    items: [],
    classes: [],
    ach: [],
    rec: [],
    hist: [],
    reqs: [],
    pending: {},
  };
}

export function defaultSheet(name: string): Sheet {
  const attr: Record<string, number> = {};
  for (const a of ATTRS) attr[a] = 10;
  const skills: Record<string, number> = {};
  for (const s of SKILLS) skills[s.id] = 0;
  return {
    v: 1,
    name: name || "Novo Personagem",
    cls: "",
    occ: ["", "", ""],
    lvl: 1,
    xp: 0,
    pts: 0,
    attr,
    res: { pv: 10, pvMax: 10, pe: 0, peMax: 0, mana: 0, manaMax: 0, dodge: 0, dr: 0 },
    skills,
    inv: [],
    eq: {},
    abl: [],
    ach: [],
    cond: [],
    mis: {},
    titles: [],
    applied: [],
  };
}

// Proficiência por nível: 1–10:+2, 11–20:+3, 21–30:+4, 31–100:+5.
export function profForLevel(lvl: number): number {
  if (lvl <= 10) return 2;
  if (lvl <= 20) return 3;
  if (lvl <= 30) return 4;
  return 5;
}

export function attrMod(v: number): number {
  return Math.floor((v - 10) / 2);
}

export function fmtMod(v: number): string {
  return v >= 0 ? `+${v}` : `${v}`;
}

// Maior nível atingido. Cada linha da curva é o XP total necessário para
// subir a partir daquele nível; a progressão para no nível 100.
export function levelForXp(xp: number, curve: number[]): number {
  const totalXp = Math.max(0, Number.isFinite(xp) ? xp : 0);
  if (!curve.length) return 1;
  let lvl = 1;
  while (lvl < MAX_LEVEL) {
    const threshold = xpThresholdAt(lvl, curve);
    if (totalXp < threshold) break;
    lvl += 1;
  }
  return lvl;
}

function xpThresholdAt(currentLevel: number, curve: number[]): number {
  if (currentLevel <= curve.length) return curve[currentLevel - 1];
  const last = curve[curve.length - 1];
  const step = Math.max(1, last - (curve[curve.length - 2] ?? 0));
  return last + (currentLevel - curve.length) * step;
}

// XP total para alcançar o nível solicitado. Níveis acima do limite não existem.
export function xpForLevel(lvl: number, curve: number[]): number {
  if (lvl <= 1) return 0;
  if (lvl > MAX_LEVEL || !curve.length) return Number.POSITIVE_INFINITY;
  const currentLevel = lvl - 1;
  return xpThresholdAt(currentLevel, curve);
}

// Normaliza tabelas importadas/editadas sem permitir valores inválidos,
// decrescentes ou progressões acima do limite estabelecido.
export function normalizeXpCurve(input: unknown, fallback = DEFAULT_XP): number[] {
  if (!Array.isArray(input)) return [...fallback];
  const values = input
    .slice(0, MAX_LEVEL)
    .map(Number)
    .filter((value) => Number.isFinite(value) && value > 0);
  if (values.length < 2) return [...fallback];
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] <= values[i - 1]) return [...fallback];
  }
  return values;
}
