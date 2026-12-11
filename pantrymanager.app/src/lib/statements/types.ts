// Resultado de leer un estado de cuenta. Todo se calcula en el navegador: el PDF no sale del teléfono.
export type StatementBank = "banamex" | "bbva";

// charge: compra o cargo normal. payment: abono a la tarjeta. interest: intereses, comisiones e IVA.
// installment-payment: mensualidad de un plan a meses (ya está en el plan, no es un gasto nuevo).
export type StatementLineKind = "charge" | "payment" | "interest" | "installment-payment";

export interface StatementLine {
  // Fecha de la operación, "2026-11-07".
  date: string;
  // Fecha en que se cargó a la tarjeta, si el estado la trae.
  postedDate: string | null;
  // Texto tal como viene en el estado.
  rawDescription: string;
  // Comercio sin claves de RFC ni números de plan.
  merchant: string;
  amount: number;
  kind: StatementLineKind;
  // Solo en mensualidades: "1 de 3".
  installmentNumber: number | null;
  installmentTotal: number | null;
  // "titular" o "digital" (tarjeta digital o Apple Pay). Null si el estado no distingue.
  holder: "titular" | "digital" | null;
}

export interface StatementInstallment {
  // Fecha del cargo de la mensualidad en este estado.
  date: string;
  merchant: string;
  originalAmount: number;
  pendingBalance: number;
  requiredPayment: number;
  paymentNumber: number;
  totalPayments: number;
  // Plan con intereses (por ejemplo un plan personal). La app solo maneja meses sin intereses.
  withInterest: boolean;
  interestRate: number | null;
}

export interface ParsedStatement {
  bank: StatementBank;
  // Solo los últimos 4 dígitos; el número completo no se conserva.
  last4: string;
  periodStart: string;
  // La fecha de corte es el último día del periodo.
  periodEnd: string;
  dueDate: string;
  payToAvoidInterest: number;
  minimumPayment: number;
  minimumPlusInstallments: number | null;
  totalBalance: number | null;
  regularBalance: number | null;
  installmentBalance: number | null;
  creditLimit: number | null;
  availableCredit: number | null;
  // Tasa de interés ordinaria anual, en porcentaje (50.82). Null si el estado no la trae.
  annualRate: number | null;
  installments: StatementInstallment[];
  lines: StatementLine[];
  // Totales impresos en el estado, para comprobar que se leyó todo.
  printedCharges: number | null;
  printedPayments: number | null;
  readCharges: number;
  readPayments: number;
  // true si lo leído suma lo mismo que los totales del estado.
  reconciles: boolean;
}

export class StatementParseError extends Error {}

export type DebitMovementKind = "purchase" | "cash" | "transfer" | "fee" | "deposit";

export interface DebitMovement {
  date: string;
  rawDescription: string;
  merchant: string;
  amount: number;
  direction: "out" | "in";
  kind: DebitMovementKind;
  balance: number;
}

export interface DebitStatement {
  bank: "banamex";
  last4: string;
  periodStart: string;
  periodEnd: string;
  openingBalance: number;
  closingBalance: number;
  movements: DebitMovement[];
  printedOut: number | null;
  printedIn: number | null;
  readOut: number;
  readIn: number;
  reconciles: boolean;
}

// "Envío de movimientos" de Banamex: lo que lleva el periodo de una tarjeta de crédito antes de la fecha de corte.
// No trae saldos ni fechas de pago; solo movimientos. Se importa como gastos sueltos, sin estado de cuenta.
export interface MovementsList {
  bank: "banamex";
  // Los dígitos que trae el PDF ("886" de "**886"). Pueden ser 3 o 4: la tarjeta se busca por terminación.
  last4: string;
  // Nombre del producto que trae el PDF ("Explora"), o null.
  product: string | null;
  // Fecha del primer movimiento de la lista.
  periodStart: string;
  // Día en que se pidió la lista ("Solicitados el 11/12/2026"). Los movimientos llegan hasta ahí.
  periodEnd: string;
  lines: StatementLine[];
}

// "Resumen de movimientos" de una tarjeta de vales: lista acumulada, sin saldos ni totales.
export interface VoucherMovement {
  date: string;
  // "13:20" del renglón siguiente, o null si no viene.
  time: string | null;
  // "Compra", "Transferencia", "Abono"...
  detail: string;
  merchant: string;
  amount: number;
  direction: "out" | "in";
}

export interface VoucherStatement {
  bank: "vales";
  last4: string;
  // Fecha del movimiento más antiguo y del más reciente.
  periodStart: string;
  periodEnd: string;
  movements: VoucherMovement[];
}

export type AnyStatement =
  | { type: "credit"; statement: ParsedStatement }
  | { type: "debit"; statement: DebitStatement }
  | { type: "movements"; statement: MovementsList }
  | { type: "voucher"; statement: VoucherStatement };
