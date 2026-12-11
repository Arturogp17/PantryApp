import { describe, expect, test } from "vitest";
import {
  annualRateAfterLabel,
  cleanMerchant,
  firstPaymentFromStatement,
  parseBanamexStatement,
  parseSpanishDate,
  valueNearLabel,
} from "./statements/banamex";
import { buildDebitDraft, buildImportDraft, debitDefaultChecked, matchExistingExpenses } from "./statements/import";
import { isBanamexDebit, parseBanamexDebit } from "./statements/banamexDebit";
import { parseBbvaStatement } from "./statements/bbva";
import { parseAnyStatement, parseStatement } from "./statements/parse";
import { suggestCategoryId } from "./statements/categorize";
import { piecesToLines } from "./statements/pdfText";
import { StatementParseError } from "./statements/types";
import type { ParsedStatement, StatementInstallment } from "./statements/types";

// Estado de ejemplo con datos inventados, con la misma estructura que uno de Banamex.
const SAMPLE = `
Estado de Cuenta Mensual
Tarjeta de Crédito EXPLORA BANAMEX
Tarjeta de Crédito EXPLORA BANAMEX Periodo: 17-oct-2026 al 18-nov-2026
Número de tarjeta 1234 5678 9012 3456 Fecha de corte: 18-nov-2026
Fecha límite de pago: 1 martes, 8-dic-2026
Pago para no generar intereses: 2 $2,000.00
Pago mínimo + compras y cargos diferidos a meses: 3 $900.00
Pago mínimo: 4 $600.00
Saldo cargos regulares: $ 2,000.00
Saldo cargos a meses: $ 600.00
Saldo deudor total: 11 $ 2,600.00
Límite de crédito: $ 20,000.00
Crédito disponible: $ 17,400.00
Crédito disponible para disposiciones $ 17,400.00
DESGLOSE DE MOVIMIENTOS14
COMPRAS Y CARGOS DIFERIDOS A MESES SIN INTERESES
Tarjeta titular: 12345678 90123456 NOMBRE DE PRUEBA
07-nov-2026 TIENDA UNO TUN 0803124V6MX $900.00 $600.00 $300.00 1 de 3 NA
COMPRAS Y CARGOS DIFERIDOS A MESES CON INTERESES
Tarjeta titular: 12345678 90123456 NOMBRE DE PRUEBA
18-nov-2026 PRESTAMO $5,000.00 $0.00 $10.00 $1.60 $400.00 12 de 12 45.00%
CARGOS, ABONOS Y COMPRAS REGULARES (NO A MESES)
Tarjeta titular: 12345678 90123456 NOMBRE DE PRUEBA
29-oct-2026 30-oct-2026 CAFE DEL CENTRO CCE 140618P37MX + $100.00
03-nov-2026 04-nov-2026 HEB SAN LUIS POTOSI SIH 9511279T7MX + $250.50
03-nov-2026 04-nov-2026 COSTCO GAS SLP CGA160215952MX + $1,000.00
07-nov-2026 09-nov-2026 TIENDA UNO 001 de 003 + $300.00
08-nov-2026 09-nov-2026 SU ABONO...GRACIAS - $500.00
18-nov-2026 18-nov-2026 INTERES GRAVABLE + $50.00
18-nov-2026 18-nov-2026 IVA POR INTERESES Y/O COMISIONES + $8.00
Tarjeta digital: 12345678 90000000 NOMBRE DE PRUEBA
25-oct-2026 26-oct-2026 SPOTIFY RSM 160408CSAMX + $100.00
Total cargos + $1,808.50
Total abonos - $500.00
`.split("\n");

const categories = [
  { id: 1, name: "Súper", parentId: null, color: "#111111", sortOrder: 0 },
  { id: 2, name: "Gasolina", parentId: null, color: "#222222", sortOrder: 1 },
  { id: 3, name: "Servicios", parentId: null, color: "#333333", sortOrder: 2 },
  { id: 4, name: "Suscripciones", parentId: 3, color: null, sortOrder: 0 },
  { id: 5, name: "Comida fuera", parentId: null, color: "#444444", sortOrder: 3 },
];

