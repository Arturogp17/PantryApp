import { describe, expect, test } from "vitest";
import type { Card, ExpenseCategory } from "../types";
import {
  categoryLabel,
  defaultMethod,
  parseAmount,
  quickCategoryOptions,
  suggestCategory,
  type RecentExpense,
} from "./quickExpense";

const card = (id: number, isActive = true): Card => ({
  id,
  name: `T${id}`,
  bank: "B",
  kind: "credit",
  last4: null,
  color: "#000",
  cutoffDay: null,
  dueDay: null,
  annualRate: null,
  isActive,
  balance: null,
  balanceAsOf: null,
  spentSinceBalance: null,
});

const cat = (id: number, name: string, parentId: number | null = null, sortOrder = id): ExpenseCategory => ({
  id,
  name,
  parentId,
  color: null,
  sortOrder,
});

const rec = (categoryId: number, date: string, merchant = "", cardId: number | null = null): RecentExpense => ({
  date,
  merchant,
  categoryId,
  cardId,
});

describe("defaultMethod", () => {
  const cards = [card(1), card(2), card(3, false)];

  test("usa el último método si sigue activo", () => {
    expect(defaultMethod(cards, { cardId: 2 }, [rec(1, "2026-12-01", "", 1)])).toBe(2);
  });

  test("efectivo cuenta como método vigente", () => {
    expect(defaultMethod(cards, { cardId: null }, [rec(1, "2026-12-01", "", 1)])).toBeNull();
  });

  test("si el último método está inactivo usa el del gasto más reciente", () => {
    expect(defaultMethod(cards, { cardId: 3 }, [rec(1, "2026-12-01", "", 2)])).toBe(2);
  });

  test("sin último método usa el más reciente, y si no sirve, la primera tarjeta activa", () => {
    expect(defaultMethod(cards, null, [rec(1, "2026-12-01", "", 1)])).toBe(1);
    expect(defaultMethod(cards, null, [rec(1, "2026-12-01", "", 3)])).toBe(1);
    expect(defaultMethod([card(5, false), card(6)], null, [])).toBe(6);
  });

  test("sin tarjetas activas es efectivo", () => {
    expect(defaultMethod([card(3, false)], null, [])).toBeNull();
  });
});

describe("suggestCategory", () => {
  const cats = [cat(1, "Comida"), cat(2, "Transporte"), cat(3, "Casa")];
  const today = "2026-12-11";

  test("sin gastos recientes no propone nada", () => {
    expect(suggestCategory([], cats, "", today)).toBeNull();
  });

  test("el comercio conocido gana sobre la frecuencia", () => {
    const recent = [rec(1, "2026-12-10"), rec(1, "2026-12-09"), rec(2, "2026-12-01", "Uber")];
    expect(suggestCategory(recent, cats, "uber", today)).toBe(2);
  });

  test("sin comercio usa la más frecuente de los últimos 30 días", () => {
    const recent = [rec(2, "2026-12-10"), rec(1, "2026-12-05"), rec(1, "2026-11-20"), rec(3, "2026-09-01"), rec(3, "2026-09-02"), rec(3, "2026-09-03")];
    expect(suggestCategory(recent, cats, "", today)).toBe(1);
  });

  test("en empate gana la más reciente", () => {
    const recent = [rec(2, "2026-12-10"), rec(1, "2026-12-05"), rec(1, "2026-12-04"), rec(2, "2026-12-03")];
    expect(suggestCategory(recent, cats, "", today)).toBe(2);
  });

  test("si no hay en 30 días usa la más frecuente de todos", () => {
    const recent = [rec(1, "2026-08-01"), rec(3, "2026-07-01"), rec(3, "2026-06-01")];
    expect(suggestCategory(recent, cats, "", today)).toBe(3);
  });

  test("ignora categorías borradas", () => {
    const recent = [rec(99, "2026-12-10", "Tienda"), rec(99, "2026-12-09"), rec(2, "2026-12-08")];
    expect(suggestCategory(recent, cats, "Tienda", today)).toBe(2);
    expect(suggestCategory([rec(99, "2026-12-10")], cats, "", today)).toBeNull();
  });
});

describe("quickCategoryOptions", () => {
  const cats = [cat(1, "Comida", null, 2), cat(2, "Casa", null, 1), cat(3, "Super", 1), cat(4, "Salud", null, 3)];

  test("primero por frecuencia (con subcategorías) y luego principales por orden", () => {
    const recent = [rec(3, "2026-12-10"), rec(4, "2026-12-09"), rec(3, "2026-12-08")];
    expect(quickCategoryOptions(recent, cats).map((c) => c.id)).toEqual([3, 4, 2, 1]);
  });

  test("no repite y respeta el límite", () => {
    const recent = [rec(2, "2026-12-10"), rec(2, "2026-12-09"), rec(99, "2026-12-08")];
    expect(quickCategoryOptions(recent, cats).map((c) => c.id)).toEqual([2, 1, 4]);
    expect(quickCategoryOptions(recent, cats, 2).map((c) => c.id)).toEqual([2, 1]);
  });

  test("sin recientes salen las principales por orden", () => {
    expect(quickCategoryOptions([], cats).map((c) => c.id)).toEqual([2, 1, 4]);
  });
});

describe("categoryLabel", () => {
  const cats = [cat(1, "Comida"), cat(2, "Super", 1)];
  test("subcategoría con su principal", () => {
    expect(categoryLabel(cats[1], cats)).toBe("Comida · Super");
    expect(categoryLabel(cats[0], cats)).toBe("Comida");
  });
});

describe("parseAmount", () => {
  test("formatos válidos", () => {
    expect(parseAmount("123")).toBe(123);
    expect(parseAmount("123.45")).toBe(123.45);
    expect(parseAmount("123,45")).toBe(123.45);
    expect(parseAmount("$1,234.50")).toBe(1234.5);
    expect(parseAmount("1,234")).toBe(1234);
    expect(parseAmount("12,345,678")).toBe(12345678);
    expect(parseAmount(" 1 234 ")).toBe(1234);
    expect(parseAmount(".5")).toBe(0.5);
  });

  test("redondea a centavos", () => {
    expect(parseAmount("10.005")).toBe(10.01);
  });

  test("inválidos dan NaN", () => {
    expect(parseAmount("")).toBeNaN();
    expect(parseAmount("abc")).toBeNaN();
    expect(parseAmount("1.2.3")).toBeNaN();
    expect(parseAmount("-5")).toBeNaN();
    expect(parseAmount("1e3")).toBeNaN();
  });
});
