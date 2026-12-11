import type { ExpenseCategory } from "../../types";

// Reglas por texto del comercio. Cada una apunta a una categoría por nombre, o a una subcategoría
// con [categoría, subcategoría]. Si el nombre no existe en la app (se renombró o borró), la regla se ignora.
const RULES: [RegExp, [string] | [string, string]][] = [
  [/INTERES|COMISION|IVA POR INTERESES/i, ["Comisiones e intereses"]],
  [/COSTCO GAS|GASOLINER|PEMEX|ONEXPRESS|OXXO GAS/i, ["Gasolina"]],
  [/GASERA/i, ["Servicios", "Gas"]],
  [/COSTCO/i, ["Costco"]],
  [/^WAL ?MART|\bHEB\b|SORIANA|CHEDRAUI|ABTS|ABARR|MISCELANEA|CARNICERIA|CREMERIA|FRUTERIA|LA COMER/i, ["Súper"]],
  [/FARMACIA|\bFARM\b|SIMILARE|BENAVIDES/i, ["Salud"]],
  [/SPOTIFY|NETFLIX|YOUTUBE|GOOGLE ?ONE|DISNEY|HBO|PRIME VIDEO|APPLE\.COM/i, ["Servicios", "Suscripciones"]],
  [/TELCEL|AT&T|\bWOM\b/i, ["Servicios", "Celular"]],
  [/TELMEX|IZZI|TOTAL ?PLAY/i, ["Servicios", "Internet"]],
  [/SHEIN|LIVERPOOL|ZARA|H&M|PULL ?& ?BEAR|COPPEL/i, ["Ropa"]],
  [/BONETERIA|MERCERIA/i, ["Hogar"]],
  [/\bCFE\b/i, ["Servicios", "Luz"]],
  [/INTERAPAS|SIMAS/i, ["Servicios", "Agua"]],
  [/FERRETER|HOME DEPOT/i, ["Hogar"]],
  [/DOMINOS|TAMALES|TAQUER|\bREST\b|RESTAURANT|CAFE|PIZZA|BURGER|STARBUCKS|COCINA/i, ["Comida fuera"]],
];

const norm = (s: string): string =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

function findCategory(path: [string] | [string, string], categories: ExpenseCategory[]): number | null {
  const parent = categories.find((c) => c.parentId === null && norm(c.name) === norm(path[0]));
  if (!parent) return null;
  if (path.length === 1) return parent.id;

  const child = categories.find((c) => c.parentId === parent.id && norm(c.name) === norm(path[1]));
  // Sin la subcategoría, queda la categoría principal.
  return child ? child.id : parent.id;
}

const PREFIX_AGREGADOR = /^[A-Z0-9 ]{2,12}\s*\*\s*/;
const PREFIX_CLIP = /^CLIP ?MX /;
const RFC_FINAL = /\s+(?:[A-Z]{3,4})?\d{6}[A-Z0-9]{3}(?:MX)?$/;
const SUFIJOS = new Set(["MX", "SA", "CV", "DE"]);

// Clave normalizada de un comercio: sin acentos, sin prefijos de agregadores, RFC, números de sucursal ni sufijos legales.
export function merchantKey(raw: string): string {
  const folded = raw.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().trim();
  let t = folded;
  // Prefijos como "DLO*", "MERPAGO*" o "CLIP MX " se quitan repetidos.
  for (;;) {
    const next = t.replace(PREFIX_AGREGADOR, "").replace(PREFIX_CLIP, "");
    if (next === t) break;
    t = next;
  }
  t = t.replace(RFC_FINAL, "");
  const tokens = t
    .replace(/[^A-Z0-9]/g, " ")
    .replace(/[0-9]/g, "")
    .split(/\s+/)
    .filter((w) => w.length > 1);
  while (tokens.length > 0 && SUFIJOS.has(tokens[tokens.length - 1])) tokens.pop();
  const key = tokens.join(" ");
  // Si no queda nada, se usa el texto sin puntuación.
  return key || folded.replace(/[^A-Z0-9]/g, " ").replace(/\s+/g, " ").trim();
}

// Comercio normalizado -> categoría del gasto más reciente (fecha, luego id).
export function buildMerchantHistory(
  expenses: { merchant: string; categoryId: number; date: string; id: number }[]
): Map<string, number> {
  const best = new Map<string, { categoryId: number; date: string; id: number }>();
  for (const e of expenses) {
    const key = merchantKey(e.merchant);
    if (key.length < 3) continue;
    const cur = best.get(key);
    if (!cur || e.date > cur.date || (e.date === cur.date && e.id > cur.id)) {
      best.set(key, { categoryId: e.categoryId, date: e.date, id: e.id });
    }
  }
  return new Map([...best].map(([k, v]) => [k, v.categoryId]));
}

// Categoría del historial con prefijo en límite de palabra (la clave corta de 5+ letras): "TIENDA LUNA" y "TIENDA LUNA CENTRO".
function prefixFromHistory(key: string, history: Map<string, number>): number | null {
  let bestKey = "";
  for (const k of history.keys()) {
    const [short, long] = k.length <= key.length ? [k, key] : [key, k];
    if (short.length < 5) continue;
    if (long.startsWith(short + " ") && k.length > bestKey.length) bestKey = k;
  }
  return bestKey ? history.get(bestKey) ?? null : null;
}

// Categoría propuesta para un comercio: primero la del mismo comercio en el historial, luego las reglas y al final
// un comercio parecido del historial. Las reglas van antes del parecido para que "COSTCO GAS" no tome la de "COSTCO".
export function suggestCategoryId(
  merchant: string,
  categories: ExpenseCategory[],
  history: Map<string, number>
): number | null {
  const exists = (id: number | null | undefined): id is number => id != null && categories.some((c) => c.id === id);
  const key = merchantKey(merchant);
  const exact = history.get(key);
  if (exists(exact)) return exact;

  for (const [pattern, path] of RULES) {
    if (pattern.test(merchant)) {
      const id = findCategory(path, categories);
      if (id !== null) return id;
    }
  }

  const similar = prefixFromHistory(key, history);
  return exists(similar) ? similar : null;
}
