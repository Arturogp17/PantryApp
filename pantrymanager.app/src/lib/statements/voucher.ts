import type { VoucherMovement, VoucherStatement } from "./types";
import { StatementParseError } from "./types";

// Ojo: el \u0000 que deja pdf.js como separador de la fecha no cuenta como \s, así que no se toca al normalizar.
const normalizeLine = (line: string): string => line.normalize("NFC").replace(/\s+/g, " ").trim();

const SEP = "[\\u0000\\-/. ]";
const ROW = new RegExp(`^(\\d{4})${SEP}(\\d{2})${SEP}(\\d{2})\\s+(\\S+)\\s+(.+?)\\s+\\$\\s*([\\d,]+\\.\\d{2})$`);
const TIME = /^(\d{1,2}:\d{2})$/;
const CARD_LINE = /^[x*•]+\s*(\d{4})$/i;
const INCOMING_DETAIL = /^(Abono|Dep[oó]sito|Recarga)/i;
const INCOMING_MERCHANT = /^Dep[oó]sito/i;

export function isVoucherMovements(rawLines: string[]): boolean {
  const lines = rawLines.map(normalizeLine);
  const has = (re: RegExp): boolean => lines.some((l) => re.test(l));
  // "Resumen de" y "movimientos" pueden quedar en líneas distintas o juntas, según cómo se lea el PDF.
  return has(/Resumen de/i) && has(/N[úu]mero de la tarjeta/i) && has(/Comercio o persona/i);
}

function cardLast4(lines: string[]): string | null {
  const at = lines.findIndex((l) => /N[úu]mero de la tarjeta/i.test(l));
  // Primero la línea que sigue al encabezado; si no, cualquiera con el formato "xxxx4321".
  if (at >= 0 && at + 1 < lines.length) {
    const m = CARD_LINE.exec(lines[at + 1]);
    if (m) return m[1];
  }
  for (const line of lines) {
    const m = CARD_LINE.exec(line);
    if (m) return m[1];
  }
  return null;
}

export function parseVoucherMovements(rawLines: string[]): VoucherStatement {
  const lines = rawLines.map(normalizeLine).filter((l) => l.length > 0);

  const last4 = cardLast4(lines);
  if (!last4) throw new StatementParseError("No encontré el número de la tarjeta de vales en el PDF.");

  const movements: VoucherMovement[] = [];
  lines.forEach((line, i) => {
    const m = ROW.exec(line);
    if (!m) return;
    const detail = m[4];
    const merchant = m[5].trim();
    const next = lines[i + 1];
    const time = next !== undefined && TIME.test(next) ? next : null;
    movements.push({
      date: `${m[1]}-${m[2]}-${m[3]}`,
      time,
      detail,
      merchant,
      amount: Number(m[6].replace(/,/g, "")),
      direction: INCOMING_DETAIL.test(detail) || INCOMING_MERCHANT.test(merchant) ? "in" : "out",
    });
  });

  if (movements.length === 0) throw new StatementParseError("No encontré movimientos en el resumen de la tarjeta de vales.");

  const dates = movements.map((mv) => mv.date).sort();
  return { bank: "vales", last4, periodStart: dates[0], periodEnd: dates[dates.length - 1], movements };
}