describe("estado de Banamex", () => {
  const statement = parseBanamexStatement(SAMPLE);

  test("lee el resumen", () => {
    expect(statement.last4).toBe("3456");
    expect(statement.periodStart).toBe("2026-10-17");
    expect(statement.periodEnd).toBe("2026-11-18");
    expect(statement.dueDate).toBe("2026-12-08");
    expect(statement.payToAvoidInterest).toBe(2000);
    expect(statement.minimumPayment).toBe(600);
    expect(statement.minimumPlusInstallments).toBe(900);
    expect(statement.totalBalance).toBe(2600);
    expect(statement.creditLimit).toBe(20000);
    expect(statement.availableCredit).toBe(17400);
  });

  test("clasifica los movimientos", () => {
    const kinds = statement.lines.map((l) => l.kind);
    expect(kinds.filter((k) => k === "charge")).toHaveLength(4);
    expect(kinds.filter((k) => k === "interest")).toHaveLength(2);
    expect(kinds.filter((k) => k === "installment-payment")).toHaveLength(1);
    expect(kinds.filter((k) => k === "payment")).toHaveLength(1);
    expect(statement.lines.at(-1)?.holder).toBe("digital");
  });

  test("lo leído suma lo que dice el estado", () => {
    expect(statement.readCharges).toBe(1808.5);
    expect(statement.readPayments).toBe(500);
    expect(statement.reconciles).toBe(true);
  });

  test("lee los planes a meses, con y sin intereses", () => {
    expect(statement.installments).toHaveLength(2);
    expect(statement.installments[0]).toMatchObject({
      merchant: "TIENDA UNO",
      originalAmount: 900,
      pendingBalance: 600,
      paymentNumber: 1,
      totalPayments: 3,
      withInterest: false,
    });
    expect(statement.installments[1].withInterest).toBe(true);
  });

  test("no guarda el número completo de la tarjeta", () => {
    expect(JSON.stringify(statement)).not.toContain("1234 5678");
    expect(JSON.stringify(statement)).not.toContain("1234567890123456");
  });

  test("un PDF que no es de Banamex se rechaza", () => {
    expect(() => parseBanamexStatement(["Hola", "esto no es un estado"])).toThrow(StatementParseError);
  });

  test("si falta un renglón, no cuadra", () => {
    const missing = SAMPLE.filter((l) => !l.includes("HEB SAN LUIS"));
    expect(parseBanamexStatement(missing).reconciles).toBe(false);
  });
});

describe("estado de Banamex: fechas y comercios", () => {
  test("fecha en español", () => {
    expect(parseSpanishDate("08-dic-2026")).toBe("2026-12-08");
    expect(parseSpanishDate("8-ene-2027")).toBe("2027-01-08");
    expect(parseSpanishDate("08-xyz-2026")).toBeNull();
  });

  test("limpia la clave de RFC y la ciudad", () => {
    expect(cleanMerchant("HEB SAN LUIS POTOSI    SIH 9511279T7MX")).toBe("HEB SAN LUIS POTOSI");
    expect(cleanMerchant("MISCELANEA EL TRIUNFO HEGD631208L71MX")).toBe("MISCELANEA EL TRIUNFO");
    expect(cleanMerchant("ABTS EL GUERO        SN LUIS POTOSMX")).toBe("ABTS EL GUERO");
    expect(cleanMerchant("NETPAY *OPTICA         001 de 003")).toBe("NETPAY *OPTICA");
  });

  test("primer pago de un plan según el avance al corte", () => {
    expect(firstPaymentFromStatement("2026-11-18", 1)).toBe("2026-11-18");
    expect(firstPaymentFromStatement("2026-11-18", 3)).toBe("2026-09-18");
    expect(firstPaymentFromStatement("2026-03-31", 2)).toBe("2026-02-28");
  });
});

