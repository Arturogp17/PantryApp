import { describe, expect, test } from "vitest";
import { buildMerchantHistory, merchantKey, suggestCategoryId } from "./statements/categorize";
import type { ExpenseCategory } from "../types";

const categories = [
  { id: 1, name: "Súper", parentId: null },
  { id: 5, name: "Despensa", parentId: null },
] as ExpenseCategory[];

describe("merchantKey", () => {
  test("quita números de sucursal", () => {
    expect(merchantKey("SORIANA139")).toBe("SORIANA");
    expect(merchantKey("SORIANA 140")).toBe("SORIANA");
    expect(merchantKey("SORIANA139")).toBe(merchantKey("SORIANA 140"));
  });

  test("quita prefijos de agregadores", () => {
    expect(merchantKey("DLO*SPOTIFY")).toBe("SPOTIFY");
    expect(merchantKey("MERPAGO*TIENDA LUNA")).toBe("TIENDA LUNA");
    expect(merchantKey("MERCADO PAGO *TIENDA LUNA")).toBe("TIENDA LUNA");
    expect(merchantKey("CLIP MX TACOS SOL")).toBe("TACOS SOL");
    expect(merchantKey("PAYPAL *STRIPE*CAFE AZUL")).toBe("CAFE AZUL");
  });

  test("quita RFC final y sufijos legales", () => {
    expect(merchantKey("OXXO JUAREZ 0803124V6MX")).toBe("OXXO JUAREZ");
    expect(merchantKey("FERRETERIA LUNA SA DE CV")).toBe("FERRETERIA LUNA");
  });

  test("quita acentos y mayúsculas", () => {
    expect(merchantKey("Cafetería Ñandú")).toBe("CAFETERIA NANDU");
  });

  test("si queda vacío usa el texto sin puntuación", () => {
    expect(merchantKey("7-11")).toBe("7 11");
  });
});

describe("buildMerchantHistory", () => {
  test("gana el gasto más reciente, luego el id mayor", () => {
    const h = buildMerchantHistory([
      { id: 1, merchant: "SORIANA139", categoryId: 1, date: "2026-01-01" },
      { id: 2, merchant: "SORIANA 140", categoryId: 5, date: "2026-03-01" },
      { id: 3, merchant: "SORIANA 141", categoryId: 1, date: "2026-02-01" },
    ]);
    expect(h.get("SORIANA")).toBe(5);
    const same = buildMerchantHistory([
      { id: 1, merchant: "TIENDA LUNA", categoryId: 1, date: "2026-01-01" },
      { id: 2, merchant: "TIENDA LUNA", categoryId: 5, date: "2026-01-01" },
    ]);
    expect(same.get("TIENDA LUNA")).toBe(5);
  });

  test("ignora claves cortas", () => {
    expect(buildMerchantHistory([{ id: 1, merchant: "AB", categoryId: 1, date: "2026-01-01" }]).size).toBe(0);
  });
});

describe("suggestCategoryId con historial", () => {
  const history = new Map([["TIENDA LUNA", 5]]);

  test("clave exacta tras normalizar", () => {
    expect(suggestCategoryId("MERPAGO*TIENDA LUNA", categories, history)).toBe(5);
  });

  test("prefijo en límite de palabra", () => {
    expect(suggestCategoryId("TIENDA LUNA CENTRO", categories, history)).toBe(5);
    expect(suggestCategoryId("TIENDA LUNARES", categories, history)).toBeNull();
  });

  test("categoría borrada cae a las reglas", () => {
    expect(suggestCategoryId("HEB NORTE", categories, new Map([["HEB NORTE", 99]]))).toBe(1);
  });

  test("el mismo comercio gana a las reglas", () => {
    expect(suggestCategoryId("SORIANA139", categories, new Map([["SORIANA", 5]]))).toBe(5);
  });

  test("las reglas ganan a un comercio solo parecido", () => {
    expect(suggestCategoryId("SORIANA EXPRESS", categories, new Map([["SORIANA", 5]]))).toBe(1);
  });

  test("reglas con historial vacío", () => {
    expect(suggestCategoryId("SORIANA 140", categories, new Map())).toBe(1);
  });
});
