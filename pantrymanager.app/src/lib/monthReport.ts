import type { Expense, ExpenseCategory } from "../types";
import { monthLong, REST_COLOR, shiftMonth } from "./expenses";
import { formatMoney, roundMoney } from "./money";

export interface DayTotal {
  date: string;
  day: number;
  total: number;
  count: number;
}

export interface WeekdayTotal {
  weekday: number; // 0 = lunes ... 6 = domingo
  name: string;
  total: number;
  count: number;
}

export interface CategoryShare {
  categoryId: number | null;
  name: string;
  color: string;
  total: number;
  count: number;
  share: number;
}

export interface CardShare {
  cardId: number | null;
  name: string;
  color: string;
  last4: string | null;
  total: number;
  count: number;
  share: number;
  average: number;
  topCategories: { name: string; total: number }[];
  largest: { merchant: string; amount: number; date: string };
}

export interface MerchantTotal {
  name: string;
  total: number;
  count: number;
}

export interface LargestExpense {
  id: number;
  merchant: string;
  amount: number;
  date: string;
  categoryName: string;
  methodName: string;
}

export interface MonthReport {
  total: number;
  count: number;
  daysInMonth: number;
  daysCounted: number;
  dailyAverage: number;
  byDay: DayTotal[];
  topDay: DayTotal | null;
  byWeekday: WeekdayTotal[];
  byCategory: CategoryShare[];
  byCard: CardShare[];
  topMerchants: MerchantTotal[];
  largest: LargestExpense[];
  summaryText: string[];
}

export interface MonthReportInput {
  month: string;
  expenses: Expense[];
  categories: ExpenseCategory[];
  previousMonthTotal: number;
  today: string;
}

const WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
const NO_CATEGORY = "Sin categoría";
const NO_MERCHANT = "Sin comercio";
const CASH = "Efectivo";

const parseDate = (iso: string): Date => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

// Lunes = 0 ... domingo = 6.
const weekdayOf = (iso: string): number => (parseDate(iso).getDay() + 6) % 7;

const pad = (n: number): string => String(n).padStart(2, "0");

// Nombre del mes sin año: "diciembre".
const monthName = (key: string): string => monthLong(key).split(" ")[0];

const pct = (share: number): number => Math.round(share * 100);

// Ordena de mayor a menor total y, a igualdad, por nombre para que el resultado no dependa del orden de entrada.
const byTotalDesc = <T extends { total: number; name: string }>(a: T, b: T): number =>
  b.total - a.total || a.name.localeCompare(b.name, "es");

