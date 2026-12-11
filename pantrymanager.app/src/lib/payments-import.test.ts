import { describe, expect, test } from "vitest";
import { buildPaymentDrafts, matchManualPayment } from "./statements/import";
import type { PaymentDraft } from "./statements/import";
import type { StatementLine } from "./statements/types";
import type { CardPayment } from "../types";

const line = (date: string, amount: number, description: string): StatementLine => ({
  date,
  postedDate: null,
  rawDescription: description,
  merchant: description,
  amount,
  kind: "payment",
  installmentNumber: null,
  installmentTotal: null,
  holder: null,
});

const pay = (id: number, date: string, amount: number, imported = false): CardPayment => ({
  id,
  cardId: 1,
  date,
  amount,
  note: null,
  createdAt: `${date}T10:00:00Z`,
  imported,
});

const draft = (date: string, amount: number): PaymentDraft => ({ importKey: "k", date, amount, description: "", selected: true });

describe("borradores de pagos", () => {
  test("la clave no depende del orden de los renglones", () => {
    const a = line("2026-12-03", 5000, "SU PAGO GRACIAS");
    const b = line("2026-12-05", 1200.5, "PAGO RECIBIDO");
    const k1 = buildPaymentDrafts("1234", [a, b]).map((d) => d.importKey).sort();
    const k2 = buildPaymentDrafts("1234", [b, a]).map((d) => d.importKey).sort();
    expect(k1).toEqual(k2);
    expect(k1[0]).toBe("pago:1234:2026-12-03:5000.00:0");
  });

  test("dos pagos iguales el mismo día llevan índice distinto", () => {
    const drafts = buildPaymentDrafts("1234", [line("2026-12-03", 100, "SU PAGO GRACIAS"), line("2026-12-03", 100, "SU PAGO GRACIAS")]);
    expect(drafts.map((d) => d.importKey)).toEqual(["pago:1234:2026-12-03:100.00:0", "pago:1234:2026-12-03:100.00:1"]);
  });

  test("las devoluciones vienen desmarcadas y los pagos marcados", () => {
    const drafts = buildPaymentDrafts("1234", [
      line("2026-12-03", 100, "BONIFICACION COMPRA"),
      line("2026-12-03", 200, "DEVOLUCION TIENDA"),
      line("2026-12-04", 300, "PAGO SPEI"),
      line("2026-12-05", 400, "su abono...gracias"),
    ]);
    expect(drafts.map((d) => d.selected)).toEqual([false, false, true, true]);
  });

  test("ignora lo que no es abono", () => {
    const charge = { ...line("2026-12-03", 100, "TIENDA"), kind: "charge" as const };
    expect(buildPaymentDrafts("1234", [charge])).toHaveLength(0);
  });
});

describe("coincidencia con pagos manuales", () => {
  test("elige el más cercano dentro de 20 días", () => {
    const existing = [pay(1, "2026-11-20", 500), pay(2, "2026-12-08", 500), pay(3, "2026-12-02", 500)];
    expect(matchManualPayment(draft("2026-12-10", 500), existing, new Set())?.id).toBe(2);
  });

  test("ignora importados, usados, de otro monto y fuera de 20 días", () => {
    const existing = [pay(1, "2026-12-10", 500, true), pay(2, "2026-12-10", 501), pay(3, "2026-11-10", 500), pay(4, "2026-12-09", 500)];
    expect(matchManualPayment(draft("2026-12-10", 500), existing, new Set([4]))).toBeNull();
    expect(matchManualPayment(draft("2026-12-10", 500), existing, new Set())?.id).toBe(4);
  });

  test("a igual distancia gana el de menor id", () => {
    const existing = [pay(9, "2026-12-12", 500), pay(5, "2026-12-08", 500)];
    expect(matchManualPayment(draft("2026-12-10", 500), existing, new Set())?.id).toBe(5);
  });
});
