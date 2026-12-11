import type { Expense, ExpenseCategory } from "../types";
import { monthLong, REST_COLOR, shiftMonth } from "./expenses";
import { formatMoney, roundMoney } from "./money";

export interface CategoryChange {
  categoryId: number | null;
  name: string;
  color: string;
  current: number;
  previous: number;
  delta: number;
  deltaPct: number | null;
}

export interface MerchantChange {
  name: string;
  current: number;
  previous: number;
  delta: number;
}

export interface MonthComparison {
  isPartial: boolean;
  cutoffDay: number | null;
  previousLabel: string;
  currentTotal: number;
  previousTotal: number;
  delta: number;
  deltaPct: number | null;
  byCategory: CategoryChange[];
  merchants: {
    up: MerchantChange[];
    down: MerchantChange[];
    newOnes: MerchantChange[];
    gone: MerchantChange[];
  };
  sentences: string[];
}

export interface MonthComparisonInput {
  month: string;
  current: Expense[];
  previous: Expense[];
  categories: ExpenseCategory[];
  today: string;
}

const NO_CATEGORY = "Sin categoría";
const NO_MERCHANT = "Sin comercio";
const MINUS = "−";

const monthName = (key: string): string => monthLong(key).split(" ")[0];

const daysIn = (key: string): number => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m, 0).getDate();
};

const pctOf = (delta: number, base: number): number | null => (base > 0 ? (delta / base) * 100 : null);

const signed = (n: number): string => `${n >= 0 ? "+" : MINUS}${formatMoney(Math.abs(n))}`;

const joinList = (items: string[]): string =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;

