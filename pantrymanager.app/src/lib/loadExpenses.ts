import api from "../api/client";
import type { Expense } from "../types";

const EXPENSES_PAGE = 100;

// Trae todas las páginas de GET /expenses para los parámetros dados ("from" entra, "to" no).
export async function loadAllExpenses(params: Record<string, string | number>): Promise<Expense[]> {
  const all: Expense[] = [];
  for (;;) {
    const r = await api.get<Expense[]>("/expenses", { params: { ...params, take: EXPENSES_PAGE, skip: all.length } });
    all.push(...r.data);
    if (r.data.length < EXPENSES_PAGE) break;
  }
  return all;
}
