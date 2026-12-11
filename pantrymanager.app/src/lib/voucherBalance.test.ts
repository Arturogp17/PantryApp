import { describe, expect, test } from "vitest";
import type { Card, IncomeSource } from "../types";
import { estimateVoucherBalance } from "./voucherBalance";

const card = (o: Partial<Card> = {}): Card => ({
  id: 7,
  name: "Vales",
  bank: "Edenred",
  kind: "voucher",
  last4: null,
  color: "#2C7A5B",
  cutoffDay: null,
  dueDay: null,
  annualRate: null,
  isActive: true,
  balance: 1000,
  balanceAsOf: "2026-12-01",
  spentSinceBalance: 0,
  ...o,
});

const once = (date: string, o: Partial<IncomeSource> = {}): IncomeSource => ({
  id: 1,
  name: "Vales",
  amount: 500,
  kind: "once",
  day1: null,
  day2: null,
  date,
  cardId: 7,
  isActive: true,
  ...o,
});

describe("estimateVoucherBalance", () => {
  test("sin saldo capturado devuelve null", () => {
    expect(estimateVoucherBalance(card({ balance: null, balanceAsOf: null }), [], "2026-12-10")).toBeNull();
  });

  test("resta lo gastado desde la captura", () => {
    const r = estimateVoucherBalance(card({ spentSinceBalance: 250.5 }), [], "2026-12-10");
    expect(r).toEqual({ balance: 749.5, asOf: "2026-12-01", deposits: 0, spent: 250.5 });
  });

  test("el depósito del día de la captura no cuenta, el posterior sí", () => {
    expect(estimateVoucherBalance(card(), [once("2026-12-01")], "2026-12-10")?.balance).toBe(1000);
    const r = estimateVoucherBalance(card(), [once("2026-12-02")], "2026-12-10");
    expect(r?.balance).toBe(1500);
    expect(r?.deposits).toBe(500);
  });

  test("un depósito posterior a hoy no cuenta", () => {
    expect(estimateVoucherBalance(card(), [once("2026-12-11")], "2026-12-10")?.balance).toBe(1000);
  });

  test("ignora fuentes inactivas y de otra tarjeta", () => {
    const r = estimateVoucherBalance(card(), [once("2026-12-05", { isActive: false }), once("2026-12-05", { cardId: 8 })], "2026-12-10");
    expect(r?.balance).toBe(1000);
  });
});