export function buildMonthComparison(input: MonthComparisonInput): MonthComparison {
  const { month, categories, today } = input;
  const previousMonth = shiftMonth(month, -1);
  const isPartial = month === today.slice(0, 7);
  const cutoffDay = isPartial ? Math.min(Number(today.slice(8, 10)), daysIn(previousMonth)) : null;

  const current = input.current.filter((e) => e.date.startsWith(`${month}-`));
  const previous = input.previous.filter(
    (e) => e.date.startsWith(`${previousMonth}-`) && (cutoffDay === null || Number(e.date.slice(8, 10)) <= cutoffDay)
  );

  const prevName = monthName(previousMonth);
  const previousLabel = isPartial ? `a estas alturas de ${prevName}` : prevName;

  const currentTotal = roundMoney(current.reduce((s, e) => s + e.amount, 0));
  const previousTotal = roundMoney(previous.reduce((s, e) => s + e.amount, 0));
  const delta = roundMoney(currentTotal - previousTotal);
  const deltaPct = pctOf(delta, previousTotal);

  // Categorías principales (las subcategorías suman a su principal).
  const byId = new Map(categories.map((c) => [c.id, c]));
  const topLevel = (categoryId: number): { id: number | null; name: string; color: string } => {
    const c = byId.get(categoryId);
    if (!c) return { id: null, name: NO_CATEGORY, color: REST_COLOR };
    const parent = c.parentId !== null ? byId.get(c.parentId) ?? c : c;
    return { id: parent.id, name: parent.name, color: parent.color ?? REST_COLOR };
  };
  const cats = new Map<number | null, { name: string; color: string; current: number; previous: number }>();
  const addCat = (e: Expense, key: "current" | "previous") => {
    const t = topLevel(e.categoryId);
    const row = cats.get(t.id) ?? { name: t.name, color: t.color, current: 0, previous: 0 };
    row[key] += e.amount;
    cats.set(t.id, row);
  };
  current.forEach((e) => addCat(e, "current"));
  previous.forEach((e) => addCat(e, "previous"));
  const byCategory: CategoryChange[] = [...cats.entries()]
    .map(([categoryId, r]) => {
      const cur = roundMoney(r.current);
      const prev = roundMoney(r.previous);
      const d = roundMoney(cur - prev);
      return { categoryId, name: r.name, color: r.color, current: cur, previous: prev, delta: d, deltaPct: pctOf(d, prev) };
    })
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.name.localeCompare(b.name, "es"));

  // Comercios sin importar mayúsculas ni espacios; se muestra la grafía más frecuente.
  const merchants = new Map<string, { current: number; previous: number; spellings: Map<string, number> }>();
  const addMerchant = (e: Expense, key: "current" | "previous") => {
    const display = e.merchant.trim();
    const k = display.toLowerCase();
    const row = merchants.get(k) ?? { current: 0, previous: 0, spellings: new Map() };
    row[key] += e.amount;
    row.spellings.set(display, (row.spellings.get(display) ?? 0) + 1);
    merchants.set(k, row);
  };
  current.forEach((e) => addMerchant(e, "current"));
  previous.forEach((e) => addMerchant(e, "previous"));
  const rows: MerchantChange[] = [...merchants.values()].map((m) => {
    const spelling = [...m.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const cur = roundMoney(m.current);
    const prev = roundMoney(m.previous);
    return { name: spelling || NO_MERCHANT, current: cur, previous: prev, delta: roundMoney(cur - prev) };
  });
  const byName = (a: MerchantChange, b: MerchantChange) => a.name.localeCompare(b.name, "es");
  const up = rows
    .filter((m) => m.current > 0 && m.previous > 0 && m.delta > 0)
    .sort((a, b) => b.delta - a.delta || byName(a, b))
    .slice(0, 3);
  const down = rows
    .filter((m) => m.current > 0 && m.previous > 0 && m.delta < 0)
    .sort((a, b) => a.delta - b.delta || byName(a, b))
    .slice(0, 3);
  const newOnes = rows
    .filter((m) => m.current > 0 && m.previous === 0)
    .sort((a, b) => b.current - a.current || byName(a, b))
    .slice(0, 3);
  const gone = rows
    .filter((m) => m.previous > 0 && m.current === 0)
    .sort((a, b) => b.previous - a.previous || byName(a, b))
    .slice(0, 3);

  const sentences: string[] = [];
  if (previous.length === 0) {
    sentences.push("No hay gastos del mes anterior para comparar.");
  } else {
    const pct = deltaPct === null ? null : Math.round(Math.abs(deltaPct));
    const pctText = pct === null ? "" : ` (${pct} % ${delta > 0 ? "más" : "menos"})`;
    if (deltaPct !== null && Math.abs(deltaPct) <= 3) {
      sentences.push(`Casi igual que ${previousLabel}.`);
    } else if (delta > 0) {
      sentences.push(
        isPartial
          ? `Van ${formatMoney(delta)} más que ${previousLabel}${pctText}.`
          : `Gastaron ${formatMoney(delta)} más que en ${previousLabel}${pctText}.`
      );
    } else if (delta < 0) {
      sentences.push(
        isPartial
          ? `Van ${formatMoney(Math.abs(delta))} menos que ${previousLabel}${pctText}.`
          : `Gastaron ${formatMoney(Math.abs(delta))} menos que en ${previousLabel}${pctText}.`
      );
    } else {
      sentences.push(`Casi igual que ${previousLabel}.`);
    }

    const topUp = byCategory.filter((c) => c.delta > 0).sort((a, b) => b.delta - a.delta)[0];
    const topDown = byCategory.filter((c) => c.delta < 0).sort((a, b) => a.delta - b.delta)[0];
    if (topUp && topDown) {
      sentences.push(`Lo que más subió fue ${topUp.name} (${signed(topUp.delta)}) y lo que más bajó, ${topDown.name} (${signed(topDown.delta)}).`);
    } else if (topUp) {
      sentences.push(`Lo que más subió fue ${topUp.name} (${signed(topUp.delta)}).`);
    } else if (topDown) {
      sentences.push(`Lo que más bajó fue ${topDown.name} (${signed(topDown.delta)}).`);
    }

    if (newOnes.length > 0) {
      sentences.push(`Gastos nuevos este mes: ${joinList(newOnes.map((m) => `${m.name} (${formatMoney(m.current)})`))}.`);
    }
  }

  return {
    isPartial,
    cutoffDay,
    previousLabel,
    currentTotal,
    previousTotal,
    delta,
    deltaPct,
    byCategory,
    merchants: { up, down, newOnes, gone },
    sentences,
  };
}
