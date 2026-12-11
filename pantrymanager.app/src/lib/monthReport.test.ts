import { describe, expect, test } from "vitest";
import type { Expense, ExpenseCategory } from "../types";
import { buildMonthReport } from "./monthReport";

const cat = (id: number, name: string, parentId: number | null, color = "#111111"): ExpenseCategory => ({
  id,
  name,
  parentId,
  color,
  sortOrder: id,
});

const categories = [cat(1, "Súper", null, "#00AA00"), cat(2, "Despensa", 1), cat(3, "Restaurantes", null, "#AA0000"), cat(4, "Gasolina", null)];

let nextId = 1;
const exp = (date: string, amount: number, o: Partial<Expense> = {}): Expense => ({
  id: nextId++,
  date,
  amount,
  merchant: "Tienda",
  note: null,
  categoryId: 1,
  categoryName: "Súper",
  parentCategoryName: null,
  cardId: 10,
  methodName: "Banamex Costco ·2191",
  cardLast4: "2191",
  methodColor: "#2F6E94",
  createdBy: "ana",
  ...o,
});

const build = (expenses: Expense[], over: Partial<Parameters<typeof buildMonthReport>[0]> = {}) =>
  buildMonthReport({ month: "2026-12", expenses, categories, previousMonthTotal: 0, today: "2027-01-05", ...over });