export function buildMonthReport(input: MonthReportInput): MonthReport {
  const { month, categories, previousMonthTotal, today } = input;
  const expenses = input.expenses.filter((e) => e.date.startsWith(`${month}-`));
  const [year, monthNumber] = month.split("-").map(Number);
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const todayMonth = today.slice(0, 7);
  const daysCounted = month === todayMonth ? Number(today.slice(8, 10)) : month > todayMonth ? 0 : daysInMonth;

  const total = roundMoney(expenses.reduce((s, e) => s + e.amount, 0));
  const count = expenses.length;
  const dailyAverage = daysCounted > 0 ? total / daysCounted : 0;

  // Por día
  const byDay: DayTotal[] = Array.from({ length: daysInMonth }, (_, i) => ({
    date: `${month}-${pad(i + 1)}`,
    day: i + 1,
    total: 0,
    count: 0,
  }));
  // Por día de la semana
  const byWeekday: WeekdayTotal[] = WEEKDAYS.map((name, weekday) => ({ weekday, name, total: 0, count: 0 }));
  for (const e of expenses) {
    const day = byDay[Number(e.date.slice(8, 10)) - 1];
    if (day) {
      day.total += e.amount;
      day.count += 1;
    }
    const w = byWeekday[weekdayOf(e.date)];
    w.total += e.amount;
    w.count += 1;
  }
  for (const d of byDay) d.total = roundMoney(d.total);
  for (const w of byWeekday) w.total = roundMoney(w.total);

  let topDay: DayTotal | null = null;
  for (const d of byDay) if (d.count > 0 && (!topDay || d.total > topDay.total)) topDay = d;

  // Categorías principales
  const byId = new Map(categories.map((c) => [c.id, c]));
  const topLevel = (categoryId: number): { id: number | null; name: string; color: string } => {
    const c = byId.get(categoryId);
    if (!c) return { id: null, name: NO_CATEGORY, color: REST_COLOR };
    const parent = c.parentId !== null ? byId.get(c.parentId) ?? c : c;
    return { id: parent.id, name: parent.name, color: parent.color ?? REST_COLOR };
  };

  const catMap = new Map<number | null, CategoryShare>();
  for (const e of expenses) {
    const t = topLevel(e.categoryId);
    const row = catMap.get(t.id) ?? { categoryId: t.id, name: t.name, color: t.color, total: 0, count: 0, share: 0 };
    row.total += e.amount;
    row.count += 1;
    catMap.set(t.id, row);
  }
  const byCategory = [...catMap.values()]
    .map((c) => ({ ...c, total: roundMoney(c.total), share: total > 0 ? c.total / total : 0 }))
    .sort(byTotalDesc);

  // Tarjetas y efectivo
  const cardGroups = new Map<number | null, Expense[]>();
  for (const e of expenses) cardGroups.set(e.cardId, [...(cardGroups.get(e.cardId) ?? []), e]);
  const byCard: CardShare[] = [...cardGroups.entries()]
    .map(([cardId, list]) => {
      const cardTotal = list.reduce((s, e) => s + e.amount, 0);
      const cats = new Map<string, number>();
      for (const e of list) {
        const name = topLevel(e.categoryId).name;
        cats.set(name, (cats.get(name) ?? 0) + e.amount);
      }
      const biggest = list.reduce((a, b) => (b.amount > a.amount ? b : a));
      return {
        cardId,
        name: list[0].methodName || CASH,
        color: list[0].methodColor,
        last4: list[0].cardLast4,
        total: roundMoney(cardTotal),
        count: list.length,
        share: total > 0 ? cardTotal / total : 0,
        average: roundMoney(cardTotal / list.length),
        topCategories: [...cats.entries()]
          .map(([name, t]) => ({ name, total: roundMoney(t) }))
          .sort(byTotalDesc)
          .slice(0, 3),
        largest: { merchant: biggest.merchant.trim() || NO_MERCHANT, amount: biggest.amount, date: biggest.date },
      };
    })
    .sort(byTotalDesc);

  // Comercios: se agrupan sin importar mayúsculas ni espacios; se muestra la grafía más frecuente.
  const merchants = new Map<string, { total: number; count: number; spellings: Map<string, number> }>();
  for (const e of expenses) {
    const display = e.merchant.trim();
    const key = display.toLowerCase();
    const row = merchants.get(key) ?? { total: 0, count: 0, spellings: new Map() };
    row.total += e.amount;
    row.count += 1;
    row.spellings.set(display, (row.spellings.get(display) ?? 0) + 1);
    merchants.set(key, row);
  }
  const topMerchants: MerchantTotal[] = [...merchants.values()]
    .map((m) => {
      const spelling = [...m.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0];
      return { name: spelling || NO_MERCHANT, total: roundMoney(m.total), count: m.count };
    })
    .sort(byTotalDesc)
    .slice(0, 5);

  const largest: LargestExpense[] = [...expenses]
    .sort((a, b) => b.amount - a.amount || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) || b.id - a.id)
    .slice(0, 5)
    .map((e) => ({
      id: e.id,
      merchant: e.merchant.trim() || NO_MERCHANT,
      amount: e.amount,
      date: e.date,
      categoryName: e.categoryName,
      methodName: e.methodName,
    }));

  const report: MonthReport = {
    total,
    count,
    daysInMonth,
    daysCounted,
    dailyAverage,
    byDay,
    topDay,
    byWeekday,
    byCategory,
    byCard,
    topMerchants,
    largest,
    summaryText: [],
  };
  report.summaryText = buildSummary(report, month, previousMonthTotal, today);
  return report;
}

function buildSummary(r: MonthReport, month: string, previousMonthTotal: number, today: string): string[] {
  const name = monthName(month);
  if (r.count === 0) return [`No hay gastos registrados en ${name}.`];

  const isCurrent = month === today.slice(0, 7);
  const verb = isCurrent ? "llevan" : "gastaron";
  const lines: string[] = [];

  const countText = `${r.count} ${r.count === 1 ? "gasto" : "gastos"}`;
  const avgText = r.daysCounted > 0 ? `, unos ${formatMoney(r.dailyAverage)} por día` : "";
  lines.push(`En ${name} ${verb} ${formatMoney(r.total)} en ${countText}${avgText}.`);

  if (previousMonthTotal > 0) {
    const prevName = monthName(shiftMonth(month, -1));
    if (isCurrent) {
      lines.push(`El mes anterior cerró en ${formatMoney(previousMonthTotal)}.`);
    } else {
      const change = Math.round(((r.total - previousMonthTotal) / previousMonthTotal) * 100);
      if (Math.abs(change) <= 3) lines.push(`Casi igual que ${prevName}.`);
      else if (change > 0) lines.push(`Es ${change} % más que ${prevName}.`);
      else lines.push(`Es ${Math.abs(change)} % menos que ${prevName}.`);
    }
  }

  const [first, second] = r.byCategory;
  if (second) lines.push(`Lo que más pesó fue ${first.name} (${pct(first.share)} %), seguido de ${second.name} (${pct(second.share)} %).`);
  else lines.push(`Todo el gasto fue en ${first.name}.`);

  const card = r.byCard[0];
  // methodName ya trae la terminación de la tarjeta ("Banamex Costco ·2191").
  const how = card.cardId === null ? "En efectivo" : `Con ${card.name}`;
  lines.push(`${how} se pagó el ${pct(card.share)} % (${formatMoney(card.total)}).`);

  if (r.topDay && r.largest[0]) {
    const weekday = WEEKDAYS[weekdayOf(r.topDay.date)];
    const big = r.largest[0];
    lines.push(
      `El día de más gasto fue el ${weekday} ${r.topDay.day} (${formatMoney(r.topDay.total)}) y el gasto más grande, ${formatMoney(big.amount)} en ${big.merchant}.`
    );
  }
  return lines;
}
