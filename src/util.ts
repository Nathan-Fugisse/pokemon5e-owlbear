// ─── Utilitários ────────────────────────────────────────────────────────────

export function uid(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Mini-markup seguro para textos do Sistema: **negrito**, *itálico*, quebras de linha.
export function fmtBody(s: string): string {
  let out = esc(s);
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  out = out.replace(/\n/g, "<br>");
  return out;
}

export function fmtNum(n: number): string {
  return Math.round(n).toLocaleString("pt-BR");
}

export function fmtMod(v: number): string {
  return v >= 0 ? `+${v}` : `${v}`;
}

export function fmtTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  return `${(n / 1024).toFixed(1)} KB`;
}

// Tamanho aproximado em bytes do JSON serializado.
export function jsonSize(o: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(o)).length;
  } catch {
    return 0;
  }
}

export function clone<T>(o: T): T {
  return JSON.parse(JSON.stringify(o)) as T;
}

export function num(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

// Preserva valores de campos de formulário durante re-renderizações.
export function preserveInputs(container: HTMLElement, render: () => void): void {
  const vals = new Map<string, string>();
  container
    .querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      "input[data-fid], textarea[data-fid], select[data-fid]"
    )
    .forEach((el) => {
      const k = el.dataset.fid;
      if (k) vals.set(k, el.value);
    });
  render();
  vals.forEach((v, k) => {
    const el = container.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      `[data-fid="${k}"]`
    );
    if (el) el.value = v;
  });
}
