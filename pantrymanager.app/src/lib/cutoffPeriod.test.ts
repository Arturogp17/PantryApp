import { describe, expect, test } from "vitest";
import type { Card, StatementSummary } from "../types";
import { cutoffPeriodFor } from "./cutoffPeriod";

const card = (o: Partial<Card> = {}): Card => ({
  id: 1,
  name: "Banamex Costco",
  bank: "Banamex",
  kind: "credit",
  last4: "2191",
  color: "#2F6E94",
  cutoffDay: 4,
  dueDay: 24,
  annualRate: null,
  isActive: true,
  balance: null,
  balanceAsOf: null,
  spentSinceBalance: null,
  ...o,
});

const statement = (o: Partial<StatementSummary> = {}): StatementSummary => ({
  cardId: 1,
  periodStart: "2026-11-05",
  periodEnd: "2026-12-04",
  dueDate: "2026-12-24",
  payToAvoidInterest: 5000,
  minimumPayment: 300,
  minimumPlusInstallments: null,
  totalBalance: null,
  regularBalance: null,
  installmentBalance: null,
  creditLimit: null,
  availableCredit: null,
  annualRate: null,
  importedAt: "2026-12-05",
  ...o,
});

describe("cutoffPeriodFor", () => {
  test("usa el estado de cuenta cuyo cierre cae en el mes", () => {
    const p = cutoffPeriodFor(card(), "2026-12", [statement()]);
    expect(p).toMatchObject({ from: "2026-11-05", to: "2026-12-04", source: "statement" });
    expect(p?.statement?.payToAvoidInterest).toBe(5000);
  });

  test("ignora estados de otra tarjeta o de otro mes", () => {
    const p = cutoffPeriodFor(card(), "2026-12", [statement({ cardId: 2 }), statement({ periodEnd: "2026-11-04", periodStart: "2026-10-05" })]);
    expect(p?.source).toBe("cutoffDay");
  });

  test("sin estado usa el día de corte", () => {
    expect(cutoffPeriodFor(card(), "2026-12", [])).toEqual({ from: "2026-11-05", to: "2026-12-04", source: "cutoffDay", statement: null });
  });

  test("corte 31 en un mes de 30 días", () => {
    const p = cutoffPeriodFor(card({ cutoffDay: 31 }), "2026-11", []);
    expect(p).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
  });

  test("corte 30 y 31 en febrero", () => {
    expect(cutoffPeriodFor(card({ cutoffDay: 30 }), "2026-02", [])).toMatchObject({ from: "2026-01-31", to: "2026-02-28" });
    expect(cutoffPeriodFor(card({ cutoffDay: 31 }), "2028-02", [])).toMatchObject({ from: "2028-02-01", to: "2028-02-29" });
    expect(cutoffPeriodFor(card({ cutoffDay: 31 }), "2026-03", [])).toMatchObject({ from: "2026-03-01", to: "2026-03-31" });
  });

  test("cruza el año en enero", () => {
    expect(cutoffPeriodFor(card({ cutoffDay: 4 }), "2027-01", [])).toMatchObject({ from: "2026-12-05", to: "2027-01-04" });
  });

  test("sin día de corte ni estado devuelve null", () => {
    expect(cutoffPeriodFor(card({ cutoffDay: null }), "2026-12", [])).toBeNull();
  });
});
