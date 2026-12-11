import { useEffect, useMemo, useState } from "react";
import { Box, Chip, Typography } from "@mui/material";
import type { Card, Expense, ExpenseCategory, StatementSummary } from "../../types";
import { cutoffPeriodFor } from "../../lib/cutoffPeriod";
import { errorMessage } from "../../lib/errors";
import { dayMonthLabel, REST_COLOR, shiftDays } from "../../lib/expenses";
import { loadAllExpenses } from "../../lib/loadExpenses";
import { formatMoney, roundMoney } from "../../lib/money";
import { Panel } from "./MonthReportPanels";
import { Dot } from "./charts";

interface Props {
  month: string;
  cards: Card[];
  statements: StatementSummary[];
  categories: ExpenseCategory[];
  version: number;
}

export const CutoffPeriodPanel = ({ month, cards, statements, categories, version }: Props) => {
  const options = useMemo(
    () =>
      cards
        .filter((c) => c.kind === "credit" && c.isActive)
        .map((card) => ({ card, period: cutoffPeriodFor(card, month, statements) }))
        .flatMap((o) => (o.period ? [{ card: o.card, period: o.period }] : [])),
    [cards, month, statements]
  );
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = options.find((o) => o.card.id === selectedId) ?? options[0] ?? null;

  const [expenses, setExpenses] = useState<Expense[] | null>(null);
  const [error, setError] = useState("");
  const cardId = selected?.card.id;
  const from = selected?.period.from;
  const to = selected?.period.to;

  useEffect(() => {
    if (cardId === undefined || !from || !to) return;
    let cancelled = false;
    setExpenses(null);
    setError("");
    loadAllExpenses({ from, to: shiftDays(to, 1), cardId })
      .then((list) => {
        if (!cancelled) setExpenses(list);
      })
      .catch((err) => {
        if (cancelled) return;
        setExpenses([]);
        setError(errorMessage(err, "No se pudo cargar el periodo de corte"));
      });
    return () => {
      cancelled = true;
    };
  }, [cardId, from, to, version]);

  const summary = useMemo(() => {
    if (!expenses) return null;
    const byId = new Map(categories.map((c) => [c.id, c]));
    const rows = new Map<string, { name: string; color: string; total: number }>();
    for (const e of expenses) {
      const c = byId.get(e.categoryId);
      const top = c ? (c.parentId !== null ? byId.get(c.parentId) ?? c : c) : null;
      const key = top ? String(top.id) : "none";
      const row = rows.get(key) ?? { name: top?.name ?? "Sin categoría", color: top?.color ?? REST_COLOR, total: 0 };
      row.total += e.amount;
      rows.set(key, row);
    }
    return {
      total: roundMoney(expenses.reduce((s, e) => s + e.amount, 0)),
      count: expenses.length,
      top: [...rows.values()]
        .map((r) => ({ ...r, total: roundMoney(r.total) }))
        .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "es"))
        .slice(0, 5),
    };
  }, [expenses, categories]);

  if (!selected) {
    return (
      <Panel title="Por periodo de corte">
        <Typography sx={{ fontWeight: 700 }}>Para ver el gasto por periodo de corte, pon el día de corte de tu tarjeta de crédito en Tarjetas.</Typography>
      </Panel>
    );
  }

  const { period } = selected;
  const statement = period.statement;
  const difference = statement && summary ? roundMoney(statement.payToAvoidInterest - summary.total) : null;

  return (
    <Panel title="Por periodo de corte">
      {options.length > 1 && (
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mb: 1.5 }}>
          {options.map((o) => (
            <Chip
              key={o.card.id}
              label={o.card.last4 ? `${o.card.name} ·${o.card.last4}` : o.card.name}
              color={o.card.id === selected.card.id ? "primary" : "default"}
              variant={o.card.id === selected.card.id ? "filled" : "outlined"}
              onClick={() => setSelectedId(o.card.id)}
              sx={{ minHeight: 36 }}
            />
          ))}
        </Box>
      )}
      <Typography sx={{ fontWeight: 800, fontSize: 15 }}>
        {`Corte del ${dayMonthLabel(period.from)} al ${dayMonthLabel(period.to)}`}
      </Typography>
      <Typography sx={{ fontSize: 13, color: "text.secondary", mb: 1.25 }}>
        {period.source === "statement" ? "Según el estado de cuenta que importaste." : "Según el día de corte configurado en la tarjeta."}
      </Typography>

      {error && <Typography sx={{ color: "error.main", mb: 1 }}>{error}</Typography>}
      {!summary ? (
        !error && <Typography sx={{ color: "text.secondary" }}>Cargando…</Typography>
      ) : summary.count === 0 ? (
        <Typography sx={{ fontWeight: 700 }}>No hay gastos capturados en este periodo.</Typography>
      ) : (
        <>
          <Typography sx={{ fontSize: 15, lineHeight: 1.45 }}>
            {`Capturaste ${formatMoney(summary.total)} en ${summary.count} ${summary.count === 1 ? "gasto" : "gastos"} de esta tarjeta.`}
          </Typography>
          <Box sx={{ mt: 1 }}>
            {summary.top.map((r) => (
              <Box key={r.name} sx={{ display: "flex", alignItems: "center", gap: 1, py: 0.25, fontSize: 14 }}>
                <Dot color={r.color} />
                <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
                  {r.name}
                </Box>
                <Box component="span" sx={{ fontWeight: 700 }}>
                  {formatMoney(r.total)}
                </Box>
              </Box>
            ))}
          </Box>
        </>
      )}

      {statement && (
        <Box sx={{ mt: 1.5 }}>
          <Typography sx={{ fontSize: 15, lineHeight: 1.45 }}>
            {`Pago para no generar intereses: ${formatMoney(statement.payToAvoidInterest)}, vence el ${dayMonthLabel(statement.dueDate)}.`}
          </Typography>
          {difference !== null && (
            <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
              {Math.abs(difference) < 0.005
                ? "Coincide con lo que capturaste."
                : `Son ${formatMoney(Math.abs(difference))} ${difference > 0 ? "más" : "menos"} de lo que capturaste. La diferencia puede venir de pagos, intereses, mensualidades sin intereses o compras que no capturaste.`}
            </Typography>
          )}
        </Box>
      )}

      <Typography variant="caption" sx={{ display: "block", mt: 1.5, color: "text.secondary" }}>
        Movimientos y el resto del resumen agrupan por fecha de compra; aquí se agrupa por periodo de corte, como el estado de cuenta.
      </Typography>
    </Panel>
  );
};

export default CutoffPeriodPanel;
