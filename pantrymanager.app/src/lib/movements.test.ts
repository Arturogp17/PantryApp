import { describe, expect, test } from "vitest";
import { cardEndsWith, cleanMovementMerchant, isBanamexMovements, parseBanamexMovements } from "./statements/banamexMovements";
import { buildMovementsDraft, matchExistingExpenses } from "./statements/import";
import { parseAnyStatement } from "./statements/parse";
import { StatementParseError } from "./statements/types";

// Envío de movimientos de ejemplo, con datos inventados y la misma estructura que el de Banamex
// tal como lo deja pdf.js (una línea por renglón).
const SAMPLE = `
Envío de movimientos
Hola, NOMBRE:
Estos son los movimientos de tu
Explora Banamex**123
Solicitados el 05/01/2027 a las 10:15
04 Ene tienda uno tun 0803124v6mx $250.00
03 Ene super ejemplo sej 9709244w4 $615.51
03 Ene su abono...gracias +$5,000.00
02 Ene cafe de prueba cdp 120726uf6mx $80.00
02 Ene cafe de prueba cdp 120726uf6mx $80.00
1 de 2
www.banamex.com
Envío de movimientos
30 Dic deportes demo 83(002:003) $400.00
28 Dic farmacia demo fde 830930pd3 $1,234.56
2 de 2
Solo de carácter informativo, no tiene validez como comprobante
`.trim().split("\n");

describe("envío de movimientos de Banamex", () => {
  test("se reconoce y no se confunde con un estado", () => {
    expect(isBanamexMovements(SAMPLE)).toBe(true);
    const any = parseAnyStatement(SAMPLE);
    expect(any.type).toBe("movements");
  });

  test("lee terminación, fechas y renglones", () => {
    const list = parseBanamexMovements(SAMPLE);
    expect(list.last4).toBe("123");
    expect(list.product).toBe("Explora");
    expect(list.periodEnd).toBe("2027-01-05");
    // Diciembre en una lista pedida en enero es del año anterior.
    expect(list.periodStart).toBe("2026-12-28");
    expect(list.lines).toHaveLength(7);
    expect(list.lines[0]).toMatchObject({ date: "2027-01-04", amount: 250, kind: "charge", merchant: "TIENDA UNO" });
    expect(list.lines[2]).toMatchObject({ amount: 5000, kind: "payment" });
    expect(list.lines[5]).toMatchObject({ kind: "installment-payment", installmentNumber: 2, installmentTotal: 3, merchant: "DEPORTES DEMO" });
    expect(list.lines[6]).toMatchObject({ date: "2026-12-28", amount: 1234.56, merchant: "FARMACIA DEMO" });
  });

  test("sin fecha de solicitud no se lee", () => {
    expect(() => parseBanamexMovements(SAMPLE.filter((l) => !l.startsWith("Solicitados")))).toThrow(StatementParseError);
  });

  test("limpia el RFC del comercio", () => {
    expect(cleanMovementMerchant("wal mart munoznwm 9709244w4")).toBe("WAL MART MUNOZNWM");
    expect(cleanMovementMerchant("spotifyrsm 160408csamx")).toBe("SPOTIFYRSM");
    expect(cleanMovementMerchant("netpay*opticanpa 08(002:003)")).toBe("NETPAY*OPTICANPA");
    expect(cleanMovementMerchant("su abono...gracias")).toBe("SU ABONO GRACIAS");
  });

  test("la tarjeta se busca por terminación", () => {
    expect(cardEndsWith("0123", "123")).toBe(true);
    expect(cardEndsWith("0123", "0123")).toBe(true);
    expect(cardEndsWith("0124", "123")).toBe(false);
    expect(cardEndsWith(null, "123")).toBe(false);
    expect(cardEndsWith("0123", "23")).toBe(false);
  });
});

describe("importar el envío de movimientos", () => {
  const list = parseBanamexMovements(SAMPLE);

  test("solo cargos; las mensualidades se omiten; los abonos van aparte", () => {
    const draft = buildMovementsDraft(list);
    expect(draft.expenses).toHaveLength(5);
    expect(draft.installments).toHaveLength(0);
    expect(draft.skippedLineCount).toBe(1);
    expect(draft.expenses.every((d) => d.importKey.length <= 100)).toBe(true);
  });

  test("dos cargos iguales el mismo día tienen claves distintas", () => {
    const keys = buildMovementsDraft(list).expenses.map((d) => d.importKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("una lista pedida después, con más movimientos, conserva las claves de los ya importados", () => {
    const later = [...SAMPLE];
    later.splice(4, 1, "Solicitados el 08/01/2027 a las 09:00", "07 Ene gasolinera demo gde 840301kfa $700.00");
    const before = buildMovementsDraft(list).expenses.map((d) => d.importKey);
    const after = buildMovementsDraft(parseBanamexMovements(later)).expenses.map((d) => d.importKey);
    expect(after).toHaveLength(before.length + 1);
    for (const key of before) expect(after).toContain(key);
  });

  test("al llegar el estado, los gastos de la lista salen como ya capturados", () => {
    // Gastos que dejó la lista en la tarjeta 7, y los cargos del estado con su propia clave.
    const existing = buildMovementsDraft(list).expenses.map((d, i) => ({ id: i + 1, amount: d.amount, date: d.date, cardId: 7 }));
    const fromStatement = [
      { importKey: "banamex:0123:2027-01-17:0", date: "2027-01-04", amount: 250 },
      { importKey: "banamex:0123:2027-01-17:1", date: "2027-01-02", amount: 80 },
      { importKey: "banamex:0123:2027-01-17:2", date: "2027-01-02", amount: 80 },
      { importKey: "banamex:0123:2027-01-17:3", date: "2027-01-10", amount: 99 },
    ] as never[];
    const matches = matchExistingExpenses(fromStatement, existing as never[], { id: 7 } as never);
    expect([...matches.keys()]).toEqual([
      "banamex:0123:2027-01-17:0",
      "banamex:0123:2027-01-17:1",
      "banamex:0123:2027-01-17:2",
    ]);
  });
});
