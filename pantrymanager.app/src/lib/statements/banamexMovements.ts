import { fold } from "./banamex";
import type { MovementsList, StatementLine, StatementLineKind } from "./types";
import { StatementParseError } from "./types";

// Lector del "Envío de movimientos" de Banamex: la lista de movimientos de una tarjeta de crédito que el banco
// manda antes de la fecha de corte. Cada renglón trae día y mes, sin año:
//   "08 Dic clip mx*bout fajas colbli 120726uf6mx $299.00"
//   "03 Dic su abono...gracias +$15,000.00"
//   "19 Nov netpay*opticanpa 08(002:003) $1,366.67"   (mensualidad 2 de 3 de un plan a meses)

const MONTHS: Record<string, number> = {
  ENE: 1, FEB: 2, MAR: 3, ABR: 4, MAY: 5, JUN: 6, JUL: 7, AGO: 8, SEP: 9, SET: 9, OCT: 10, NOV: 11, DIC: 12,
};

const LINE = /^(\d{1,2})\s+([A-Za-z]{3})\.?\s+(.+?)\s+(\+|-)?\s*\$\s*([\d,]+\.\d{2})$/;
const INSTALLMENT = /\s*\d{1,3}\((\d{1,3}):(\d{1,3})\)$/;

export function isBanamexMovements(lines: string[]): boolean {
  const text = fold(lines.slice(0, 15).join("\n"));
  return /ENVIO DE MOVIMIENTOS/.test(text) && (/BANAMEX/.test(fold(lines.join("\n"))));
}

const pad = (n: number): string => String(n).padStart(2, "0");

// Quita la clave de RFC del final ("9709244w4", "120726uf6mx") y el número de plan, y pasa a mayúsculas
// como en el estado de cuenta, para que la categoría aprendida de un comercio sirva para los dos.
export function cleanMovementMerchant(raw: string): string {
  let text = raw.replace(INSTALLMENT, "").replace(/\s+/g, " ").trim();
  const withoutRfc = text.replace(/\s?\d{6}[A-Za-z0-9]{3}(?:mx)?$/i, "");
  // Si había RFC, sus 3 o 4 letras pueden quedar sueltas al final ("tienda uno tun 0803124v6mx").
  if (withoutRfc !== text) text = withoutRfc.replace(/\s+[A-Za-z&Ññ]{3,4}$/, (m) => (/\s(?:mx|inc)$/i.test(m) ? m : ""));
  text = text.replace(/\.{2,}/g, " ").replace(/\s+/g, " ").trim();
  return (text || raw.trim()).toUpperCase();
}

function kindOf(description: string, sign: string | undefined): StatementLineKind {
  if (sign === "+" || /ABONO|PAGO RECIBIDO|GRACIAS/.test(fold(description))) return "payment";
  if (INSTALLMENT.test(description)) return "installment-payment";
  if (/INTERES|COMISION|\bIVA\b/.test(fold(description))) return "interest";
  return "charge";
}

export function parseBanamexMovements(lines: string[]): MovementsList {
  const normalized = lines.map((l) => l.normalize("NFC").replace(/\s+/g, " ").trim());
  const folded = normalized.map(fold);

  // "Solicitados el 11/12/2026 a las 09:37"
  let requested: { y: number; m: number; d: number } | null = null;
  for (const line of folded) {
    const m = /SOLICITADOS? EL (\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(line);
    if (m) {
      requested = { d: Number(m[1]), m: Number(m[2]), y: Number(m[3]) };
      break;
    }
  }
  if (!requested) throw new StatementParseError("No encontré la fecha en que se pidieron los movimientos.");

  // "Explora Banamex**886" o "Explora Banamex **886"
  let last4: string | null = null;
  let product: string | null = null;
  for (let i = 0; i < normalized.length; i++) {
    const m = /^(.*?)\s*\*{2,}\s*(\d{3,4})\b/.exec(normalized[i]);
    if (m) {
      last4 = m[2];
      const name = m[1].replace(/banamex/i, "").trim();
      product = name.length > 0 ? name : null;
      break;
    }
  }
  if (!last4) throw new StatementParseError("No encontré la terminación de la tarjeta en la lista de movimientos.");

  const out: StatementLine[] = [];
  for (const line of normalized) {
    const m = LINE.exec(line);
    if (!m) continue;
    const month = MONTHS[fold(m[2])];
    const day = Number(m[1]);
    if (!month || day < 1 || day > 31) continue;
    // Sin año: un mes posterior al de la solicitud es del año anterior (lista pedida en enero con movimientos de diciembre).
    const year = month > requested.m ? requested.y - 1 : requested.y;
    const description = m[3].trim();
    const kind = kindOf(description, m[4]);
    const inst = INSTALLMENT.exec(description);
    out.push({
      date: `${year}-${pad(month)}-${pad(day)}`,
      postedDate: null,
      rawDescription: description,
      merchant: cleanMovementMerchant(description),
      amount: Number(m[5].replace(/,/g, "")),
      kind,
      installmentNumber: inst ? Number(inst[1]) : null,
      installmentTotal: inst ? Number(inst[2]) : null,
      holder: null,
    });
  }
  if (out.length === 0) throw new StatementParseError("La lista no trae movimientos.");

  const periodEnd = `${requested.y}-${pad(requested.m)}-${pad(requested.d)}`;
  const periodStart = out.map((l) => l.date).reduce((a, b) => (b < a ? b : a));

  return { bank: "banamex", last4, product, periodStart, periodEnd, lines: out };
}

// La terminación del PDF puede tener 3 dígitos; la tarjeta guarda 4.
export function cardEndsWith(cardLast4: string | null, digits: string): boolean {
  return cardLast4 !== null && digits.length >= 3 && cardLast4.endsWith(digits);
}
