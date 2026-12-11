import { ReactNode } from "react";
import { Box, Typography } from "@mui/material";
import { dayMonthLabel } from "../../lib/expenses";
import { formatMoney } from "../../lib/money";
import type { MonthComparison } from "../../lib/monthComparison";
import type { MonthReport } from "../../lib/monthReport";
import { useAppTheme } from "../../theme/ThemeContext";
import { Dot } from "./charts";

export const Panel = ({ title, children }: { title: string; children: ReactNode }) => (
  <Box sx={{ p: 2, mb: 1.5, bgcolor: "background.paper", borderRadius: "20px" }}>
    <Typography component="h2" sx={{ mb: 1.25, fontSize: 13, fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", color: "text.secondary" }}>
      {title}
    </Typography>
    {children}
  </Box>
);

const Stat = ({ label, value }: { label: string; value: string }) => (
  <Box sx={{ flex: "1 1 0", minWidth: 0 }}>
    <Typography sx={{ fontSize: 12, fontWeight: 700, color: "text.secondary" }}>{label}</Typography>
    <Typography sx={{ fontSize: 15, fontWeight: 800 }}>{value}</Typography>
  </Box>
);

const percent = (share: number): string => `${Math.round(share * 100)} %`;

export const MonthSummaryPanel = ({ report }: { report: MonthReport }) => (
  <Panel title="Resumen del mes">
    {report.summaryText.map((line) => (
      <Typography key={line} sx={{ mb: 0.75, fontSize: 15, lineHeight: 1.45 }}>
        {line}
      </Typography>
    ))}
    {report.count > 0 && (
      <Box sx={{ display: "flex", gap: 1.5, mt: 1.5 }}>
        <Stat label="Promedio por día" value={report.daysCounted > 0 ? formatMoney(report.dailyAverage) : "—"} />
        <Stat label="Gastos" value={String(report.count)} />
        <Stat label="Día de más gasto" value={report.topDay ? dayMonthLabel(report.topDay.date) : "—"} />
      </Box>
    )}
  </Panel>
);

export const DailyPanel = ({ report }: { report: MonthReport }) => {
  const { tokens } = useAppTheme();
  const maxDay = Math.max(1, ...report.byDay.map((d) => d.total));
  const maxWeekday = Math.max(1, ...report.byWeekday.map((w) => w.total));
  const description = `Gasto por día del mes. ${
    report.topDay ? `El día de más gasto fue el ${report.topDay.day}, con ${formatMoney(report.topDay.total)}.` : "Todavía no hay gastos."
  }`;

  return (
    <Panel title="Por día">
      <Box role="img" aria-label={description}>
        <Box sx={{ display: "flex", alignItems: "flex-end", gap: "2px", height: 96 }}>
          {report.byDay.map((d) => (
            <Box
              key={d.date}
              title={`${dayMonthLabel(d.date)}: ${formatMoney(d.total)}`}
              sx={{
                flex: "1 1 0",
                minWidth: 0,
                height: d.total > 0 ? `${Math.max(4, (d.total / maxDay) * 100)}%` : "2px",
                borderRadius: "2px 2px 0 0",
                bgcolor: d.total > 0 ? "primary.main" : tokens.line,
              }}
            />
          ))}
        </Box>
        <Box aria-hidden="true" sx={{ display: "flex", gap: "2px", mt: 0.5 }}>
          {report.byDay.map((d) => (
            <Typography key={d.date} component="span" sx={{ flex: "1 1 0", minWidth: 0, overflow: "visible", fontSize: 10, textAlign: "center", color: "text.secondary", whiteSpace: "nowrap" }}>
              {d.day === 1 || d.day % 5 === 0 ? d.day : ""}
            </Typography>
          ))}
        </Box>
      </Box>
      <Typography sx={{ mt: 2, mb: 0.5, fontSize: 13, fontWeight: 800, color: "text.secondary" }}>Por día de la semana</Typography>
      {report.byWeekday.map((w) => (
        <Box key={w.weekday} sx={{ minHeight: 36, py: 0.5 }}>
          <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2, fontWeight: 700, fontSize: 14 }}>
            <span>{w.name.charAt(0).toUpperCase() + w.name.slice(1)}</span>
            <span>{formatMoney(w.total)}</span>
          </Box>
          <Box aria-hidden="true" sx={{ mt: 0.5, height: 8, borderRadius: 4, bgcolor: tokens.line }}>
            <Box sx={{ width: `${(w.total / maxWeekday) * 100}%`, height: "100%", borderRadius: 4, bgcolor: "primary.main" }} />
          </Box>
        </Box>
      ))}
    </Panel>
  );
};

export const CardsPanel = ({ report }: { report: MonthReport }) => (
  <Panel title="Por tarjeta">
    {report.byCard.map((c) => (
      <Box key={c.cardId ?? "cash"} sx={{ mb: 1.5, minHeight: 44 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, fontWeight: 700, fontSize: 14 }}>
          <Dot color={c.color} />
          <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
            {c.name}
          </Box>
          <span>{formatMoney(c.total)}</span>
        </Box>
        <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
          {`${percent(c.share)} del mes · ${c.count} ${c.count === 1 ? "gasto" : "gastos"} · promedio ${formatMoney(c.average)}`}
        </Typography>
        <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
          {c.topCategories.map((t) => `${t.name} ${formatMoney(t.total)}`).join(" · ")}
        </Typography>
        <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
          {`El más grande: ${formatMoney(c.largest.amount)} en ${c.largest.merchant} (${dayMonthLabel(c.largest.date)})`}
        </Typography>
      </Box>
    ))}
  </Panel>
);

