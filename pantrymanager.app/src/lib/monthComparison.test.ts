import { describe, expect, test } from "vitest";
import type { Expense, ExpenseCategory } from "../types";
import { buildMonthComparison } from "./monthComparison";

const cat = (id: number, name: string, parentId: number | null): ExpenseCategory => ({ id, name, parentId, color: "#111111", sortOrder: id });
const categories = [cat(1, "Súper", null), cat(2, "Despensa", 1), cat(3, "Restaurantes", null), cat(4, "Gasolina", null)];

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

const run = (current: Expense[], previous: Expense[], month = "2026-11", today = "2026-12-20") =>
  buildMonthComparison({ month, current, previous, categories, today });

describe("buildMonthComparison", () => {
  test("mes cerrado compara meses completos", () => {
    const c = run([exp("2026-11-30", 1000)], [exp("2026-10-31", 2000)], "2026-11");
    expect(c.isPartial).toBe(false);
    expect(c.cutoffDay).toBeNull();
    expect(c.previousLabel).toBe("octubre");
    expect(c.previousTotal).toBe(2000);
    expect(c.delta).toBe(-1000);
    expect(c.deltaPct).toBe(-50);
    expect(c.sentences[0]).toBe("Gastaron $1,000.00 menos que en octubre (50 % menos).");
  });

  test("mes en curso prorratea el anterior", () => {
    const c = run(
      [exp("2026-12-05", 3000)],
      [exp("2026-11-10", 500), exp("2026-11-20", 700), exp("2026-11-25", 9999)],
      "2026-12",
      "2026-12-20"
    );
    expect(c.isPartial).toBe(true);
    expect(c.cutoffDay).toBe(20);
    expect(c.previousLabel).toBe("a estas alturas de noviembre");
    expect(c.previousTotal).toBe(1200);
    expect(c.sentences[0]).toBe("Van $1,800.00 más que a estas alturas de noviembre (150 % más).");
  });

  test("día 31 contra meses de 30 y 28 días", () => {
    const nov = run([], [exp("2026-11-30", 100), exp("2026-11-29", 50)], "2026-12", "2026-12-31");
    expect(nov.cutoffDay).toBe(30);
    expect(nov.previousTotal).toBe(150);
    const feb = run([], [exp("2026-02-28", 100), exp("2026-02-10", 50)], "2026-03", "2026-03-31");
    expect(feb.cutoffDay).toBe(28);
    expect(feb.previousTotal).toBe(150);
  });

  test("las subcategorías suman a su categoría principal", () => {
    const c = run(
      [exp("2026-11-02", 300, { categoryId: 2 }), exp("2026-11-03", 200, { categoryId: 1 }), exp("2026-11-04", 50, { categoryId: 99 })],
      [exp("2026-10-02", 100, { categoryId: 2 })],
      "2026-11"
    );
    const sup = c.byCategory.find((r) => r.name === "Súper");
    expect(sup).toMatchObject({ current: 500, previous: 100, delta: 400, deltaPct: 400 });
    const none = c.byCategory.find((r) => r.name === "Sin categoría");
    expect(none).toMatchObject({ current: 50, previous: 0, deltaPct: null });
    expect(c.byCategory[0].name).toBe("Súper");
  });

  test("comercios que suben, bajan, nuevos y que ya no aparecen", () => {
    const c = run(
      [
        exp("2026-11-02", 900, { merchant: "Walmart" }),
        exp("2026-11-03", 100, { merchant: " walmart " }),
        exp("2026-11-04", 100, { merchant: "Pemex" }),
        exp("2026-11-05", 3000, { merchant: "Liverpool" }),
        exp("2026-11-06", 450, { merchant: "Amazon" }),
      ],
      [
        exp("2026-10-02", 400, { merchant: "Walmart" }),
        exp("2026-10-03", 900, { merchant: "Pemex" }),
        exp("2026-10-04", 250, { merchant: "Cine" }),
      ],
      "2026-11"
    );
    expect(c.merchants.up.map((m) => m.name)).toEqual(["Walmart"]);
    expect(c.merchants.up[0]).toMatchObject({ current: 1000, previous: 400, delta: 600 });
    expect(c.merchants.down.map((m) => m.name)).toEqual(["Pemex"]);
    expect(c.merchants.newOnes.map((m) => m.name)).toEqual(["Liverpool", "Amazon"]);
    expect(c.merchants.gone.map((m) => m.name)).toEqual(["Cine"]);
  });

  test("frases de categorías y gastos nuevos", () => {
    const c = run(
      [exp("2026-11-02", 2000, { categoryId: 3, merchant: "Sushi" }), exp("2026-11-03", 3000, { categoryId: 1, merchant: "Liverpool" })],
      [exp("2026-10-02", 500, { categoryId: 3, merchant: "Sushi" }), exp("2026-10-03", 1800, { categoryId: 4, merchant: "Pemex" })],
      "2026-11"
    );
    expect(c.sentences[1]).toBe("Lo que más subió fue Súper (+$3,000.00) y lo que más bajó, Gasolina (−$1,800.00).");
    expect(c.sentences[2]).toBe("Gastos nuevos este mes: Liverpool ($3,000.00).");
  });

  test("casi igual cuando el cambio es de 3 % o menos", () => {
    const c = run([exp("2026-11-02", 1020)], [exp("2026-10-02", 1000)], "2026-11");
    expect(c.sentences[0]).toBe("Casi igual que octubre.");
  });

  test("sin gastos del mes anterior", () => {
    const c = run([exp("2026-11-02", 100)], [], "2026-11");
    expect(c.deltaPct).toBeNull();
    expect(c.sentences).toEqual(["No hay gastos del mes anterior para comparar."]);
  });
});
