import { roundMoney } from "./money";

export interface CardStatementDue {
  dueDate: string; // "YYYY-MM-DD"
  payToAvoidInterest: number;
  minimumPayment: number;
}

export interface CardPaymentStatus {
  state: "paid" | "partial" | "unpaid";
  paid: number;
  remaining: number;
  daysLeft: number; // positivo si falta, 0 si es hoy, negativo si ya venció
  overdue: boolean;
  minimumCovered: boolean;
  nextDueEstimate: string;
}

const pad = (n: number): string => String(n).padStart(2, "0");
const utc = (iso: string): number => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

// Mismo día del mes siguiente; si el mes siguiente es más corto, cae en su último día.
export function nextMonthSameDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const t = new Date(Date.UTC(y, m, Math.min(d, lastDay)));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

// Estado del pago de un estado de cuenta según lo pagado desde su corte. Aritmética de fechas con texto, en UTC.
export function cardPaymentStatus(statement: CardStatementDue, paid: number, today: string): CardPaymentStatus {
  const remaining = roundMoney(Math.max(0, statement.payToAvoidInterest - paid));
  const state: CardPaymentStatus["state"] = remaining <= 0 ? "paid" : paid > 0 ? "partial" : "unpaid";
  return {
    state,
    paid,
    remaining,
    daysLeft: Math.round((utc(statement.dueDate) - utc(today)) / 86400000),
    overdue: today > statement.dueDate && state !== "paid",
    minimumCovered: paid >= statement.minimumPayment,
    nextDueEstimate: nextMonthSameDay(statement.dueDate),
  };
}