describe("importar un estado", () => {
  const statement = parseBanamexStatement(SAMPLE);
  const draft = buildImportDraft(statement);

  test("propone los cargos y un solo gasto de intereses", () => {
    expect(draft.expenses).toHaveLength(5);
    const interest = draft.expenses.find((e) => e.isInterest);
    expect(interest?.amount).toBe(58);
    expect(interest?.date).toBe("2026-11-18");
  });

  test("las mensualidades y el abono no son gastos (el abono va como pago)", () => {
    expect(draft.expenses.some((e) => e.merchant.includes("TIENDA UNO"))).toBe(false);
    expect(draft.skippedLineCount).toBe(1);
  });

  test("importa el plan sin intereses y el plan con intereses en su última mensualidad", () => {
    expect(draft.installments).toHaveLength(2);
    expect(draft.installments[0]).toMatchObject({
      name: "TIENDA UNO",
      totalAmount: 900,
      months: 3,
      paidCount: 1,
      firstPaymentDate: "2026-11-18",
      monthlyPayment: null,
      interestRate: null,
    });
    expect(draft.installments[1]).toMatchObject({
      name: "PRESTAMO",
      totalAmount: 5000,
      months: 12,
      paidCount: 12,
      pendingBalance: 0,
      monthlyAmount: 400,
      monthlyPayment: 400,
      interestRate: 45,
    });
    expect(draft.skippedInstallments).toHaveLength(0);
  });

  test("descarta solo el plan de una sola mensualidad o el saldo en cero antes de la última", () => {
    const base = statement.installments[0];
    const plans: StatementInstallment[] = [
      { ...base, merchant: "UNA SOLA", totalPayments: 1, paymentNumber: 1, pendingBalance: 100 },
      { ...base, merchant: "CERO ANTES", totalPayments: 4, paymentNumber: 2, pendingBalance: 0 },
      { ...base, merchant: "ULTIMA CERO", totalPayments: 4, paymentNumber: 4, pendingBalance: 0 },
    ];
    const fake: ParsedStatement = { ...statement, installments: plans };
    const result = buildImportDraft(fake);
    expect(result.installments.map((p) => p.name)).toEqual(["ULTIMA CERO"]);
    expect(result.skippedInstallments.map((s) => s.name)).toEqual(["UNA SOLA", "CERO ANTES"]);
  });

  test("las claves de importación no se repiten", () => {
    const keys = draft.expenses.map((e) => e.importKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("marca como ya capturado un gasto con mismo monto, fecha cercana y tarjeta", () => {
    const existing = [
      { id: 10, amount: 250.5, date: "2026-11-02", cardId: 7 },
      { id: 11, amount: 100, date: "2026-10-29", cardId: 8 },
    ] as never[];
    const matches = matchExistingExpenses(draft.expenses, existing, { id: 7 } as never);
    expect(matches.size).toBe(1);
    expect([...matches.values()][0].id).toBe(10);
  });

  const mkDraft = (importKey: string, date: string) =>
    ({ importKey, date, amount: 500, merchant: "X", note: null, isInterest: false, line: null }) as never;

  test("con montos iguales elige el gasto más cercano en fecha", () => {
    const drafts = [mkDraft("a", "2026-11-01"), mkDraft("b", "2026-11-03")];
    const existing = [
      { id: 1, amount: 500, date: "2026-11-03", cardId: 7 },
      { id: 2, amount: 500, date: "2026-11-01", cardId: 7 },
    ] as never[];
    const m = matchExistingExpenses(drafts, existing, { id: 7 } as never);
    expect(m.get("a")?.id).toBe(2);
    expect(m.get("b")?.id).toBe(1);
  });

  test("dos borradores iguales el mismo día con un solo gasto existente: solo uno se marca", () => {
    const drafts = [mkDraft("a", "2026-11-01"), mkDraft("b", "2026-11-01")];
    const existing = [{ id: 1, amount: 500, date: "2026-11-01", cardId: 7 }] as never[];
    const m = matchExistingExpenses(drafts, existing, { id: 7 } as never);
    expect(m.size).toBe(1);
    expect(m.has("a")).toBe(true);
  });

  test("un gasto de otra tarjeta no se empareja", () => {
    const existing = [{ id: 1, amount: 500, date: "2026-11-01", cardId: 8 }] as never[];
    expect(matchExistingExpenses([mkDraft("a", "2026-11-01")], existing, { id: 7 } as never).size).toBe(0);
  });
});

describe("categoría sugerida", () => {
  test("por reglas de texto", () => {
    expect(suggestCategoryId("HEB SAN LUIS POTOSI", categories, new Map())).toBe(1);
    expect(suggestCategoryId("COSTCO GAS SLP", categories, new Map())).toBe(2);
    expect(suggestCategoryId("SPOTIFY", categories, new Map())).toBe(4);
    expect(suggestCategoryId("COMERCIO DESCONOCIDO", categories, new Map())).toBeNull();
  });

  test("lo capturado antes con el mismo comercio gana sobre las reglas", () => {
    const recent = new Map([["HEB SAN LUIS POTOSI", 5]]);
    expect(suggestCategoryId("HEB SAN LUIS POTOSI", categories, recent)).toBe(5);
  });

  test("si la categoría de la regla ya no existe, no propone", () => {
    expect(suggestCategoryId("HEB SAN LUIS POTOSI", [categories[1]], new Map())).toBeNull();
  });
});

describe("líneas de un PDF", () => {
  test("junta por altura y ordena de izquierda a derecha", () => {
    const lines = piecesToLines([
      { str: "17-oct-2026", x: 400, y: 701 },
      { str: "Periodo:", x: 300, y: 700 },
      { str: "Título", x: 10, y: 720 },
      { str: "  ", x: 50, y: 650 },
    ]);
    expect(lines).toEqual(["Título", "Periodo: 17-oct-2026"]);
  });

  test("une un trozo partido dentro de una palabra si el hueco es cero", () => {
    const lines = piecesToLines([
      { str: "Nú", x: 100, y: 500, width: 14 },
      { str: "mero de tarjeta:", x: 114, y: 500, width: 80 },
      { str: "4000111122223333", x: 200, y: 500, width: 110 },
    ]);
    expect(lines).toEqual(["Número de tarjeta: 4000111122223333"]);
  });

  test("pega un acento combinante descompuesto y deja la forma NFC", () => {
    const lines = piecesToLines([
      { str: "Nu", x: 100, y: 500, width: 12 },
      { str: "́mero", x: 115, y: 500, width: 30 },
    ]);
    expect(lines).toEqual(["Número"]);
    expect(lines[0].length).toBe(6);
  });

  test("sin ancho conocido, separa con espacio como antes", () => {
    const lines = piecesToLines([
      { str: "Nú", x: 100, y: 500 },
      { str: "mero", x: 114, y: 500 },
    ]);
    expect(lines).toEqual(["Nú mero"]);
  });
});

// Estado de ejemplo con datos inventados, con la estructura de uno de BBVA.
const BBVA_SAMPLE = `
BBVA MEXICO, S.A., INSTITUCION DE BANCA MULTIPLE
TU PAGO REQUERIDO ESTE PERIODO
Periodo: 02-oct-2026 al 01-nov-2026
Fecha límite de pago:1 lunes, 23-nov-2026
TARJETA AZUL BBVA (CLASICA) Pago para no generar intereses:2 $1,000.00
Número de tarjeta: 4000111122223333
Pago mínimo + compras y cargo diferidos a meses:3 $700.00
Pago mínimo:4 $200.00
Saldo cargos regulares: $1,000.00
Saldo cargo a meses: $1,200.00
Saldo deudor total:11 $2,200.00
Límite de crédito: $50,000.00
Crédito disponible: $47,800.00
DESGLOSE DE MOVIMIENTOS
COMPRAS Y CARGOS DIFERIDOS A MESES SIN INTERESES Tarjeta titular: XXXXXXXXXXXX3333
31-ago-2026 TIENDA A MESES ; Tarjeta Digital ***1020 $1,500.00 $500.00 $500.00 2 de 3 0.00%
CARGOS,COMPRAS Y ABONOS REGULARES(NO A MESES) Tarjeta titular: XXXXXXXXXXXX3333
06-oct-2026 07-oct-2026 TOTAL PLAY CR + $500.00
09-oct-2026 12-oct-2026 MERPAGO*TIENDA ; Tarjeta Digital ***1020 + $500.00
17-oct-2026 19-oct-2026 BMOVIL.PAGO TDC - $300.00
IVA :$ 0.00 Interes: $ 0.00 Comisiones:$0.00 Capital:$300.00
27-oct-2026 28-oct-2026 TIENDA B A MESES A 06 MESES S/I ; Tarjeta Digital ***1020 + $600.00
01-nov-2026 03-nov-2026 02 DE 03 TIENDA A MESES ; Tarjeta Digital ***1020 + $500.00
Total cargos $2,100.00
Total abonos -$300.00
`.split("\n");

describe("estado de BBVA", () => {
  const s = parseBbvaStatement(BBVA_SAMPLE);

  test("lee el resumen", () => {
    expect(s.bank).toBe("bbva");
    expect(s.last4).toBe("3333");
    expect(s.periodEnd).toBe("2026-11-01");
    expect(s.dueDate).toBe("2026-11-23");
    expect(s.payToAvoidInterest).toBe(1000);
    expect(s.minimumPayment).toBe(200);
    expect(s.installmentBalance).toBe(1200);
    expect(s.creditLimit).toBe(50000);
  });

  test("la compra original y las mensualidades no son gastos", () => {
    const draft = buildImportDraft(s);
    expect(draft.expenses.map((e) => e.merchant)).toEqual(["TOTAL PLAY CR", "TIENDA"]);
    expect(s.lines.filter((l) => l.kind === "installment-payment")).toHaveLength(2);
  });

  test("cuadra con los totales y trae el plan", () => {
    expect(s.reconciles).toBe(true);
    expect(s.installments).toHaveLength(1);
    expect(buildImportDraft(s).installments[0].months).toBe(3);
  });

  test("parseStatement elige el lector por banco", () => {
    expect(parseStatement(BBVA_SAMPLE).bank).toBe("bbva");
    expect(parseStatement(SAMPLE).bank).toBe("banamex");
    expect(() => parseStatement(["hola"])).toThrow(StatementParseError);
  });

  test("lee la tasa anual de la línea con Sin IVA", () => {
    const withRate = parseBbvaStatement([
      ...BBVA_SAMPLE,
      "CAT:10 TASA DE INTERES ANUAL VARIABLE",
      "1.3% Sin IVA 50.82%",
    ]);
    expect(withRate.annualRate).toBe(50.82);
    expect(s.annualRate).toBeNull();
  });
});

describe("estado de BBVA sin la línea 'Número de tarjeta'", () => {
  // Cambia la línea del número completo y las marcas de la sección de movimientos por otra etiqueta.
  const conEtiqueta = (linea: string) =>
    BBVA_SAMPLE.map((l) => l.replace("Número de tarjeta: 4000111122223333", linea).replace("Tarjeta titular: XXXXXXXXXXXX3333", linea));

  test("toma los últimos 4 dígitos de 'Tarjeta titular'", () => {
    expect(parseBbvaStatement(conEtiqueta("Tarjeta titular: XXXXXXXXXXXX5947")).last4).toBe("5947");
  });

  test("toma los últimos 4 dígitos de 'Número de cuenta'", () => {
    expect(parseBbvaStatement(conEtiqueta("Número de cuenta: XXXXXX5947")).last4).toBe("5947");
  });

  test("si no hay ninguna etiqueta, sigue dando el error", () => {
    expect(() => parseBbvaStatement(conEtiqueta(""))).toThrow(StatementParseError);
  });
});

describe("tasa anual de interés", () => {
  test("toma el último porcentaje de la línea que sigue a la etiqueta", () => {
    expect(
      annualRateAfterLabel([
        "CAT:10 TASA DE INTERES ANUAL",
        "ORDINARIA VARIABLE",
        "PAGO PARA NO GENERAR",
        "INTERESES 2 71.5% Sin IVA 55.52%",
      ])
    ).toBe(55.52);
  });

  test("sin etiqueta o sin línea con Sin IVA es nulo", () => {
    expect(annualRateAfterLabel(["Pago mínimo: $600.00", "37.10%"])).toBeNull();
    expect(annualRateAfterLabel(["TASA DE INTERES ANUAL", "12.00%"])).toBeNull();
  });

  test("Banamex lee la tasa del estado de ejemplo", () => {
    const withRate = parseBanamexStatement([
      ...SAMPLE,
      "TASA DE INTERES ANUAL",
      "ORDINARIA VARIABLE",
      "INTERESES 2 71.5% Sin IVA 55.52%",
    ]);
    expect(withRate.annualRate).toBe(55.52);
    expect(parseBanamexStatement(SAMPLE).annualRate).toBeNull();
  });
});

describe("tasa anual con el orden de líneas de pdf.js", () => {
  test("encuentra la tasa aunque haya otras líneas entre la etiqueta y el valor", () => {
    const lines = [
      "Pagos y abonos - $1,000.00 TASA DE INTERES ANUAL CAT: 10",
      "ORDINARIA VARIABLE",
      "PAGO PARA NO GENERAR",
      "= $2,000.00",
      "INTERESES 2 71.5% Sin IVA 55.52%",
    ];
    expect(annualRateAfterLabel(lines)).toBe(55.52);
  });
});

// Estado de débito con datos inventados: varias páginas, un movimiento cruzado por encabezados,
// un renglón sin monto y el cambio de año dic-ene.
const SAMPLE_DEBIT = `
Estado de Cuenta
Cuenta Priority
Fecha de corte¹ 31 de enero de 2027
Período Del 1 de diciembre del 2026 al 31 de enero del 2027
Número de Tarjeta de Débito 5200 1111 2222 3333
Resumen Cuenta Priority En Pesos Moneda Nacional
Saldo anterior 1,000.00
Depósitos 5,000.00
Retiros en efectivo 700.00
Otros cargos 1,780.00
Saldo al corte 3,520.00
Saldo     Depósitos $900.00    $0.00    Saldo
Detalle de Operaciones En pesos Moneda Nacional
FECHA CONCEPTO RETIROS DEPÓSITOS SALDO
01 DIC SALDO ANTERIOR 1,000.00
02 DIC TIENDA EJEMPLO CENTRO
EJM010101AB1
20261202 9000/0001 150.00 850.00
03 DIC DIS.EFE.BANAMEX CENTRO
7543006627548 ATM
EAS TRAN 700.00 150.00
04 DIC DEPOSITO NOMINA EJEMPLO SA
NOM010101AB2
20261204 9000/0002 5,000.00 5,150.00
05 DIC PAGO A TERCEROS REF.
0326120500617014 EJEMPLO PEREZ AL BENEF
000999.B61EJEMPLO.AR.1031.01
Página 2 de 3
Estado de Cuenta
EJEMPLO PEREZ Cuenta Priority
Suc. 1111 Centro, SLP
Av. Ejemplo 100. Local 4
Detalle de Operaciones En pesos Moneda Nacional
FECHA CONCEPTO RETIROS DEPÓSITOS SALDO
MARIA LOPEZ,RUIZ SU REF.0000617014 EJEMPLO PEREZ
00005204165852391790 1,200.00 3,950.00
06 DIC EXENCION COBRO COMISION
PENALIZACION POR NO MANTENER
EL SALDO PROMEDIO MINIMO
IMPORTE A EXENTAR $ 500.00 3,950.00
07 DIC COMISION POR MANEJO DE CUENTA 50.00 3,900.00
08 ENE PAGO INTERBANCARIO A STP AL BENEF. EJEMPLO,PEREZ/LUNA
(DATO NO VERIFICADO POR ESTA INSTITUCION) CTA.BENEFICIARIO 646180224403863467 CLAVE
RASTREO 085901291584328261 REF. 0091026 Transferencia interbancaria MISMO DIA 300.00 3,600.00
10 ENE TIENDA EJEMPLO SUR
EJS020202CD3
20260110 9000/0003 80.00 3,520.00
`.split("\n");

describe("estado de débito de Banamex", () => {
  const debit = parseBanamexDebit(SAMPLE_DEBIT);

  test("lee el resumen", () => {
    expect(debit.last4).toBe("3333");
    expect(debit.periodStart).toBe("2026-12-01");
    expect(debit.periodEnd).toBe("2027-01-31");
    expect(debit.openingBalance).toBe(1000);
    expect(debit.closingBalance).toBe(3520);
    expect(debit.printedOut).toBe(2480);
    expect(debit.printedIn).toBe(5000);
  });

  test("el monto sale del cambio de saldo, con su dirección y tipo", () => {
    expect(debit.movements.map((m) => m.kind)).toEqual(["purchase", "cash", "deposit", "transfer", "fee", "transfer", "purchase"]);
    expect(debit.movements.map((m) => m.direction)).toEqual(["out", "out", "in", "out", "out", "out", "out"]);
    expect(debit.movements.map((m) => m.amount)).toEqual([150, 700, 5000, 1200, 50, 300, 80]);
  });

  test("comercios: compra, retiro, transferencia con beneficiario y comisión", () => {
    expect(debit.movements.map((m) => m.merchant)).toEqual([
      "TIENDA EJEMPLO CENTRO",
      "Retiro en cajero",
      "DEPOSITO NOMINA EJEMPLO SA",
      "Transferencia a MARIA LOPEZ RUIZ",
      "COMISION POR MANEJO DE CUENTA",
      "Transferencia a EJEMPLO PEREZ LUNA",
      "TIENDA EJEMPLO SUR",
    ]);
  });

  test("los encabezados de página no entran a la descripción", () => {
    for (const m of debit.movements) {
      expect(m.rawDescription).not.toContain("Página");
      expect(m.rawDescription).not.toContain("Cuenta Priority");
      expect(m.rawDescription).not.toContain("B61");
      expect(m.rawDescription).not.toContain("Av. Ejemplo");
    }
    expect(debit.movements[3].rawDescription).toContain("MARIA LOPEZ,RUIZ");
  });

  test("el renglón que solo trae saldo no es un movimiento", () => {
    expect(debit.movements.some((m) => m.rawDescription.includes("EXENCION"))).toBe(false);
  });

  test("cambio de año: diciembre es 2026 y enero es 2027", () => {
    expect(debit.movements[0].date).toBe("2026-12-02");
    expect(debit.movements.at(-1)?.date).toBe("2027-01-10");
  });

  test("lo leído cuadra con lo impreso", () => {
    expect(debit.readOut).toBe(2480);
    expect(debit.readIn).toBe(5000);
    expect(debit.reconciles).toBe(true);
  });

  test("si falta un movimiento, no cuadra", () => {
    const missing = SAMPLE_DEBIT.filter((l) => !l.includes("TIENDA EJEMPLO SUR"));
    expect(parseBanamexDebit(missing).reconciles).toBe(false);
  });

  test("no guarda el número completo de la tarjeta", () => {
    expect(JSON.stringify(debit)).not.toContain("5200 1111");
    expect(JSON.stringify(debit)).not.toContain("1111222233");
  });

  test("un PDF que no es de débito se rechaza", () => {
    expect(() => parseBanamexDebit(["Hola", "esto no es un estado"])).toThrow(StatementParseError);
  });

  test("distingue débito de crédito", () => {
    expect(isBanamexDebit(SAMPLE_DEBIT)).toBe(true);
    expect(isBanamexDebit(SAMPLE)).toBe(false);
  });

  test("parseAnyStatement elige débito antes que crédito", () => {
    expect(parseAnyStatement(SAMPLE_DEBIT).type).toBe("debit");
    expect(parseAnyStatement(SAMPLE).type).toBe("credit");
  });
});

describe("importar un estado de débito", () => {
  const debit = parseBanamexDebit(SAMPLE_DEBIT);
  const drafts = buildDebitDraft(debit);

  test("una entrada por cada movimiento de salida, sin depósitos", () => {
    expect(drafts.map((d) => d.amount)).toEqual([150, 700, 1200, 50, 300, 80]);
    expect(drafts.some((d) => d.amount === 5000)).toBe(false);
  });

  test("claves de importación con el índice entre las salidas", () => {
    expect(drafts[0].importKey).toBe("banamex-debito:3333:2027-01-31:0");
    expect(drafts[4].importKey).toBe("banamex-debito:3333:2027-01-31:4");
    expect(new Set(drafts.map((d) => d.importKey)).size).toBe(drafts.length);
  });

  test("marcado por defecto solo para compras y comisiones", () => {
    expect(debit.movements.map(debitDefaultChecked)).toEqual([true, false, false, false, true, false, true]);
  });
});

const MONEY_RE = /\$\s*([\d,]+\.\d{2})/;

describe("valueNearLabel", () => {
  test("toma primero el valor de la misma línea", () => {
    expect(valueNearLabel(["Pago mínimo:4 $200.00", "$300.00"], /Pago m[íi]nimo:/, MONEY_RE)?.[1]).toBe("200.00");
  });

  test("prueba i-1 antes que i+1", () => {
    expect(valueNearLabel(["$100.00", "Etiqueta de prueba:", "$200.00"], /Etiqueta de prueba:/, MONEY_RE)?.[1]).toBe("100.00");
  });

  test("respeta la ventana de líneas", () => {
    const lines = ["Etiqueta de prueba:", "texto", "otro", "$5.00"];
    expect(valueNearLabel(lines, /Etiqueta de prueba:/, MONEY_RE)).toBeNull();
    expect(valueNearLabel(lines, /Etiqueta de prueba:/, MONEY_RE, 3)?.[1]).toBe("5.00");
  });

  test("en una línea vecina toma el monto más a la derecha", () => {
    expect(valueNearLabel(["$10.00   $20.00", "Etiqueta de prueba:"], /Etiqueta de prueba:/, MONEY_RE)?.[1]).toBe("20.00");
  });

  test("una línea vecina con otra etiqueta del resumen no aporta valor", () => {
    expect(valueNearLabel(["Pago mínimo:4", "Saldo deudor total:11 $2,200.00"], /Pago m[íi]nimo:/, MONEY_RE)).toBeNull();
  });

  test("el texto de la misma línea se corta en la siguiente etiqueta", () => {
    const line = ["Límite de crédito: Crédito disponible: $47,800.00"];
    expect(valueNearLabel(line, /L[íi]mite de cr[ée]dito:/, MONEY_RE)).toBeNull();
    expect(valueNearLabel(line, /Cr[ée]dito disponible:/, MONEY_RE)?.[1]).toBe("47,800.00");
  });

  test("una etiqueta en mayúsculas sin acentos coincide con la línea acentuada", () => {
    const m = valueNearLabel(["NÚMERO DE TARJETA: 4000 1111 2222 3333"], /NUMERO DE TARJETA:?/, /(\d{4})\s*$/);
    expect(m?.[1]).toBe("3333");
  });
});

// Estado de BBVA con las líneas partidas como las deja pdf.js: la fecha, el monto o la etiqueta caen en otra línea.
describe("estado de BBVA con valores en líneas distintas a su etiqueta", () => {
  test("la fecha límite va en la línea anterior a la etiqueta", () => {
    const lines = BBVA_SAMPLE.flatMap((l) =>
      l.startsWith("Fecha límite de pago:") ? ["lunes, 23-nov-2026", "Fecha límite de pago:1"] : [l]
    );
    expect(parseBbvaStatement(lines).dueDate).toBe("2026-11-23");
  });

  test("el monto va en la línea siguiente a su etiqueta", () => {
    const lines = BBVA_SAMPLE.flatMap((l) =>
      l.includes("Pago para no generar intereses:2 $1,000.00")
        ? ["TARJETA AZUL BBVA (CLASICA)", "Pago para no generar intereses:2", "$1,000.00"]
        : [l]
    );
    expect(parseBbvaStatement(lines).payToAvoidInterest).toBe(1000);
  });

  test("el periodo va en la línea siguiente a su etiqueta", () => {
    const lines = BBVA_SAMPLE.flatMap((l) =>
      l.startsWith("Periodo:") ? ["Periodo:", "02-oct-2026 al 01-nov-2026"] : [l]
    );
    expect(parseBbvaStatement(lines).periodEnd).toBe("2026-11-01");
  });

  test("no toma el monto de una etiqueta vecina (pago mínimo + compras, saldo cargos regulares)", () => {
    const lines = BBVA_SAMPLE.map((l) => (l === "Pago mínimo:4 $200.00" ? "Pago mínimo:4" : l));
    expect(() => parseBbvaStatement(lines)).toThrow(StatementParseError);
  });
});