describe("buildMonthReport", () => {
  test("totales y redondeo a centavos", () => {
    const r = build([exp("2026-12-01", 0.1), exp("2026-12-02", 0.2), exp("2026-12-03", 10.005)]);
    expect(r.count).toBe(3);
    expect(r.total).toBe(10.31);
  });

  test("días contados: mes actual, pasado y futuro", () => {
    const e = [exp("2026-12-04", 310)];
    const current = build(e, { today: "2026-12-10" });
    expect(current.daysInMonth).toBe(31);
    expect(current.daysCounted).toBe(10);
    expect(current.dailyAverage).toBe(31);
    expect(build(e, { today: "2027-02-01" }).daysCounted).toBe(31);
    const future = build([], { today: "2026-11-30" });
    expect(future.daysCounted).toBe(0);
    expect(future.dailyAverage).toBe(0);
  });

  test("febrero bisiesto tiene 29 días", () => {
    const r = buildMonthReport({ month: "2028-02", expenses: [], categories, previousMonthTotal: 0, today: "2028-03-01" });
    expect(r.daysInMonth).toBe(29);
    expect(r.byDay).toHaveLength(29);
  });

  test("byDay trae un renglón por día y topDay el mayor", () => {
    const r = build([exp("2026-12-04", 100), exp("2026-12-04", 50), exp("2026-12-09", 120)]);
    expect(r.byDay).toHaveLength(31);
    expect(r.byDay[3]).toEqual({ date: "2026-12-04", day: 4, total: 150, count: 2 });
    expect(r.byDay[0].total).toBe(0);
    expect(r.topDay?.date).toBe("2026-12-04");
  });

  test("días de la semana de lunes a domingo, incluido el domingo", () => {
    // 2026-12-04 es viernes, 2026-12-06 domingo, 2026-12-07 lunes.
    const r = build([exp("2026-12-04", 10), exp("2026-12-06", 20), exp("2026-12-07", 30), exp("2026-12-13", 5)]);
    expect(r.byWeekday.map((w) => w.name)).toEqual(["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]);
    expect(r.byWeekday[0]).toMatchObject({ weekday: 0, total: 30, count: 1 });
    expect(r.byWeekday[4]).toMatchObject({ total: 10, count: 1 });
    expect(r.byWeekday[6]).toMatchObject({ weekday: 6, total: 25, count: 2 });
  });

  test("las subcategorías se suman a su categoría principal y lo desconocido va aparte", () => {
    const r = build([
      exp("2026-12-01", 300, { categoryId: 1 }),
      exp("2026-12-02", 100, { categoryId: 2 }),
      exp("2026-12-03", 100, { categoryId: 3 }),
      exp("2026-12-04", 100, { categoryId: 99 }),
    ]);
    expect(r.byCategory[0]).toMatchObject({ categoryId: 1, name: "Súper", total: 400, count: 2, color: "#00AA00" });
    expect(r.byCategory[0].share).toBeCloseTo(400 / 600);
    const unknown = r.byCategory.find((c) => c.categoryId === null);
    expect(unknown).toMatchObject({ name: "Sin categoría", color: "#A9A56F", total: 100 });
  });

  test("efectivo se agrupa en cardId null y cada tarjeta trae sus detalles", () => {
    const cash = { cardId: null, methodName: "Efectivo", cardLast4: null, methodColor: "#888888" };
    const r = build([
      exp("2026-12-01", 600, { merchant: "Costco" }),
      exp("2026-12-02", 100, { categoryId: 3 }),
      exp("2026-12-03", 50, { categoryId: 4 }),
      exp("2026-12-04", 30, { categoryId: 2 }),
      exp("2026-12-05", 100, cash),
      exp("2026-12-06", 20, cash),
    ]);
    expect(r.byCard).toHaveLength(2);
    const [card, efectivo] = r.byCard;
    expect(card).toMatchObject({ cardId: 10, name: "Banamex Costco ·2191", last4: "2191", total: 780, count: 4, average: 195 });
    expect(card.share).toBeCloseTo(780 / 900);
    expect(card.topCategories).toEqual([
      { name: "Súper", total: 630 },
      { name: "Restaurantes", total: 100 },
      { name: "Gasolina", total: 50 },
    ]);
    expect(card.largest).toEqual({ merchant: "Costco", amount: 600, date: "2026-12-01" });
    expect(efectivo).toMatchObject({ cardId: null, name: "Efectivo", total: 120, count: 2, average: 60 });
  });

  test("comercios agrupados sin importar mayúsculas, con la grafía más frecuente", () => {
    const r = build([
      exp("2026-12-01", 100, { merchant: "Costco" }),
      exp("2026-12-02", 100, { merchant: " costco " }),
      exp("2026-12-03", 100, { merchant: "Costco" }),
      exp("2026-12-04", 250, { merchant: "" }),
      exp("2026-12-05", 10, { merchant: "Oxxo" }),
    ]);
    expect(r.topMerchants[0]).toEqual({ name: "Costco", total: 300, count: 3 });
    expect(r.topMerchants[1]).toEqual({ name: "Sin comercio", total: 250, count: 1 });
    expect(r.topMerchants).toHaveLength(3);
  });

  test("topMerchants y largest se limitan a 5", () => {
    const many = Array.from({ length: 8 }, (_, i) => exp("2026-12-01", 10 + i, { merchant: `Lugar ${i}` }));
    const r = build(many);
    expect(r.topMerchants).toHaveLength(5);
    expect(r.largest).toHaveLength(5);
    expect(r.largest.map((l) => l.amount)).toEqual([17, 16, 15, 14, 13]);
    expect(r.largest[0]).toMatchObject({ merchant: "Lugar 7", categoryName: "Súper", methodName: "Banamex Costco ·2191" });
  });

  test("mes vacío", () => {
    const r = build([], { previousMonthTotal: 500 });
    expect(r.total).toBe(0);
    expect(r.count).toBe(0);
    expect(r.topDay).toBeNull();
    expect(r.byCard).toEqual([]);
    expect(r.summaryText).toEqual(["No hay gastos registrados en diciembre."]);
  });

  test("redacción de un mes pasado con comparación", () => {
    const r = build(
      [
        exp("2026-12-04", 1500, { merchant: "Costco" }),
        exp("2026-12-04", 500, { categoryId: 3, merchant: "Taquería" }),
        exp("2026-12-10", 100, { categoryId: 3, merchant: "Taquería" }),
      ],
      { previousMonthTotal: 1875 }
    );
    expect(r.summaryText).toEqual([
      "En diciembre gastaron $2,100.00 en 3 gastos, unos $67.74 por día.",
      "Es 12 % más que noviembre.",
      "Lo que más pesó fue Súper (71 %), seguido de Restaurantes (29 %).",
      "Con Banamex Costco ·2191 se pagó el 100 % ($2,100.00).",
      "El día de más gasto fue el viernes 4 ($2,000.00) y el gasto más grande, $1,500.00 en Costco.",
    ]);
  });

  test("comparación hacia abajo y casi igual", () => {
    const e = [exp("2026-12-04", 100)];
    expect(build(e, { previousMonthTotal: 200 }).summaryText[1]).toBe("Es 50 % menos que noviembre.");
    expect(build(e, { previousMonthTotal: 102 }).summaryText[1]).toBe("Casi igual que noviembre.");
  });

  test("mes en curso usa llevan y el cierre del mes anterior", () => {
    const r = build([exp("2026-12-04", 1100)], { today: "2026-12-11", previousMonthTotal: 5000 });
    expect(r.summaryText[0]).toBe("En diciembre llevan $1,100.00 en 1 gasto, unos $100.00 por día.");
    expect(r.summaryText[1]).toBe("El mes anterior cerró en $5,000.00.");
    expect(r.summaryText[2]).toBe("Todo el gasto fue en Súper.");
  });

  test("enero compara contra diciembre", () => {
    const r = buildMonthReport({
      month: "2027-01",
      expenses: [exp("2027-01-03", 100)],
      categories,
      previousMonthTotal: 100,
      today: "2027-03-01",
    });
    expect(r.summaryText[1]).toBe("Casi igual que diciembre.");
  });

  test("el último día del mes en curso sigue diciendo llevan", () => {
    const r = build([exp("2026-12-31", 310)], { today: "2026-12-31", previousMonthTotal: 100 });
    expect(r.summaryText[0]).toBe("En diciembre llevan $310.00 en 1 gasto, unos $10.00 por día.");
    expect(r.summaryText[1]).toBe("El mes anterior cerró en $100.00.");
  });

  test("efectivo como método principal", () => {
    const r = build([exp("2026-12-04", 100, { cardId: null, methodName: "Efectivo", cardLast4: null })]);
    expect(r.summaryText).toContain("En efectivo se pagó el 100 % ($100.00).");
  });
});