export const MerchantsPanel = ({ report }: { report: MonthReport }) => (
  <Panel title="Dónde más se gastó">
    {report.topMerchants.map((m) => (
      <Box key={m.name} sx={{ display: "flex", justifyContent: "space-between", gap: 2, minHeight: 44, alignItems: "center", fontSize: 14 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontWeight: 700, fontSize: 14 }}>{m.name}</Typography>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>{`${m.count} ${m.count === 1 ? "gasto" : "gastos"}`}</Typography>
        </Box>
        <Box component="span" sx={{ fontWeight: 700 }}>{formatMoney(m.total)}</Box>
      </Box>
    ))}
  </Panel>
);

export const LargestPanel = ({ report }: { report: MonthReport }) => (
  <Panel title="Gastos más grandes">
    {report.largest.map((e) => (
      <Box key={e.id} sx={{ display: "flex", justifyContent: "space-between", gap: 2, minHeight: 44, alignItems: "center" }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontWeight: 700, fontSize: 14 }}>{e.merchant}</Typography>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            {`${dayMonthLabel(e.date)} · ${e.categoryName} · ${e.methodName}`}
          </Typography>
        </Box>
        <Box component="span" sx={{ fontWeight: 700 }}>{formatMoney(e.amount)}</Box>
      </Box>
    ))}
  </Panel>
);

const changeColor = (delta: number): string => (delta > 0 ? "error.main" : delta < 0 ? "success.main" : "text.secondary");

const signedMoney = (n: number): string => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatMoney(Math.abs(n))}`;

const ChangeList = ({ title, items }: { title: string; items: { name: string; text: string; color?: string }[] }) =>
  items.length === 0 ? null : (
    <Box sx={{ mt: 1.5 }}>
      <Typography sx={{ fontSize: 13, fontWeight: 800, color: "text.secondary" }}>{title}</Typography>
      {items.map((i) => (
        <Box key={i.name} sx={{ display: "flex", justifyContent: "space-between", gap: 2, py: 0.25, fontSize: 14 }}>
          <span>{i.name}</span>
          <Box component="span" sx={{ fontWeight: 700, color: i.color }}>
            {i.text}
          </Box>
        </Box>
      ))}
    </Box>
  );

export const ChangesPanel = ({ comparison }: { comparison: MonthComparison }) => {
  const { tokens } = useAppTheme();
  const c = comparison;
  const cell = { textAlign: "right", py: 0.5, pl: 1, whiteSpace: "nowrap" } as const;
  return (
    <Panel title="Qué cambió">
      {c.sentences.map((line) => (
        <Typography key={line} sx={{ mb: 0.75, fontSize: 15, lineHeight: 1.45 }}>
          {line}
        </Typography>
      ))}
      {c.byCategory.length > 0 && c.previousTotal > 0 && (
        <Box component="table" sx={{ width: "100%", mt: 1.5, borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <Box component="tr" sx={{ color: "text.secondary" }}>
              <Box component="th" sx={{ textAlign: "left", fontWeight: 700, py: 0.5 }}>
                Categoría
              </Box>
              <Box component="th" sx={{ ...cell, fontWeight: 700 }}>
                {c.isPartial ? "Antes" : "Mes anterior"}
              </Box>
              <Box component="th" sx={{ ...cell, fontWeight: 700 }}>
                Ahora
              </Box>
              <Box component="th" sx={{ ...cell, fontWeight: 700 }}>
                Cambio
              </Box>
            </Box>
          </thead>
          <tbody>
            {c.byCategory.map((r) => (
              <Box component="tr" key={r.categoryId ?? "none"} sx={{ borderTop: `1px solid ${tokens.line}` }}>
                <Box component="td" sx={{ py: 0.5, fontWeight: 700 }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    <Dot color={r.color} />
                    {r.name}
                  </Box>
                </Box>
                <Box component="td" sx={cell}>
                  {formatMoney(r.previous)}
                </Box>
                <Box component="td" sx={cell}>
                  {formatMoney(r.current)}
                </Box>
                <Box component="td" sx={{ ...cell, fontWeight: 700, color: changeColor(r.delta) }}>
                  {signedMoney(r.delta)}
                  {r.deltaPct !== null && ` (${Math.round(r.deltaPct)} %)`}
                </Box>
              </Box>
            ))}
          </tbody>
        </Box>
      )}
      {c.previousTotal > 0 && (
        <>
          <ChangeList
            title="Subieron"
            items={c.merchants.up.map((m) => ({ name: m.name, text: signedMoney(m.delta), color: changeColor(m.delta) }))}
          />
          <ChangeList
            title="Bajaron"
            items={c.merchants.down.map((m) => ({ name: m.name, text: signedMoney(m.delta), color: changeColor(m.delta) }))}
          />
          <ChangeList title="Nuevos" items={c.merchants.newOnes.map((m) => ({ name: m.name, text: formatMoney(m.current) }))} />
        </>
      )}
      <Typography variant="caption" sx={{ display: "block", mt: 1.5, color: "text.secondary" }}>
        {c.isPartial
          ? `Se compara con los primeros ${c.cutoffDay} días de ${c.previousLabel.replace("a estas alturas de ", "")}.`
          : `Se compara con todo ${c.previousLabel}.`}
      </Typography>
    </Panel>
  );
};
