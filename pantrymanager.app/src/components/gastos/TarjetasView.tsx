import type { ReactNode } from "react";
import { Box, Button, ButtonBase, LinearProgress, Typography } from "@mui/material";
import { Card, ExpenseSummary, IncomeSource, PaidSinceCutoff, StatementSummary } from "../../types";
import { formatMoney, roundMoney } from "../../lib/money";
import { dateLabel, dayMonthLabel, todayKey } from "../../lib/expenses";
import { cardPaymentStatus } from "../../lib/cardDue";
import { monthlyIncome } from "../../lib/finance";
import { estimateVoucherBalance } from "../../lib/voucherBalance";
import { loadOutbox, queuedCardPaid } from "../../lib/outbox";

interface Props {
  cards: Card[];
  summary: ExpenseSummary | null;
  statements: StatementSummary[];
  paidSinceCutoff: PaidSinceCutoff[];
  incomes: IncomeSource[];
  onEdit: (card: Card) => void;
  onAdd: () => void;
  onImport: () => void;
  onCategories: () => void;
  onPay: () => void;
  onSetBalance: (card: Card) => void;
}

const KIND_LABEL: Record<Card["kind"], string> = { credit: "Crédito", debit: "Débito", voucher: "Vales" };

const plural = (n: number): string => (n === 1 ? "día" : "días");

// "en 17 días", "hoy" o "venció hace 3 días". Solo lo vencido va en color de aviso.
const dueStatus = (days: number): { text: string; overdue: boolean } => {
  if (days < 0) return { text: `venció hace ${-days} ${plural(-days)}`, overdue: true };
  if (days === 0) return { text: "hoy", overdue: false };
  return { text: `en ${days} ${plural(days)}`, overdue: false };
};

// paid: lo pagado desde el corte de este estado; undefined si no hay dato para ese corte.
const debtBlock = (statement: StatementSummary | undefined, paid: number | undefined) => {
  if (!statement) {
    return (
      <Box sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: "divider" }}>
        <Typography sx={{ fontSize: 14, color: "text.secondary" }}>Sin estado importado</Typography>
      </Box>
    );
  }

  const pay = cardPaymentStatus(statement, paid ?? 0, todayKey());
  const status = dueStatus(pay.daysLeft);
  const limit = statement.creditLimit;
  const usage =
    statement.totalBalance !== null && limit !== null && limit > 0
      ? Math.min(100, (statement.totalBalance / limit) * 100)
      : null;

  return (
    <Box sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: "divider" }}>
      <Typography sx={{ fontSize: 13, color: "text.secondary" }}>Deuda actual</Typography>
      <Box sx={{ display: "flex", gap: 2 }}>
        <Box sx={{ flex: 1 }}>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>Saldo total</Typography>
          <Typography sx={{ fontSize: 17, fontWeight: 800 }}>
            {statement.totalBalance === null ? "Sin dato" : formatMoney(statement.totalBalance)}
          </Typography>
        </Box>
        <Box sx={{ flex: 1 }}>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>Para no generar intereses</Typography>
          <Typography sx={{ fontSize: 17, fontWeight: 800 }}>{formatMoney(statement.payToAvoidInterest)}</Typography>
        </Box>
      </Box>
      {pay.state === "paid" ? (
        <>
          <Typography sx={{ fontSize: 14, fontWeight: 700, mt: 1, color: "success.main" }}>
            {`Pagado ✓ · pagaste ${formatMoney(pay.paid)}`}
          </Typography>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            {`${pay.daysLeft < 0 ? "Vencía" : "Vence"} el ${dayMonthLabel(statement.dueDate)}. El siguiente pago será alrededor del ${dayMonthLabel(pay.nextDueEstimate)}, cuando importes el nuevo estado.`}
          </Typography>
        </>
      ) : (
        <>
          {pay.state === "partial" && (
            <>
              <Typography sx={{ fontSize: 14, fontWeight: 700, mt: 1 }}>
                {`Pagaste ${formatMoney(pay.paid)} de ${formatMoney(statement.payToAvoidInterest)}. Faltan ${formatMoney(pay.remaining)} para no generar intereses.`}
              </Typography>
              <LinearProgress
                variant="determinate"
                value={Math.min(100, (pay.paid / statement.payToAvoidInterest) * 100)}
                aria-label="Avance del pago"
                sx={{ height: 6, borderRadius: 3, mt: 0.5 }}
              />
            </>
          )}
          {pay.overdue && pay.minimumCovered ? (
            // Ya pasó la fecha límite pero se cubrió el mínimo: no es atraso, solo genera intereses sobre lo que falta.
            <>
              <Typography sx={{ fontSize: 14, fontWeight: 700, mt: 1, color: "warning.main" }}>
                {`Fecha límite pasada (${dayMonthLabel(statement.dueDate)}). Cubriste el mínimo; lo que falta genera intereses.`}
              </Typography>
              <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
                {`El siguiente pago será alrededor del ${dayMonthLabel(pay.nextDueEstimate)}, cuando importes el nuevo estado.`}
              </Typography>
            </>
          ) : (
            <Typography sx={{ fontSize: 14, fontWeight: 700, mt: 1, color: status.overdue ? "error.main" : "text.primary" }}>
              {`Vence el ${dayMonthLabel(statement.dueDate)} (${status.text})`}
            </Typography>
          )}
        </>
      )}
      <Typography sx={{ fontSize: 13, color: "text.secondary" }}>{`Pago mínimo ${formatMoney(statement.minimumPayment)}`}</Typography>
      {usage !== null && limit !== null && (
        <Box sx={{ mt: 1 }}>
          <LinearProgress variant="determinate" value={usage} aria-label="Uso del límite" sx={{ height: 8, borderRadius: 4 }} />
          <Typography sx={{ fontSize: 13, color: "text.secondary", mt: 0.5 }}>
            {`${Math.round(usage)}% de ${formatMoney(limit)}`}
          </Typography>
        </Box>
      )}
    </Box>
  );
};

