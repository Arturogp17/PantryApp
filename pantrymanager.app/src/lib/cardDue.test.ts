import { describe, expect, test } from "vitest";
import { cardPaymentStatus } from "./cardDue";

const st = { dueDate: "2026-12-08", payToAvoidInterest: 1000, minimumPayment: 200 };

describe("cardPaymentStatus", () => {
  test("sin pagos y vencida", () => {
    expect(cardPaymentStatus(st, 0, "2026-12-11")).toMatchObject({
      state: "unpaid", remaining: 1000, daysLeft: -3, overdue: true, minimumCovered: false,
    });
  });

  test("pago parcial antes del vencimiento", () => {
    expect(cardPaymentStatus(st, 300, "2026-12-01")).toMatchObject({
      state: "partial", remaining: 700, daysLeft: 7, overdue: false, minimumCovered: true,
    });
  });

  test("pago parcial vencido con mínimo cubierto", () => {
    expect(cardPaymentStatus(st, 250, "2026-12-11")).toMatchObject({ state: "partial", overdue: true, minimumCovered: true });
  });

  test("pago parcial vencido sin mínimo cubierto", () => {
    expect(cardPaymentStatus(st, 100, "2026-12-11")).toMatchObject({ state: "partial", overdue: true, minimumCovered: false });
  });

  test("pagada del todo después del vencimiento no está vencida", () => {
    expect(cardPaymentStatus(st, 1000, "2026-12-11")).toMatchObject({ state: "paid", remaining: 0, overdue: false });
  });

  test("pago de más", () => {
    expect(cardPaymentStatus(st, 1200, "2026-12-05")).toMatchObject({ state: "paid", remaining: 0, overdue: false });
  });

  test("sin monto para no generar intereses cuenta como pagada", () => {
    expect(cardPaymentStatus({ ...st, payToAvoidInterest: 0, minimumPayment: 0 }, 0, "2026-12-11")).toMatchObject({
      state: "paid", remaining: 0, overdue: false,
    });
  });

  test("redondea lo que falta a centavos", () => {
    expect(cardPaymentStatus({ ...st, payToAvoidInterest: 0.3 }, 0.1, "2026-12-01").remaining).toBe(0.2);
  });

  test("siguiente vencimiento estimado", () => {
    expect(cardPaymentStatus(st, 0, "2026-12-11").nextDueEstimate).toBe("2027-01-08");
    expect(cardPaymentStatus({ ...st, dueDate: "2026-01-31" }, 0, "2026-01-01").nextDueEstimate).toBe("2026-02-28");
  });
});
