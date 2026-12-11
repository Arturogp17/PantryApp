import type { Card, CardPayment, Expense } from "../../types";
import { firstPaymentFromStatement } from "./banamex";
import type { DebitMovement, DebitMovementKind, DebitStatement, MovementsList, ParsedStatement, StatementLine, VoucherStatement } from "./types";

// Lo que se propone importar de un estado. La pantalla de revisión deja quitar renglones y elegir categoría.
export interface ExpenseDraft {
  importKey: string;
  date: string;
  amount: number;
  merchant: string;
  note: string | null;
  // true si es el renglón único que junta intereses, comisiones e IVA.
  isInterest: boolean;
  line: StatementLine | null;
}

export interface InstallmentDraft {
  importKey: string;
  name: string;
  totalAmount: number;
  months: number;
  firstPaymentDate: string;
  paidCount: number;
  pendingBalance: number;
  monthlyAmount: number;
  // Mensualidad fija con intereses; null en meses sin intereses.
  monthlyPayment: number | null;
  // Tasa anual en porcentaje; null en meses sin intereses.
  interestRate: number | null;
}

export interface ImportDraft {
  expenses: ExpenseDraft[];
  installments: InstallmentDraft[];
  // Planes que no se importan, con el motivo, para mostrarlos en la revisión.
  skippedInstallments: { name: string; reason: string }[];
  // Mensualidades y abonos que no se importan como gasto.
  skippedLineCount: number;
}

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function buildImportDraft(statement: ParsedStatement): ImportDraft {
  const prefix = `${statement.bank}:${statement.last4}:${statement.periodEnd}`;

  const expenses: ExpenseDraft[] = [];
  let index = 0;
  for (const line of statement.lines) {
    if (line.kind !== "charge") continue;
    expenses.push({
      importKey: `${prefix}:${index}`,
      date: line.date,
      amount: line.amount,
      merchant: line.merchant,
      note: null,
      isInterest: false,
      line,
    });
    index += 1;
  }

  // Intereses, comisiones e IVA se juntan en un solo gasto con fecha de corte.
  const interestTotal = round2(statement.lines.filter((l) => l.kind === "interest").reduce((s, l) => s + l.amount, 0));
  if (interestTotal > 0) {
    expenses.push({
      importKey: `${prefix}:interest`,
      date: statement.periodEnd,
      amount: interestTotal,
      merchant: "Intereses y comisiones",
      note: `Estado con corte ${statement.periodEnd}`,
      isInterest: true,
      line: null,
    });
  }

  const installments: InstallmentDraft[] = [];
  const skippedInstallments: { name: string; reason: string }[] = [];
  for (const p of statement.installments) {
    if (p.totalPayments < 2) {
      skippedInstallments.push({ name: p.merchant, reason: "Tiene menos de dos mensualidades" });
      continue;
    }
    if (p.pendingBalance <= 0 && p.paymentNumber < p.totalPayments) {
      skippedInstallments.push({ name: p.merchant, reason: "El saldo ya está en cero antes de la última mensualidad" });
      continue;
    }
    installments.push({
      // Sin el número de pago, para que el mismo plan en el estado del mes siguiente no se duplique.
      importKey: `${statement.bank}:${statement.last4}:plan:${slug(p.merchant)}:${p.originalAmount}:${p.totalPayments}`,
      name: p.merchant,
      totalAmount: p.originalAmount,
      months: p.totalPayments,
      firstPaymentDate: firstPaymentFromStatement(statement.periodEnd, p.paymentNumber),
      paidCount: p.paymentNumber,
      pendingBalance: p.pendingBalance,
      monthlyAmount: p.requiredPayment,
      monthlyPayment: p.withInterest ? p.requiredPayment : null,
      interestRate: p.withInterest ? p.interestRate : null,
    });
  }

  return {
    expenses,
    installments,
    skippedInstallments,
    // Los abonos ya no cuentan aquí: se revisan aparte, como pagos a la tarjeta.
    skippedLineCount: statement.lines.filter((l) => l.kind === "installment-payment").length,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const dayDiff = (a: string, b: string): number => Math.abs((Date.parse(a) - Date.parse(b)) / DAY_MS);

// Para cada borrador, busca el gasto ya capturado de la misma tarjeta con el mismo monto y fecha cercana
// (hasta 3 días). Si hay varios, toma el más cercano en fecha (empate: el de menor id), para que dos compras
// iguales en días distintos se emparejen con la correcta. Cada gasto existente se usa una sola vez: dos cargos
// iguales el mismo día con un solo gasto existente marcan como capturado a uno solo.
export function matchExistingExpenses(drafts: ExpenseDraft[], existing: Expense[], card: Card): Map<string, Expense> {
  const used = new Set<number>();
  const matches = new Map<string, Expense>();

  for (const draft of drafts) {
    let found: Expense | null = null;
    let foundDiff = Infinity;
    for (const e of existing) {
      if (used.has(e.id) || e.cardId !== card.id || Math.abs(e.amount - draft.amount) >= 0.005) continue;
      const diff = dayDiff(e.date, draft.date);
      if (diff > 3) continue;
      if (diff < foundDiff || (diff === foundDiff && found !== null && e.id < found.id)) {
        found = e;
        foundDiff = diff;
      }
    }
    if (found) {
      used.add(found.id);
      matches.set(draft.importKey, found);
    }
  }

  return matches;
}

export const DEBIT_KIND_LABELS: Record<DebitMovementKind, string> = {
  purchase: "Compra",
  cash: "Retiro de efectivo",
  transfer: "Transferencia",
  fee: "Comisión",
  deposit: "Depósito",
};

// Un borrador por cada movimiento de salida. Los depósitos no se importan como gasto.
export function buildDebitDraft(statement: DebitStatement): ExpenseDraft[] {
  const outs = statement.movements.filter((m) => m.direction === "out");
  return outs.map((m, i) => ({
    importKey: `banamex-debito:${statement.last4}:${statement.periodEnd}:${i}`,
    date: m.date,
    amount: m.amount,
    merchant: m.merchant,
    note: null,
    isInterest: false,
    line: null,
  }));
}

// Un borrador por cada compra (salida) de la tarjeta de vales. La clave no usa el orden del renglón: el PDF es
// acumulado y un export posterior se traslapa con el anterior, así que el mismo movimiento debe dar la misma clave.
// Si la misma clave se repite en un archivo (dos compras iguales a la misma hora), se agrega :2, :3...
export function buildVoucherDraft(statement: VoucherStatement): ExpenseDraft[] {
  const seen = new Map<string, number>();
  const drafts: ExpenseDraft[] = [];
  for (const m of statement.movements) {
    if (m.direction !== "out") continue;
    const base = `vales:${statement.last4}:${m.date}:${m.time ?? "--"}:${m.amount.toFixed(2)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    drafts.push({
      importKey: n === 1 ? base : `${base}:${n}`,
      date: m.date,
      amount: m.amount,
      merchant: m.merchant,
      note: null,
      isInterest: false,
      line: null,
    });
  }
  return drafts;
}

// Viene marcado para importar solo compras y comisiones; retiros y transferencias quedan sin marcar.
export function debitDefaultChecked(m: DebitMovement): boolean {
  return m.kind === "purchase" || m.kind === "fee";
}

// Lista de movimientos antes del corte: solo cargos. Los abonos se importan como pagos (buildPaymentDrafts); las mensualidades de planes a meses no son gastos nuevos
// (los planes llegan con el estado de cuenta). La clave no depende del orden del renglón, para que una lista
// pedida días después, con más movimientos, no duplique los que ya se importaron.
// Cuando llegue el estado de cuenta, estos gastos salen como "Ya capturado" (mismo monto y fecha cercana)
// y no se vuelven a importar.
export function buildMovementsDraft(list: MovementsList): ImportDraft {
  const seen = new Map<string, number>();
  const expenses: ExpenseDraft[] = [];
  for (const line of list.lines) {
    if (line.kind !== "charge") continue;
    const base = `bmov:${list.last4}:${line.date}:${Math.round(line.amount * 100)}:${slug(line.merchant).slice(0, 30)}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    expenses.push({
      importKey: `${base}:${n}`,
      date: line.date,
      amount: line.amount,
      merchant: line.merchant,
      note: "Antes del corte (envío de movimientos)",
      isInterest: false,
      line,
    });
  }
  return {
    expenses,
    installments: [],
    skippedInstallments: [],
    skippedLineCount: list.lines.filter((l) => l.kind === "installment-payment").length,
  };
}

// Abono del estado o de la lista de movimientos que se propone registrar como pago a la tarjeta.
export interface PaymentDraft {
  importKey: string;
  date: string;
  amount: number;
  description: string;
  selected: boolean;
}

const fold = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
const REAL_PAYMENT = /PAGO|GRACIAS|SPEI|TRANSFERENCIA|ABONO/;
const REFUND = /DEVOLUCION|BONIFICACION|REEMBOLSO|CANCELACION|AJUSTE|CASHBACK|PROMOCION/;

// Un borrador por cada abono. La clave no depende del orden del renglón ni del documento: la lista de movimientos y el
// estado de cuenta dan la misma clave para el mismo pago. Si hay dos pagos iguales el mismo día, se distinguen por :n
// (0, 1...). "last4" es el de la tarjeta guardada. Las devoluciones y bonificaciones vienen desmarcadas.
export function buildPaymentDrafts(last4: string, lines: StatementLine[]): PaymentDraft[] {
  const seen = new Map<string, number>();
  const drafts: PaymentDraft[] = [];
  for (const line of lines) {
    if (line.kind !== "payment") continue;
    const amount = Math.abs(line.amount);
    const base = `pago:${last4}:${line.date}:${amount.toFixed(2)}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    const text = fold(`${line.rawDescription} ${line.merchant}`);
    drafts.push({
      importKey: `${base}:${n}`,
      date: line.date,
      amount,
      description: line.merchant || line.rawDescription,
      selected: REAL_PAYMENT.test(text) && !REFUND.test(text),
    });
  }
  return drafts;
}

export const PAYMENT_MATCH_DAYS = 20;

// Solo para la vista previa; el servidor aplica la misma regla: mismo monto, hasta 20 días de diferencia,
// pago no importado y que no se haya usado ya. Elige el de fecha más cercana (a igualdad, el de menor id).
export function matchManualPayment(draft: PaymentDraft, existing: CardPayment[], claimed: Set<number>): CardPayment | null {
  let best: CardPayment | null = null;
  let bestDiff = Infinity;
  for (const p of existing) {
    if (p.imported || claimed.has(p.id)) continue;
    if (Math.abs(p.amount - draft.amount) >= 0.005) continue;
    const diff = dayDiff(p.date, draft.date);
    if (diff > PAYMENT_MATCH_DAYS) continue;
    if (diff < bestDiff || (diff === bestDiff && best !== null && p.id < best.id)) {
      best = p;
      bestDiff = diff;
    }
  }
  return best;
}
