import type { Card, StatementSummary } from "../types";
import { shiftDays, shiftMonth } from "./expenses";

export interface CutoffPeriod {
  from: string;
  to: string; // inclusive
  source: "statement" | "cutoffDay";
  statement: StatementSummary | null;
}

const daysInMonth = (key: string): number => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m, 0).getDate();
};

const cutoffDate = (key: string, cutoffDay: number): string =>
  `${key}-${String(Math.min(cutoffDay, daysInMonth(key))).padStart(2, "0")}`;

// Periodo de corte de una tarjeta cuyo cierre cae en "month". Prefiere el estado de cuenta importado;
// si no hay, usa el día de corte configurado (ajustado a meses cortos).
export function cutoffPeriodFor(card: Card, month: string, statements: StatementSummary[]): CutoffPeriod | null {
  const statement = statements.find((s) => s.cardId === card.id && s.periodEnd.slice(0, 7) === month);
  if (statement) return { from: statement.periodStart, to: statement.periodEnd, source: "statement", statement };
  if (card.cutoffDay === null || card.cutoffDay === undefined) return null;
  const to = cutoffDate(month, card.cutoffDay);
  const from = shiftDays(cutoffDate(shiftMonth(month, -1), card.cutoffDay), 1);
  return { from, to, source: "cutoffDay", statement: null };
}
