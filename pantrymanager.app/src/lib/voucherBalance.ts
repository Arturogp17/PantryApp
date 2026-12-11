import type { Card, IncomeSource } from "../types";
import { expandIncomes } from "./finance";
import { shiftDays } from "./expenses";
import { roundMoney } from "./money";

export interface VoucherBalanceEstimate {
  balance: number;
  asOf: string;
  deposits: number;
  spent: number;
}

// Saldo capturado − compras desde esa fecha + depósitos de los ingresos ligados a la tarjeta en (asOf, hoy].
// El día de la captura no cuenta: el saldo ya lo incluye.
export function estimateVoucherBalance(card: Card, sources: IncomeSource[], today: string): VoucherBalanceEstimate | null {
  if (card.balance === null || card.balanceAsOf === null) return null;

  const spent = card.spentSinceBalance ?? 0;
  const from = shiftDays(card.balanceAsOf, 1);
  const deposits =
    from > today
      ? 0
      : expandIncomes(
          sources.filter((s) => s.cardId === card.id),
          from,
          today
        ).reduce((sum, i) => sum + i.amount, 0);

  return {
    balance: roundMoney(card.balance - spent + deposits),
    asOf: card.balanceAsOf,
    deposits: roundMoney(deposits),
    spent: roundMoney(spent),
  };
}