const TarjetasView = ({ cards, summary, statements, paidSinceCutoff, incomes, onEdit, onAdd, onImport, onCategories, onPay, onSetBalance }: Props) => {
  const spentBy = (cardId: number | null): number =>
    summary?.byMethod.find((m) => m.cardId === cardId)?.total ?? 0;

  // Pagos encolados sin conexión; Gastos vuelve a pintar al enviarse la cola, así que se leen aquí.
  const queue = loadOutbox();

  // Solo cuenta el pago del servidor si el corte que trae coincide con el del estado mostrado. Lo encolado suma aparte.
  const debtFor = (card: Card) => {
    const statement = statements.find((s) => s.cardId === card.id);
    const served = statement
      ? paidSinceCutoff.find((p) => p.cardId === card.id && p.periodEnd === statement.periodEnd)?.paid
      : undefined;
    const paid = statement ? roundMoney((served ?? 0) + queuedCardPaid(queue, card.id, statement.periodEnd)) : undefined;
    return debtBlock(statement, paid);
  };

  // Saldo estimado (capturado − compras + depósitos desde esa fecha) y, abajo, el depósito del mes menos lo gastado.
  const voucherBlock = (card: Card) => {
    const deposit = roundMoney(monthlyIncome(incomes.filter((s) => s.cardId === card.id)));
    const left = roundMoney(deposit - spentBy(card.id));
    const estimate = estimateVoucherBalance(card, incomes, todayKey());
    return (
      <Box sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: "divider" }}>
        {estimate && (
          <Box sx={{ mb: 1 }}>
            <Typography sx={{ fontSize: 13, color: "text.secondary" }}>Saldo estimado</Typography>
            <Typography sx={{ fontSize: 24, fontWeight: 800, color: estimate.balance < 0 ? "error.main" : "text.primary" }}>
              {formatMoney(estimate.balance)}
            </Typography>
            <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
              {`Capturaste ${formatMoney(card.balance ?? 0)} el ${dateLabel(estimate.asOf)}`}
            </Typography>
            {(estimate.deposits > 0 || estimate.spent > 0) && (
              <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
                {`+ depósitos ${formatMoney(estimate.deposits)} − compras ${formatMoney(estimate.spent)}`}
              </Typography>
            )}
          </Box>
        )}
        <Typography sx={{ fontSize: 13, color: "text.secondary" }}>Saldo de vales este mes</Typography>
        <Typography sx={{ fontSize: 13, color: "text.secondary" }}>{`Depósito del mes ${formatMoney(deposit)}`}</Typography>
        {summary === null ? (
          <Typography sx={{ fontSize: estimate ? 14 : 17, fontWeight: 800, color: "text.secondary" }}>Cargando…</Typography>
        ) : (
          <Typography sx={{ fontSize: estimate ? 14 : 17, fontWeight: 800, color: left < 0 ? "error.main" : "text.primary" }}>
            {left < 0 ? `Te pasaste por ${formatMoney(roundMoney(-left))}` : `Te quedan ${formatMoney(left)}`}
          </Typography>
        )}
        <Button size="small" onClick={() => onSetBalance(card)} sx={{ mt: 0.5, ml: -1, textTransform: "none" }}>
          {estimate ? "Actualizar saldo" : "Poner saldo"}
        </Button>
      </Box>
    );
  };

  const tile = (
    key: string,
    color: string,
    fg: string,
    name: string,
    kind: string,
    spent: number,
    extra?: string,
    onClick?: () => void,
    inactive?: boolean,
    footer?: ReactNode
  ) => {
    const content = (
      <>
        <Box sx={{ px: 2, py: 1.5, bgcolor: color, color: fg }}>
          <Typography sx={{ fontSize: 17, fontWeight: 800, color: "inherit" }}>{name}</Typography>
          <Typography sx={{ fontSize: 13, fontWeight: 700, color: "inherit" }}>
            {kind}
            {inactive ? " · desactivada" : ""}
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 2, px: 2, py: 1.5 }}>
          <Box sx={{ flex: 1 }}>
            <Typography sx={{ fontSize: 13, color: "text.secondary" }}>Gastado este mes</Typography>
            <Typography sx={{ fontSize: 17, fontWeight: 800 }}>{formatMoney(spent)}</Typography>
          </Box>
          {extra && (
            <Box sx={{ flex: 1 }}>
              <Typography sx={{ fontSize: 13, color: "text.secondary" }}>Corte y pago</Typography>
              <Typography sx={{ fontSize: 15, fontWeight: 800 }}>{extra}</Typography>
            </Box>
          )}
        </Box>
      </>
    );

    const shared = { width: "100%", mb: { xs: 1.5, md: 0 }, bgcolor: "background.paper", borderRadius: "20px", overflow: "hidden", opacity: inactive ? 0.6 : 1 };

    // El pie va fuera del ButtonBase: lleva su propio botón y no puede anidarse en otro botón.
    return onClick ? (
      <Box key={key} sx={shared}>
        <ButtonBase onClick={onClick} aria-label={`Editar ${name}`} sx={{ display: "block", width: "100%", textAlign: "left" }}>
          {content}
        </ButtonBase>
        {footer}
      </Box>
    ) : (
      <Box key={key} sx={shared}>
        {content}
        {footer}
      </Box>
    );
  };

  return (
    <>
      <Button fullWidth variant="outlined" onClick={onPay} sx={{ mb: { xs: 1.5, md: 2 } }}>
        Registrar pago
      </Button>
      {/* Mosaico: 1 columna en teléfono, 2 en md y 3 en lg */}
      <Box sx={{ display: { md: "grid" }, gridTemplateColumns: { md: "repeat(2, 1fr)", lg: "repeat(3, 1fr)" }, gap: { md: 2 }, alignItems: { md: "start" } }}>
      {cards.map((c) =>
        tile(
          `c${c.id}`,
          c.color,
          "#FFFFFF",
          c.last4 ? `${c.name} ·${c.last4}` : c.name,
          `${KIND_LABEL[c.kind]}${c.bank ? ` · ${c.bank}` : ""}`,
          spentBy(c.id),
          c.kind === "credit" && (c.cutoffDay || c.dueDay)
            ? `${c.cutoffDay ? `día ${c.cutoffDay}` : "—"} · ${c.dueDay ? `día ${c.dueDay}` : "—"}`
            : undefined,
          () => onEdit(c),
          !c.isActive,
          c.kind === "credit" ? debtFor(c) : c.kind === "voucher" ? voucherBlock(c) : undefined
        )
      )}
      {tile("cash", "#E0B13D", "#1F2A0E", "Efectivo", "Sin tarjeta", spentBy(null))}
      </Box>

      <Box sx={{ display: "flex", flexDirection: { xs: "column", md: "row" }, gap: 1, mt: 2 }}>
        <Button fullWidth variant="contained" onClick={onImport}>
          Importar estado de cuenta
        </Button>
        <Button fullWidth variant="contained" onClick={onAdd}>
          Agregar tarjeta
        </Button>
        <Button fullWidth variant="outlined" onClick={onCategories}>
          Administrar categorías
        </Button>
      </Box>
    </>
  );
};

export default TarjetasView;
