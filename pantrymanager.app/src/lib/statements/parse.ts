import { parseBanamexStatement } from "./banamex";
import { isBanamexDebit, parseBanamexDebit } from "./banamexDebit";
import { isBanamexMovements, parseBanamexMovements } from "./banamexMovements";
import { isBbvaStatement, parseBbvaStatement } from "./bbva";
import { isVoucherMovements, parseVoucherMovements } from "./voucher";
import type { AnyStatement, ParsedStatement } from "./types";
import { StatementParseError } from "./types";

// Detecta el banco por el texto del PDF y usa su lector.
export function parseStatement(lines: string[]): ParsedStatement {
  const text = lines.join("\n");
  if (/BANAMEX/i.test(text) && /Estado de Cuenta/i.test(text)) return parseBanamexStatement(lines);
  if (isBbvaStatement(lines)) return parseBbvaStatement(lines);
  throw new StatementParseError("No reconozco este estado de cuenta. Por ahora leo Banamex y BBVA.");
}

// Revisa primero la lista de movimientos y el débito: su texto también puede traer "BANAMEX".
export function parseAnyStatement(lines: string[]): AnyStatement {
  if (isVoucherMovements(lines)) return { type: "voucher", statement: parseVoucherMovements(lines) };
  if (isBanamexMovements(lines)) return { type: "movements", statement: parseBanamexMovements(lines) };
  if (isBanamexDebit(lines)) return { type: "debit", statement: parseBanamexDebit(lines) };
  return { type: "credit", statement: parseStatement(lines) };
}
