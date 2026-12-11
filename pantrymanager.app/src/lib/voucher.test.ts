import { describe, expect, test } from "vitest";
import { buildVoucherDraft, matchExistingExpenses } from "./statements/import";
import { parseAnyStatement } from "./statements/parse";
import { StatementParseError } from "./statements/types";
import { isBanamexMovements } from "./statements/banamexMovements";
import { isVoucherMovements, parseVoucherMovements } from "./statements/voucher";

// Resumen de vales con datos inventados y la estructura que deja pdf.js (el separador de fecha sale como \u0000).
const Z = "\u0000";
const sample = (sep: string): string[] => [
  "Número de la tarjeta",
  "xxxx4321",
  "Tipo de producto",
  "Resumen de",
  "Tienda",
  "movimientos",
  "Fecha Detalle Comercio o persona Monto",
  `2026${sep}12${sep}03 Compra Super Ejemplo Centro $ 1234.56`,
  "10:15",
  `2026${sep}11${sep}25 Abono Deposito $ 1,500.00`,
  "09:40",
  `2026${sep}09${sep}12 Transferencia Super Ejemplo Centro $ 980.50`,
  "18:05",
  // Pie y encabezado de página entre renglones.
  "Este documento no produce efecto tributario",
  "Número de la tarjeta",
  `2026${sep}08${sep}16 Transferencia Costco Ejemplo $ 1,700.00`,
  "11:30",
  `2026${sep}06${sep}21 Transferencia Heb Ejemplo $ 300.70`,
  "16:45",
  "Este documento no produce efecto tributario, es un documento informativo que se expide a solicitud del",
  "interesado",
];

describe("resumen de movimientos de vales", () => {
  test("se detecta y no confunde otros formatos", () => {
    expect(isVoucherMovements(sample(Z))).toBe(true);
    expect(isVoucherMovements(["Envío de movimientos", "Explora Banamex**123", "Estado de Cuenta BANAMEX"])).toBe(false);
    expect(isBanamexMovements(sample(Z))).toBe(false);
    expect(parseAnyStatement(sample(Z)).type).toBe("voucher");
  });

  test("lee tarjeta, periodo y renglones con separador \\u0000", () => {
    const v = parseVoucherMovements(sample(Z));
    expect(v.last4).toBe("4321");
    expect(v.bank).toBe("vales");
    expect(v.periodStart).toBe("2026-06-21");
    expect(v.periodEnd).toBe("2026-12-03");
    expect(v.movements).toHaveLength(5);
    expect(v.movements[0]).toMatchObject({ date: "2026-12-03", time: "10:15", detail: "Compra", merchant: "Super Ejemplo Centro", amount: 1234.56, direction: "out" });
    expect(v.movements[1]).toMatchObject({ amount: 1500, direction: "in", merchant: "Deposito" });
    expect(v.movements[3]).toMatchObject({ amount: 1700, merchant: "Costco Ejemplo", time: "11:30" });
  });

  test("acepta guiones como separador", () => {
    expect(parseVoucherMovements(sample("-"))).toEqual(parseVoucherMovements(sample(Z)));
  });

  test("sin tarjeta o sin movimientos falla con mensaje", () => {
    expect(() => parseVoucherMovements(sample(Z).filter((l) => l !== "xxxx4321"))).toThrow(StatementParseError);
    expect(() => parseVoucherMovements(sample(Z).filter((l) => !/^2026/.test(l)))).toThrow(StatementParseError);
  });

  test("solo las salidas son borradores, con clave estable entre exportaciones traslapadas", () => {
    const first = buildVoucherDraft(parseVoucherMovements(sample(Z)));
    expect(first).toHaveLength(4);
    expect(first[0].importKey).toBe("vales:4321:2026-12-03:10:15:1234.56");
    expect(first.every((d) => d.note === null && !d.isInterest && d.line === null)).toBe(true);

    // Export posterior: trae un renglón nuevo arriba y los demás desplazados.
    const later = [...sample(Z)];
    later.splice(7, 0, `2026${Z}12${Z}20 Compra Super Ejemplo Centro $ 55.00`, "09:00");
    const second = buildVoucherDraft(parseVoucherMovements(later));
    expect(second).toHaveLength(5);
    const keys = new Set(first.map((d) => d.importKey));
    expect(second.filter((d) => keys.has(d.importKey))).toHaveLength(4);
  });

  test("la misma clave repetida en un archivo lleva sufijo", () => {
    const lines = [...sample(Z)];
    lines.splice(9, 0, `2026${Z}12${Z}03 Compra Super Ejemplo Centro $ 1234.56`, "10:15", `2026${Z}12${Z}03 Compra Super Ejemplo Centro $ 1234.56`, "10:15");
    const keys = buildVoucherDraft(parseVoucherMovements(lines)).map((d) => d.importKey).slice(0, 3);
    expect(keys).toEqual([
      "vales:4321:2026-12-03:10:15:1234.56",
      "vales:4321:2026-12-03:10:15:1234.56:2",
      "vales:4321:2026-12-03:10:15:1234.56:3",
    ]);
  });

  test("un gasto del súper con la misma tarjeta, mismo monto y un día de diferencia queda capturado", () => {
    const drafts = buildVoucherDraft(parseVoucherMovements(sample(Z)));
    const existing = [
      { id: 1, date: "2026-12-02", amount: 1234.56, cardId: 9 },
      { id: 2, date: "2026-12-03", amount: 980.5, cardId: 5 },
    ] as never[];
    const matches = matchExistingExpenses(drafts, existing, { id: 9 } as never);
    expect([...matches.keys()]).toEqual(["vales:4321:2026-12-03:10:15:1234.56"]);
  });
});
