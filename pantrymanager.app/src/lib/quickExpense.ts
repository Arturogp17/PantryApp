import type { Card, ExpenseCategory } from "../types";
import { lastForMerchant, shiftDays, todayKey } from "./expenses";
import { roundMoney } from "./money";
import { readJson, writeJson } from "./storage";

// Apoyo de la pantalla "Gasto rápido": caché local para abrirla sin señal y reglas para proponer
// método de pago y categoría con el menor número de toques.

// Lo mínimo de un gasto reciente que hace falta para sugerir.
export interface RecentExpense {
  date: string;
  merchant: string;
  categoryId: number;
  cardId: number | null;
}

// null es efectivo.
export interface LastMethod {
  cardId: number | null;
}

const CARDS_KEY = "pantry.quick.cards";
const CATEGORIES_KEY = "pantry.quick.categories";
const RECENT_KEY = "pantry.quick.recent";
const METHOD_KEY = "pantry.quick.lastMethod";

export const MAX_RECENT = 100;
const RECENT_DAYS = 30;

export const loadCards = (): Card[] => readJson<Card[]>(CARDS_KEY, []);
export const saveCards = (cards: Card[]): void => writeJson(CARDS_KEY, cards);

export const loadCategories = (): ExpenseCategory[] => readJson<ExpenseCategory[]>(CATEGORIES_KEY, []);
export const saveCategories = (categories: ExpenseCategory[]): void => writeJson(CATEGORIES_KEY, categories);

export const loadRecent = (): RecentExpense[] => readJson<RecentExpense[]>(RECENT_KEY, []);
export const saveRecent = (recent: RecentExpense[]): void => writeJson(RECENT_KEY, recent.slice(0, MAX_RECENT));

export const loadLastMethod = (): LastMethod | null => readJson<LastMethod | null>(METHOD_KEY, null);
export const saveLastMethod = (method: LastMethod): void => writeJson(METHOD_KEY, method);

// Reduce los gastos del servidor a lo que se guarda en caché.
export const toRecent = (e: RecentExpense): RecentExpense => ({
  date: e.date,
  merchant: e.merchant,
  categoryId: e.categoryId,
  cardId: e.cardId,
});

// Efectivo (null) siempre sirve; una tarjeta solo si existe y está activa.
const usable = (cards: Card[], cardId: number | null): boolean =>
  cardId === null || cards.some((c) => c.id === cardId && c.isActive);

// Método propuesto: el último usado, si sigue vigente; si no, el del gasto más reciente; si no, la primera tarjeta activa.
export function defaultMethod(cards: Card[], lastMethod: LastMethod | null, recent: RecentExpense[]): number | null {
  if (lastMethod && usable(cards, lastMethod.cardId)) return lastMethod.cardId;
  if (recent.length > 0 && usable(cards, recent[0].cardId)) return recent[0].cardId;
  return cards.find((c) => c.isActive)?.id ?? null;
}

// Cuenta categorías; en empate gana la que aparece antes (recent viene del más nuevo al más viejo).
function mostFrequent(ids: number[]): number | null {
  const counts = new Map<number, number>();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  let best: number | null = null;
  for (const [id, n] of counts) {
    if (best === null || n > counts.get(best)!) best = id;
  }
  return best;
}

// Categoría propuesta: la del último gasto en ese comercio; si no, la más frecuente del último mes, y si no hay, la de siempre.
export function suggestCategory(
  recent: RecentExpense[],
  categories: ExpenseCategory[],
  merchant: string,
  today: string = todayKey()
): number | null {
  const exists = (id: number) => categories.some((c) => c.id === id);

  const match = lastForMerchant(recent, merchant);
  if (match && exists(match.categoryId)) return match.categoryId;

  const valid = recent.filter((e) => exists(e.categoryId));
  const since = shiftDays(today, -RECENT_DAYS);
  const lastMonth = valid.filter((e) => e.date >= since);
  return mostFrequent((lastMonth.length > 0 ? lastMonth : valid).map((e) => e.categoryId));
}

// Etiqueta con la categoría principal para no confundir subcategorías homónimas.
export function categoryLabel(cat: ExpenseCategory, categories: ExpenseCategory[]): string {
  if (cat.parentId === null) return cat.name;
  const parent = categories.find((c) => c.id === cat.parentId);
  return parent ? `${parent.name} · ${cat.name}` : cat.name;
}

// Opciones rápidas: primero las más usadas (incluye subcategorías), luego las principales por orden.
export function quickCategoryOptions(
  recent: RecentExpense[],
  categories: ExpenseCategory[],
  limit = 8
): ExpenseCategory[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const counts = new Map<number, number>();
  for (const e of recent) {
    if (byId.has(e.categoryId)) counts.set(e.categoryId, (counts.get(e.categoryId) ?? 0) + 1);
  }

  // sort es estable: en empate se respeta el orden de aparición (más reciente primero).
  const frequent = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!).map((id) => byId.get(id)!);
  const rest = categories
    .filter((c) => c.parentId === null && !counts.has(c.id))
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return [...frequent, ...rest].slice(0, limit);
}

// Monto escrito por la persona. NaN si no es un número válido.
// "1,234.50" y "1,234" usan la coma como miles; "123,45" (teclado en otro idioma) como decimal.
export function parseAmount(text: string): number {
  let t = text.replace(/[\s$]/g, "");
  if (t.includes(",") && t.includes(".")) t = t.replace(/,/g, "");
  else if (/^\d{1,3}(,\d{3})+$/.test(t)) t = t.replace(/,/g, "");
  else if (t.includes(",")) t = t.replace(",", ".");
  if (!/^\d*\.?\d+$|^\d+\.$/.test(t)) return NaN;
  return roundMoney(Number(t));
}
