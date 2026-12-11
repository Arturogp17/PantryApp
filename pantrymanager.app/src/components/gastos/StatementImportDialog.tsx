import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { useBackToClose } from "../../hooks/useBackToClose";
import api from "../../api/client";
import { Card, CardPayment, Expense, ExpenseCategory, StatementImportRequest, StatementImportResult } from "../../types";
import { errorMessage } from "../../lib/errors";
import { CARD_COLORS, dateLabel, dayLabel, shiftDays, todayKey } from "../../lib/expenses";
import { formatMoney } from "../../lib/money";
import { parseAnyStatement } from "../../lib/statements/parse";
import { extractPdfLines } from "../../lib/statements/pdfText";
import { buildDebitDraft, buildImportDraft, buildMovementsDraft, buildPaymentDrafts, buildVoucherDraft, debitDefaultChecked, matchExistingExpenses, matchManualPayment } from "../../lib/statements/import";
import { cardEndsWith } from "../../lib/statements/banamexMovements";
import type { ExpenseDraft, ImportDraft, PaymentDraft } from "../../lib/statements/import";
import { buildMerchantHistory, suggestCategoryId } from "../../lib/statements/categorize";
import { StatementParseError } from "../../lib/statements/types";
import type { AnyStatement, DebitMovementKind, ParsedStatement } from "../../lib/statements/types";
import NewCategoryDialog from "./NewCategoryDialog";

interface Props {
  open: boolean;
  cards: Card[];
  categories: ExpenseCategory[];
  onClose: () => void;
  onImported: () => void;
  // Tarjeta creada desde el estado: la página recarga sus tarjetas.
  onCardCreated: (card: Card) => void;
  // Categoría creada desde el importador: la página recarga sus categorías.
  onCategoryCreated: (c: ExpenseCategory) => void;
}

type Step = "file" | "review" | "done";

interface CategoryOption {
  id: number;
  label: string;
}

const READ_NOTE = "El archivo se lee en tu teléfono y no se sube a ningún lado. Solo se guarda lo que confirmes.";
const CARD_KIND_LABEL: Record<Card["kind"], string> = { credit: "Crédito", debit: "Débito", voucher: "Vales" };
const BANK_NAMES: Record<AnyStatement["statement"]["bank"], string> = { banamex: "Banamex", bbva: "BBVA", vales: "Vales" };
// La tarjeta de vales solo se usa en el súper: es la categoría de respaldo cuando no hay regla ni historial.
const SUPER_CATEGORY = "super";
const plain = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
// La API entrega máximo 100 gastos por página.
const EXPENSES_PAGE = 100;
const RECENT_MAX_EXPENSES = 1500;
// El PDF de vales es acumulado y cubre meses: se piden varias páginas, hasta este tope.
const VOUCHER_MAX_EXPENSES = 500;
// Sin reglas de aprendizaje: la categoría de intereses sale siempre de las reglas por texto.
const INTEREST_MERCHANT = "Intereses y comisiones";
// Valor del select de categoría que abre el diálogo de nueva categoría.
const NEW_CATEGORY = "__nueva__";
// Etiqueta de cada renglón de débito. Local a este diálogo.
const DEBIT_KIND_LABEL: Record<DebitMovementKind, string> = {
  purchase: "Compra",
  cash: "Retiro de efectivo",
  transfer: "Transferencia",
  fee: "Comisión",
  deposit: "Depósito",
};

const bySortOrder = (a: ExpenseCategory, b: ExpenseCategory): number => a.sortOrder - b.sortOrder;

// Categorías principales y sus subcategorías, en el orden de la app.
function buildCategoryOptions(categories: ExpenseCategory[]): CategoryOption[] {
  const options: CategoryOption[] = [];
  for (const parent of categories.filter((c) => c.parentId === null).sort(bySortOrder)) {
    options.push({ id: parent.id, label: parent.name });
    for (const child of categories.filter((c) => c.parentId === parent.id).sort(bySortOrder)) {
      options.push({ id: child.id, label: `${parent.name} · ${child.name}` });
    }
  }
  return options;
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2 }}>
    <Typography sx={{ fontSize: 14, color: "text.secondary" }}>{label}</Typography>
    <Typography sx={{ fontSize: 14, fontWeight: 800, textAlign: "right" }}>{value}</Typography>
  </Box>
);

interface ExpenseRowProps {
  row: ExpenseDraft;
  on: boolean;
  // Gasto ya capturado que coincide con este renglón, si lo hay.
  existing: Expense | null;
  // Tipo del movimiento de débito; undefined en crédito.
  tag?: string;
  categoryId: number | null;
  options: CategoryOption[];
  onToggle: (on: boolean) => void;
  onCategory: (id: number | null) => void;
  onNewCategory: () => void;
}

const ExpenseRow = ({ row, on, existing, tag, categoryId, options, onToggle, onCategory, onNewCategory }: ExpenseRowProps) => {
  const missing = on && categoryId === null;
  return (
    <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1, py: 1, borderBottom: 1, borderColor: "divider", opacity: on ? 1 : 0.6 }}>
      <Checkbox
        checked={on}
        onChange={(e) => onToggle(e.target.checked)}
        slotProps={{ input: { "aria-label": `Importar ${row.merchant}` } }}
        sx={{ mt: 0.5, p: 1 }}
      />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <Typography sx={{ fontWeight: 800, fontSize: 15, overflowWrap: "anywhere" }}>{row.merchant}</Typography>
          {existing && <Chip label={`Ya capturado: ${existing.merchant} ${dayLabel(existing.date)}`} size="small" variant="outlined" />}
          {tag && <Chip label={tag} size="small" variant="outlined" />}
        </Box>
        <Typography sx={{ fontSize: 13, color: "text.secondary" }}>{`${dayLabel(row.date)} · ${formatMoney(row.amount)}`}</Typography>
        <TextField
          select
          size="small"
          fullWidth
          label="Categoría"
          value={categoryId ?? ""}
          onChange={(e) => {
            if (e.target.value === NEW_CATEGORY) {
              onNewCategory();
              return;
            }
            onCategory(e.target.value === "" ? null : Number(e.target.value));
          }}
          error={missing}
          helperText={missing ? "Elige una categoría" : " "}
          sx={{ mt: 0.5 }}
        >
          {options.map((o) => (
            <MenuItem key={o.id} value={o.id}>
              {o.label}
            </MenuItem>
          ))}
          <MenuItem value={NEW_CATEGORY}>Nueva categoría…</MenuItem>
        </TextField>
      </Box>
    </Box>
  );
};

const dayValue = (text: string): number | null => {
  const n = Number(text);
  return Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
};

// Vacío es null (sin tasa). Acepta decimales con punto, de 0 a 200.
const rateValue = (text: string): number | null => {
  if (!/^\d+(\.\d*)?$/.test(text)) return null;
  const n = Number(text);
  return n <= 200 ? n : null;
};

interface CardFromStatementProps {
  open: boolean;
  statement: AnyStatement;
  onClose: () => void;
  onCreated: (card: Card) => void;
}

// Crea una tarjeta con lo que trae el estado. De crédito lleva corte, pago y tasa; de débito no lleva nada de eso.
// Todo se puede corregir antes de guardar.
const CardFromStatementDialog = ({ open, statement, onClose, onCreated }: CardFromStatementProps) => {
  const isCredit = statement.type === "credit" || statement.type === "movements";
  const [name, setName] = useState("");
  const [bank, setBank] = useState("");
  const [last4, setLast4] = useState("");
  const [cutoff, setCutoff] = useState("");
  const [due, setDue] = useState("");
  const [rate, setRate] = useState("");
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setTouched(false);
    setSaving(false);
    setError("");
    const { bank: issuer, last4: digits } = statement.statement;
    setName(`${BANK_NAMES[issuer]} ·${digits}`);
    setBank(BANK_NAMES[issuer]);
    // La lista de movimientos puede traer solo 3 dígitos: se piden los 4.
    setLast4(digits.length === 4 ? digits : "");
    if (statement.type === "credit") {
      setCutoff(String(Number(statement.statement.periodEnd.slice(8, 10))));
      setDue(String(Number(statement.statement.dueDate.slice(8, 10))));
      setRate(statement.statement.annualRate === null ? "" : String(statement.statement.annualRate));
    } else {
      setCutoff("");
      setDue("");
      setRate("");
    }
  }, [open, statement]);

  const nameError = name.trim().length === 0;
  const last4Error = !/^[0-9]{4}$/.test(last4);
  const cutoffError = isCredit && dayValue(cutoff) === null;
  const dueError = isCredit && dayValue(due) === null;
  const rateError = isCredit && rate !== "" && rateValue(rate) === null;
  const invalid = nameError || last4Error || cutoffError || dueError || rateError;

  const submit = async () => {
    setTouched(true);
    if (invalid || saving) return;

    setSaving(true);
    setError("");
    try {
      const r = await api.post<Card>("/cards", {
        name: name.trim(),
        bank: bank.trim(),
        kind: isCredit ? "credit" : statement.type === "voucher" ? "voucher" : "debit",
        last4,
        color: CARD_COLORS[0],
        cutoffDay: isCredit ? dayValue(cutoff) : null,
        dueDay: isCredit ? dayValue(due) : null,
        annualRate: isCredit ? rateValue(rate) : null,
        isActive: true,
      });
      setSaving(false);
      onCreated(r.data);
    } catch (err) {
      setError(errorMessage(err, "No se pudo crear la tarjeta"));
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Nueva tarjeta desde el estado</DialogTitle>
      <DialogContent>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 1 }}>
          <TextField
            label="Nombre"
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            error={touched && nameError}
            helperText={touched && nameError ? "Escribe un nombre" : " "}
            slotProps={{ htmlInput: { maxLength: 80 } }}
          />
          <TextField label="Banco" value={bank} onChange={(e) => setBank(e.target.value)} slotProps={{ htmlInput: { maxLength: 40 } }} />
          <Typography sx={{ fontSize: 14, color: "text.secondary" }}>{`Tipo: ${isCredit ? "crédito" : statement.type === "voucher" ? "vales" : "débito"}`}</Typography>
          <TextField
            label="Últimos 4 dígitos"
            value={last4}
            onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
            error={touched && last4Error}
            helperText={touched && last4Error ? "Son 4 números" : " "}
            slotProps={{ htmlInput: { inputMode: "numeric" } }}
          />
          {isCredit && (
            <Box sx={{ display: "flex", gap: 1.5 }}>
              <TextField
                label="Día de corte"
                value={cutoff}
                onChange={(e) => setCutoff(e.target.value.replace(/\D/g, "").slice(0, 2))}
                error={touched && cutoffError}
                helperText={touched && cutoffError ? "De 1 a 31" : " "}
                slotProps={{ htmlInput: { inputMode: "numeric" } }}
              />
              <TextField
                label="Día de pago"
                value={due}
                onChange={(e) => setDue(e.target.value.replace(/\D/g, "").slice(0, 2))}
                error={touched && dueError}
                helperText={touched && dueError ? "De 1 a 31" : " "}
                slotProps={{ htmlInput: { inputMode: "numeric" } }}
              />
            </Box>
          )}
          {isCredit && (
            <TextField
              label="Tasa de interés anual (%)"
              value={rate}
              onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, "").slice(0, 6))}
              error={touched && rateError}
              helperText={touched && rateError ? "Escribe un porcentaje, por ejemplo 50.82" : "La toma el estado de cuenta. Puedes corregirla aquí."}
              slotProps={{ htmlInput: { inputMode: "decimal" } }}
            />
          )}
          {error && <Alert severity="error">{error}</Alert>}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2, gap: 1, justifyContent: "flex-end" }}>
        <Button onClick={onClose} disabled={saving}>
          Cancelar
        </Button>
        <Button variant="contained" onClick={() => void submit()} disabled={saving}>
          {saving ? "Guardando…" : "Guardar"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

// Cuerpo que espera PUT /cards/{id}: el mismo que arma CardDialog. Al pasar a débito o vales se quitan corte, pago y tasa.
const cardBody = (card: Card, changes: { kind?: Card["kind"]; last4?: string | null }) => {
  const kind = changes.kind ?? card.kind;
  const credit = kind === "credit";
  return {
    name: card.name,
    bank: card.bank,
    kind,
    last4: changes.last4 !== undefined ? changes.last4 : card.last4 || null,
    color: card.color,
    cutoffDay: credit ? card.cutoffDay : null,
    dueDay: credit ? card.dueDay : null,
    annualRate: credit ? card.annualRate : null,
    isActive: card.isActive,
  };
};

const StatementImportDialog = ({ open, cards, categories, onClose, onImported, onCardCreated, onCategoryCreated }: Props) => {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
  const inputRef = useRef<HTMLInputElement>(null);

  const [createdCards, setCreatedCards] = useState<Card[]>([]);

  // Las tarjetas recién creadas se suman mientras la página recarga la lista.
  // Las editadas desde aquí (tipo o terminación) reemplazan a la de la lista hasta que la página recargue.
  const knownCards = useMemo(
    () => [
      ...cards.map((c) => createdCards.find((x) => x.id === c.id) ?? c),
      ...createdCards.filter((c) => !cards.some((x) => x.id === c.id)),
    ],
    [cards, createdCards]
  );
  const creditCards = useMemo(() => knownCards.filter((c) => c.kind === "credit" && c.isActive), [knownCards]);
  const debitCards = useMemo(() => knownCards.filter((c) => c.kind === "debit" && c.isActive), [knownCards]);
  const voucherCards = useMemo(() => knownCards.filter((c) => c.kind === "voucher" && c.isActive), [knownCards]);
  const options = useMemo(() => buildCategoryOptions(categories), [categories]);

  const [step, setStep] = useState<Step>("file");
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState("");
  // Texto que leyó pdf.js, solo para copiarlo si la lectura falla. Vive mientras el diálogo esté abierto.
  const [readLines, setReadLines] = useState<string[]>([]);
  const [copyNote, setCopyNote] = useState("");
  const [statement, setStatement] = useState<AnyStatement | null>(null);
  const [cardId, setCardId] = useState<number | null>(null);
  // Tarjeta de otro tipo que el usuario quiere convertir; null si no hay ninguna elegida.
  const [convertCard, setConvertCard] = useState<Card | null>(null);
  const [cardSaving, setCardSaving] = useState(false);
  const [cardError, setCardError] = useState("");

  // Vistas por tipo de estado. Crédito sigue igual; débito solo trae gastos.
  const parsed = statement?.type === "credit" ? statement.statement : null;
  const debit = statement?.type === "debit" ? statement.statement : null;
  const movements = statement?.type === "movements" ? statement.statement : null;
  const debitOuts = debit ? debit.movements.filter((m) => m.direction === "out") : [];
  const debitDeposits = debit ? debit.movements.filter((m) => m.direction === "in") : [];
  const voucher = statement?.type === "voucher" ? statement.statement : null;
  const voucherOuts = voucher ? voucher.movements.filter((m) => m.direction === "out") : [];
  const voucherDeposits = voucher ? voucher.movements.filter((m) => m.direction === "in") : [];
  const accountCards = debit ? debitCards : voucher ? voucherCards : creditCards;

  const [draft, setDraft] = useState<ImportDraft | null>(null);
  const [expensesLoaded, setExpensesLoaded] = useState(false);
  const [expensesLoading, setExpensesLoading] = useState(false);
  const [expensesError, setExpensesError] = useState("");
  const [captured, setCaptured] = useState<Map<string, Expense>>(new Map());
  const [picked, setPicked] = useState<Record<string, number | null>>({});
  // Los planes no tienen fila de revisión que esperar, así que sin valor cuentan como marcados.
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  // Abonos del estado o de la lista (solo crédito) y los pagos que ya hay registrados de la tarjeta.
  const [paymentDrafts, setPaymentDrafts] = useState<PaymentDraft[]>([]);
  const [paymentOn, setPaymentOn] = useState<Record<string, boolean>>({});
  const [existingPayments, setExistingPayments] = useState<CardPayment[]>([]);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [result, setResult] = useState<StatementImportResult | null>(null);
  const [cardFormOpen, setCardFormOpen] = useState(false);
  // Renglón (importKey) que pidió una categoría nueva; null si el diálogo está cerrado.
  const [newCategoryKey, setNewCategoryKey] = useState<string | null>(null);

  const resetAll = useCallback(() => {
    setStep("file");
    setReading(false);
    setFileError("");
    setReadLines([]);
    setCopyNote("");
    setStatement(null);
    setCardId(null);
    setConvertCard(null);
    setCardSaving(false);
    setCardError("");
    setDraft(null);
    setExpensesLoaded(false);
    setExpensesLoading(false);
    setExpensesError("");
    setCaptured(new Map());
    setPicked({});
    setChecked({});
    setPaymentDrafts([]);
    setPaymentOn({});
    setExistingPayments([]);
    setSaving(false);
    setSaveError("");
    setResult(null);
    setCreatedCards([]);
    setCardFormOpen(false);
    setNewCategoryKey(null);
  }, []);

  // Al cerrar también se borra el texto leído: el componente sigue montado entre aperturas.
  useEffect(() => {
    if (open) resetAll();
    else {
      setReadLines([]);
      setCopyNote("");
    }
  }, [open, resetAll]);

  const selectedCard = accountCards.find((c) => c.id === cardId) ?? null;
  const noCardMatches = statement !== null && !accountCards.some((c) => cardEndsWith(c.last4, statement.statement.last4));
  // Tarjeta activa con esa terminación pero de otro tipo (p. ej. la de débito registrada como crédito).
  const wrongKindCard =
    statement !== null && noCardMatches
      ? knownCards.find((c) => c.isActive && !accountCards.includes(c) && cardEndsWith(c.last4, statement.statement.last4)) ?? null
      : null;
  const statementDigits = statement?.statement.last4 ?? "";
  const targetKind: Card["kind"] = debit ? "debit" : "voucher";
  // Solo débito y vales: un estado de crédito no se pasa a una tarjeta de débito.
  const canConvert = statement !== null && (debit !== null || voucher !== null);
  const otherCards = canConvert
    ? [
        ...(wrongKindCard ? [wrongKindCard] : []),
        ...knownCards.filter((c) => c.isActive && c.kind !== targetKind && c.id !== wrongKindCard?.id),
      ]
    : [];
  // Con 4 dígitos exactos se puede corregir la terminación; la lista de movimientos a veces trae 3.
  const digitsExact = /^[0-9]{4}$/.test(statementDigits);
  const convertLast4Changes = convertCard !== null && digitsExact && convertCard.last4 !== statementDigits;
  const needsLast4Update = selectedCard !== null && digitsExact && !cardEndsWith(selectedCard.last4, statementDigits);
  const statementKindLabel = debit ? "débito" : voucher ? "vales" : "crédito";
  const isOn = (key: string): boolean => checked[key] ?? true;

  const chooseFile = async (file: File) => {
    setReading(true);
    setFileError("");
    setReadLines([]);
    setCopyNote("");
    setStatement(null);
    setCardId(null);
    setConvertCard(null);
    setCardError("");
    try {
      const lines = await extractPdfLines(file);
      setReadLines(lines);
      const s = parseAnyStatement(lines);
      setStatement(s);
      const accounts = s.type === "debit" ? debitCards : s.type === "voucher" ? voucherCards : creditCards;
      const match = accounts.find((c) => cardEndsWith(c.last4, s.statement.last4));
      setCardId(match ? match.id : null);
    } catch (err) {
      setFileError(
        err instanceof StatementParseError
          ? err.message
          : "No se pudo leer el archivo. Revisa que sea un estado de cuenta de Banamex o BBVA, un envío de movimientos de Banamex o un resumen de movimientos de vales."
      );
    } finally {
      setReading(false);
    }
  };

  const copyReadText = async () => {
    try {
      await navigator.clipboard.writeText(readLines.join("\n"));
      setCopyNote("Texto copiado. Revisa que no tenga datos que no quieras compartir antes de enviarlo.");
    } catch {
      setCopyNote("No se pudo copiar el texto. Intenta de nuevo.");
    }
  };

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Se vacía para que volver a elegir el mismo archivo también dispare el cambio.
    e.target.value = "";
    if (file) void chooseFile(file);
  };

  // Guarda los cambios de una tarjeta existente y la deja seleccionada.
  const saveCardChanges = async (card: Card, changes: { kind?: Card["kind"]; last4?: string | null }) => {
    if (cardSaving) return;
    setCardSaving(true);
    setCardError("");
    try {
      const body = cardBody(card, changes);
      const updated = (await api.put<Card>(`/cards/${card.id}`, body)).data;
      setCreatedCards((prev) => [...prev.filter((c) => c.id !== updated.id), updated]);
      setCardId(updated.id);
      setConvertCard(null);
      onCardCreated(updated);
    } catch (err) {
      setCardError(errorMessage(err, "No se pudo actualizar la tarjeta"));
    } finally {
      setCardSaving(false);
    }
  };

  const onCardFormCreated = (card: Card) => {
    setCreatedCards((prev) => [...prev, card]);
    setCardId(card.id);
    setCardFormOpen(false);
    onCardCreated(card);
  };

  const onCategoryFormCreated = (c: ExpenseCategory) => {
    const key = newCategoryKey;
    if (key !== null) setPicked((prev) => ({ ...prev, [key]: c.id }));
    setNewCategoryKey(null);
    onCategoryCreated(c);
  };

  // Gastos ya capturados de la tarjeta en el periodo (con margen de días) y gastos recientes para proponer categoría.
  const loadExpenses = async (card: Card, built: ImportDraft) => {
    if (!statement) return;
    const period = statement.statement;
    setExpensesLoading(true);
    setExpensesError("");
    try {
      const capturedParams = {
        from: shiftDays(period.periodStart, -3),
        to: shiftDays(period.periodEnd, 4),
        cardId: card.id,
      };
      // Vales abarca meses: se pagina porque la API corta en 100 por llamada.
      const fetchCaptured = async (): Promise<Expense[]> => {
        if (statement.type !== "voucher") return (await api.get<Expense[]>("/expenses", { params: { ...capturedParams, take: 100 } })).data;
        const all: Expense[] = [];
        while (all.length < VOUCHER_MAX_EXPENSES) {
          const page = (await api.get<Expense[]>("/expenses", { params: { ...capturedParams, skip: all.length, take: EXPENSES_PAGE } })).data;
          all.push(...page);
          if (page.length < EXPENSES_PAGE) break;
        }
        return all;
      };
      // Últimos 12 meses para el historial de comercios (la API corta en 100 por llamada).
      const fetchRecent = async (): Promise<Expense[]> => {
        const from = shiftDays(todayKey(), -365);
        const all: Expense[] = [];
        while (all.length < RECENT_MAX_EXPENSES) {
          const page = (await api.get<Expense[]>("/expenses", { params: { from, skip: all.length, take: EXPENSES_PAGE } })).data;
          all.push(...page);
          if (page.length < EXPENSES_PAGE) break;
        }
        return all;
      };
      const wantsPayments = statement.type === "credit" || statement.type === "movements";
      const [recentData, capturedData, paymentsRes] = await Promise.all([
        fetchRecent(),
        fetchCaptured(),
        wantsPayments ? api.get<CardPayment[]>("/card-payments", { params: { cardId: card.id } }) : Promise.resolve(null),
      ]);
      setExistingPayments(paymentsRes?.data ?? []);

      const matches = matchExistingExpenses(built.expenses, capturedData, card);
      const history = buildMerchantHistory(recentData);
      const superId = categories.find((c) => c.parentId === null && plain(c.name) === SUPER_CATEGORY)?.id ?? null;
      const nextPicked: Record<string, number | null> = {};
      const nextChecked: Record<string, boolean> = {};
      // En débito, el renglón i corresponde al movimiento de salida i.
      built.expenses.forEach((d, i) => {
        // Un gasto ya capturado conserva su categoría; si no, historial y reglas.
        const capturedCategory = matches.get(d.importKey)?.categoryId;
        nextPicked[d.importKey] = d.isInterest
          ? suggestCategoryId(INTEREST_MERCHANT, categories, new Map())
          : capturedCategory !== undefined && categories.some((c) => c.id === capturedCategory)
            ? capturedCategory
            : suggestCategoryId(d.merchant, categories, history) ?? (statement.type === "voucher" ? superId : null);
        // Solo en débito el renglón i corresponde al movimiento de salida i.
        const movement = statement.type === "debit" ? debitOuts[i] : undefined;
        const defaultOn = movement ? debitDefaultChecked(movement) : true;
        nextChecked[d.importKey] = defaultOn && !matches.has(d.importKey);
      });

      setPicked(nextPicked);
      setChecked((prev) => ({ ...prev, ...nextChecked }));
      setCaptured(matches);
      setExpensesLoaded(true);
    } catch (err) {
      setExpensesError(errorMessage(err, "No se pudieron cargar los gastos ya capturados"));
    } finally {
      setExpensesLoading(false);
    }
  };

  const startReview = () => {
    if (!statement || !selectedCard) return;
    const built: ImportDraft =
      statement.type === "credit"
        ? buildImportDraft(statement.statement)
        : statement.type === "movements"
          ? buildMovementsDraft(statement.statement)
          : statement.type === "voucher"
            ? { expenses: buildVoucherDraft(statement.statement), installments: [], skippedInstallments: [], skippedLineCount: 0 }
            : { expenses: buildDebitDraft(statement.statement), installments: [], skippedInstallments: [], skippedLineCount: 0 };
    setDraft(built);
    // La clave usa la terminación guardada de la tarjeta, igual en la lista de movimientos y en el estado.
    const paymentLines = statement.type === "credit" || statement.type === "movements" ? statement.statement.lines : [];
    const payments = buildPaymentDrafts(selectedCard.last4 ?? statement.statement.last4, paymentLines);
    setPaymentDrafts(payments);
    setPaymentOn(Object.fromEntries(payments.map((p) => [p.importKey, p.selected])));
    setExistingPayments([]);
    setPicked({});
    setChecked({});
    setCaptured(new Map());
    setExpensesLoaded(false);
    setExpensesError("");
    setStep("review");
    void loadExpenses(selectedCard, built);
  };

  const setExpenseOn = (key: string, on: boolean) => setChecked((prev) => ({ ...prev, [key]: on }));

  const setAllExpenses = (on: boolean) => {
    if (!draft) return;
    setChecked((prev) => {
      const next = { ...prev };
      for (const d of draft.expenses) next[d.importKey] = on && !captured.has(d.importKey);
      return next;
    });
  };

  const expenseRows = expensesLoaded && draft ? draft.expenses : [];
  const selectedExpenses = expenseRows.filter((d) => isOn(d.importKey));
  const selectedPlans = draft ? draft.installments.filter((p) => isOn(p.importKey)) : [];
  const selectedPayments = paymentDrafts.filter((p) => paymentOn[p.importKey] ?? p.selected);
  // Vista previa de qué pago manual se actualizaría; el servidor aplica la misma regla.
  const paymentMatches = useMemo(() => {
    const claimed = new Set<number>();
    const map = new Map<string, CardPayment>();
    for (const p of paymentDrafts) {
      if (!(paymentOn[p.importKey] ?? p.selected)) continue;
      const found = matchManualPayment(p, existingPayments, claimed);
      if (found) {
        claimed.add(found.id);
        map.set(p.importKey, found);
      }
    }
    return map;
  }, [paymentDrafts, paymentOn, existingPayments]);
  const missingCategory = selectedExpenses.some((d) => (picked[d.importKey] ?? null) === null);
  const canImport =
    !saving &&
    expensesLoaded &&
    selectedExpenses.length + selectedPlans.length + selectedPayments.length > 0 &&
    !missingCategory;

  const importNow = async () => {
    if (!statement || !draft || cardId === null || !canImport) return;

    const expenses: StatementImportRequest["expenses"] = [];
    for (const d of draft.expenses) {
      if (!isOn(d.importKey)) continue;
      const categoryId = picked[d.importKey] ?? null;
      if (categoryId === null) return;
      expenses.push({
        importKey: d.importKey,
        date: d.date,
        amount: d.amount,
        merchant: d.merchant,
        categoryId,
        note: d.note,
      });
    }

    const installments: StatementImportRequest["installments"] = selectedPlans.map((p) => ({
      importKey: p.importKey,
      name: p.name,
      totalAmount: p.totalAmount,
      months: p.months,
      firstPaymentDate: p.firstPaymentDate,
      categoryId: null,
      note: null,
      monthlyPayment: p.monthlyPayment,
      interestRate: p.interestRate,
    }));

    const body: StatementImportRequest = {
      cardId,
      movementsOnly: movements !== null,
      statement:
        parsed === null
          ? null
          : {
              periodStart: parsed.periodStart,
              periodEnd: parsed.periodEnd,
              dueDate: parsed.dueDate,
              payToAvoidInterest: parsed.payToAvoidInterest,
              minimumPayment: parsed.minimumPayment,
              minimumPlusInstallments: parsed.minimumPlusInstallments,
              totalBalance: parsed.totalBalance,
              regularBalance: parsed.regularBalance,
              installmentBalance: parsed.installmentBalance,
              creditLimit: parsed.creditLimit,
              availableCredit: parsed.availableCredit,
              annualRate: parsed.annualRate,
            },
      installments,
      expenses,
      payments: selectedPayments.map((p) => ({
        importKey: p.importKey,
        date: p.date,
        amount: p.amount,
        description: p.description || null,
      })),
    };

    setSaving(true);
    setSaveError("");
    try {
      const r = await api.post<StatementImportResult>("/statements/import", body);
      setResult(r.data);
      setStep("done");
    } catch (err) {
      setSaveError(errorMessage(err, movements ? "No se pudieron importar los movimientos" : "No se pudo importar el estado de cuenta"));
    } finally {
      setSaving(false);
    }
  };

  // Si ya se importó, avisa a la página para que recargue antes de cerrar.
  const finish = () => {
    if (saving) return;
    if (result) onImported();
    onClose();
  };

  const retryExpenses = () => {
    if (!statement || !selectedCard || !draft) return;
    void loadExpenses(selectedCard, draft);
  };

  useBackToClose(open, finish);

  return (
    <Dialog open={open} onClose={finish} fullScreen={fullScreen} fullWidth maxWidth="sm">
      <DialogTitle>Importar estado de cuenta</DialogTitle>
      <DialogContent>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 1 }}>
          {step === "file" && (
            <>
              <Typography sx={{ fontSize: 14, color: "text.secondary" }}>{READ_NOTE}</Typography>

              <Box>
                <Button variant="contained" fullWidth disabled={reading} onClick={() => inputRef.current?.click()}>
                  Elegir PDF del estado o de movimientos
                </Button>
                <input ref={inputRef} type="file" accept="application/pdf" hidden onChange={onFileChange} />
              </Box>

              {reading && <Typography sx={{ fontWeight: 700 }}>Leyendo el estado…</Typography>}
              {fileError && <Alert severity="error">{fileError}</Alert>}
              {fileError && readLines.length > 0 && (
                <Box>
                  <Button variant="text" onClick={() => void copyReadText()}>
                    Copiar texto leído
                  </Button>
                  {copyNote && <Typography sx={{ fontSize: 13, color: "text.secondary" }}>{copyNote}</Typography>}
                </Box>
              )}

              {statement && !reading && (
                <>
                  <Typography sx={{ fontSize: 14 }}>
                    {voucher
                      ? `Movimientos de la tarjeta de vales ·${voucher.last4} del ${dateLabel(voucher.periodStart)} al ${dateLabel(voucher.periodEnd)}.`
                      : debit
                      ? `Cuenta de débito de ${BANK_NAMES[debit.bank]}, periodo al ${dateLabel(debit.periodEnd)}.`
                      : movements
                        ? `Movimientos de ${BANK_NAMES[movements.bank]} ·${movements.last4} antes del corte, pedidos el ${dateLabel(movements.periodEnd)}.`
                        : `Estado de ${BANK_NAMES[statement.statement.bank]} con corte ${dateLabel(statement.statement.periodEnd)}.`}
                  </Typography>
                  <Box>
                    <Typography sx={{ fontWeight: 800, fontSize: 14, mb: 1 }}>{debit ? "Tarjeta de débito" : voucher ? "Tarjeta de vales" : "Tarjeta de crédito"}</Typography>
                    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                      {accountCards.map((c) => (
                        <Chip
                          key={c.id}
                          label={c.last4 ? `${c.name} ·${c.last4}` : c.name}
                          clickable
                          color={cardId === c.id ? "primary" : "default"}
                          variant={cardId === c.id ? "filled" : "outlined"}
                          onClick={() => {
                            setCardId(c.id);
                            setConvertCard(null);
                            setCardError("");
                          }}
                          sx={{ height: 44 }}
                        />
                      ))}
                    </Box>
                    {needsLast4Update && selectedCard && (
                      <Button size="small" sx={{ mt: 0.5 }} disabled={cardSaving} onClick={() => void saveCardChanges(selectedCard, { last4: statementDigits })}>
                        {`Actualizar terminación a ${statementDigits}`}
                      </Button>
                    )}
                    {wrongKindCard && (
                      // No se ofrece crear tarjeta: duplicaría la que ya existe con otro tipo.
                      <Alert severity="warning" sx={{ mt: 1.5 }}>
                        {`Tu tarjeta ${wrongKindCard.name}${wrongKindCard.last4 ? ` ·${wrongKindCard.last4}` : ""} termina en ${statement.statement.last4} pero está registrada como ${CARD_KIND_LABEL[wrongKindCard.kind].toLowerCase()}. ${
                          canConvert
                            ? `Elígela abajo en «¿Tu tarjeta no aparece?» para cambiarla a ${statementKindLabel}.`
                            : `Este archivo es de ${statementKindLabel}: cámbiale el tipo en Tarjetas (toca la tarjeta para editarla) y vuelve a importar.`
                        }`}
                      </Alert>
                    )}
                    {noCardMatches && !wrongKindCard && (
                      <>
                        <Alert severity="warning" sx={{ mt: 1.5 }}>
                          {debit && debitCards.length === 0
                            ? "No tienes tarjetas de débito registradas."
                            : `Ninguna tarjeta termina en ${statement.statement.last4}. Elige una o agrégala en Tarjetas.`}
                        </Alert>
                        <Button variant="outlined" fullWidth sx={{ mt: 1, minHeight: 44 }} onClick={() => setCardFormOpen(true)}>
                          Crear tarjeta con los datos del estado
                        </Button>
                      </>
                    )}
                    {otherCards.length > 0 && (
                      <Box sx={{ mt: 2 }}>
                        <Typography sx={{ fontWeight: 800, fontSize: 14, mb: 1 }}>¿Tu tarjeta no aparece?</Typography>
                        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                          {otherCards.map((c) => (
                            <Chip
                              key={c.id}
                              label={`${c.last4 ? `${c.name} ·${c.last4}` : c.name} (${CARD_KIND_LABEL[c.kind].toLowerCase()})`}
                              clickable
                              color={convertCard?.id === c.id ? "primary" : "default"}
                              variant="outlined"
                              onClick={() => {
                                setConvertCard(c);
                                setCardError("");
                              }}
                              sx={{ height: 44 }}
                            />
                          ))}
                        </Box>
                        {convertCard && (
                          <Alert severity="info" sx={{ mt: 1.5 }}>
                            {`Se guardará ${convertCard.name} como tarjeta de ${statementKindLabel}${convertLast4Changes ? ` y con terminación ${statementDigits}` : ""}. Al ser de ${statementKindLabel} pierde el corte, el pago y la tasa. Si esta tarjeta tiene estados de cuenta de crédito o meses sin intereses, no la cambies.`}
                            <Box sx={{ mt: 1 }}>
                              <Button
                                variant="contained"
                                size="small"
                                disabled={cardSaving}
                                onClick={() => void saveCardChanges(convertCard, { kind: targetKind, last4: convertLast4Changes ? statementDigits : undefined })}
                              >
                                {cardSaving ? "Guardando…" : "Cambiar y usarla"}
                              </Button>
                            </Box>
                          </Alert>
                        )}
                      </Box>
                    )}
                    {cardError && (
                      <Alert severity="error" sx={{ mt: 1.5 }}>
                        {cardError}
                      </Alert>
                    )}
                    <CardFromStatementDialog
                      open={cardFormOpen}
                      statement={statement}
                      onClose={() => setCardFormOpen(false)}
                      onCreated={onCardFormCreated}
                    />
                  </Box>
                  <Button variant="contained" fullWidth disabled={!selectedCard} onClick={startReview}>
                    {movements ? "Revisar movimientos" : "Revisar estado"}
                  </Button>
                </>
              )}
            </>
          )}

          {step === "review" && statement && (
            <>
              {parsed && (
                <>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                    <Fact label="Banco" value={BANK_NAMES[parsed.bank]} />
                    <Fact label="Periodo" value={`${dateLabel(parsed.periodStart)} al ${dateLabel(parsed.periodEnd)}`} />
                    <Fact label="Fecha límite" value={dateLabel(parsed.dueDate)} />
                    <Fact label="Pago para no generar intereses" value={formatMoney(parsed.payToAvoidInterest)} />
                    <Fact label="Pago mínimo" value={formatMoney(parsed.minimumPayment)} />
                    <Fact label="Saldo total" value={parsed.totalBalance === null ? "No aparece" : formatMoney(parsed.totalBalance)} />
                  </Box>

                  {parsed.reconciles ? (
                    <Alert severity="success">Los movimientos suman lo mismo que el estado</Alert>
                  ) : (
                    <Alert severity="warning">
                      {parsed.printedCharges === null
                        ? `No cuadra: leí ${formatMoney(parsed.readCharges)} de cargos y el estado no trae el total. Revisa antes de importar.`
                        : `No cuadra: leí ${formatMoney(parsed.readCharges)} de cargos y el estado dice ${formatMoney(parsed.printedCharges)}. Revisa antes de importar.`}
                    </Alert>
                  )}
                </>
              )}

              {movements && draft && (
                <>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                    <Fact label="Banco" value={BANK_NAMES[movements.bank]} />
                    <Fact label="Movimientos" value={`${dateLabel(movements.periodStart)} al ${dateLabel(movements.periodEnd)}`} />
                  </Box>
                  <Alert severity="info">
                    Es la lista antes de la fecha de corte. Cuando importes el estado de cuenta, estos gastos saldrán como ya capturados y no se duplican. Si pides la lista otra vez, solo se agregan los movimientos nuevos.
                  </Alert>
                  {draft.skippedLineCount > 0 && (
                    <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
                      {`${draft.skippedLineCount} renglones no se importan como gasto: mensualidades de planes a meses, que llegan con el estado de cuenta.`}
                    </Typography>
                  )}
                </>
              )}

              {voucher && (
                <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                  <Fact label="Tarjeta" value={`Vales ·${voucher.last4}`} />
                  <Fact label="Movimientos" value={`${dateLabel(voucher.periodStart)} al ${dateLabel(voucher.periodEnd)}`} />
                  <Fact label="Compras" value={`${voucherOuts.length} por ${formatMoney(voucherOuts.reduce((sum, m) => sum + m.amount, 0))}`} />
                  <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
                    {`Depósitos: ${voucherDeposits.length} por ${formatMoney(voucherDeposits.reduce((sum, m) => sum + m.amount, 0))}. No se importan; el saldo de vales sale del ingreso que registraste.`}
                  </Typography>
                </Box>
              )}

              {debit && (
                <>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                    <Fact label="Cuenta" value={`${BANK_NAMES[debit.bank]} débito`} />
                    <Fact label="Periodo" value={`${dateLabel(debit.periodStart)} al ${dateLabel(debit.periodEnd)}`} />
                    <Fact label="Saldo inicial" value={formatMoney(debit.openingBalance)} />
                    <Fact label="Saldo al corte" value={formatMoney(debit.closingBalance)} />
                  </Box>

                  {debit.reconciles ? (
                    <Alert severity="success">Los movimientos cuadran con el estado</Alert>
                  ) : (
                    <Alert severity="warning">
                      {debit.printedOut === null
                        ? `No cuadra: leí ${formatMoney(debit.readOut)} en retiros y el estado no trae el total. Revisa antes de importar.`
                        : `No cuadra: leí ${formatMoney(debit.readOut)} en retiros y el estado dice ${formatMoney(debit.printedOut)}. Revisa antes de importar.`}
                    </Alert>
                  )}
                </>
              )}

              {parsed && (
                <Box>
                  <Typography sx={{ fontWeight: 800, fontSize: 14, mb: 0.5 }}>Planes a meses</Typography>
                  {draft && draft.installments.length === 0 && (
                    <Typography sx={{ fontSize: 14, color: "text.secondary" }}>No hay planes para importar.</Typography>
                  )}
                  {draft?.installments.map((p) => {
                    const on = isOn(p.importKey);
                    return (
                      <Box
                        key={p.importKey}
                        sx={{ display: "flex", alignItems: "flex-start", gap: 1, py: 1, borderBottom: 1, borderColor: "divider", opacity: on ? 1 : 0.6 }}
                      >
                        <Checkbox
                          checked={on}
                          onChange={(e) => setExpenseOn(p.importKey, e.target.checked)}
                          slotProps={{ input: { "aria-label": `Importar plan ${p.name}` } }}
                          sx={{ mt: 0.5, p: 1 }}
                        />
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Typography sx={{ fontWeight: 800, fontSize: 15, overflowWrap: "anywhere" }}>{p.name}</Typography>
                          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
                            {`${p.paidCount} de ${p.months} mensualidades pagadas`}
                          </Typography>
                          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
                            {`mensualidad ${formatMoney(p.monthlyAmount)} · faltan ${formatMoney(p.pendingBalance)}`}
                          </Typography>
                          {p.interestRate !== null && (
                            <Typography sx={{ fontSize: 13, fontWeight: 700, color: "warning.dark" }}>
                              {`con intereses, ${p.interestRate} % anual`}
                            </Typography>
                          )}
                        </Box>
                      </Box>
                    );
                  })}
                  {draft?.skippedInstallments.map((s, i) => (
                    <Typography key={`${s.name}-${i}`} sx={{ fontSize: 13, color: "text.secondary", mt: 1 }}>
                      {`No se importa ${s.name}: ${s.reason}.`}
                    </Typography>
                  ))}
                </Box>
              )}

              <Box>
                <Typography sx={{ fontWeight: 800, fontSize: 14, mb: 0.5 }}>Gastos</Typography>
                {expensesLoading && <Typography sx={{ fontSize: 14, color: "text.secondary" }}>Buscando gastos ya capturados…</Typography>}
                {expensesError && (
                  <Alert
                    severity="error"
                    action={
                      <Button color="inherit" size="small" onClick={retryExpenses}>
                        Reintentar
                      </Button>
                    }
                  >
                    {expensesError}
                  </Alert>
                )}
                {expensesLoaded && draft && (
                  <>
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, flexWrap: "wrap" }}>
                      <Typography sx={{ fontSize: 14, fontWeight: 700 }}>
                        {`${selectedExpenses.length} seleccionados de ${draft.expenses.length}`}
                      </Typography>
                      <Box sx={{ display: "flex", gap: 0.5 }}>
                        <Button size="small" onClick={() => setAllExpenses(true)}>
                          Marcar todos
                        </Button>
                        <Button size="small" onClick={() => setAllExpenses(false)}>
                          Quitar todos
                        </Button>
                      </Box>
                    </Box>
                    {draft.expenses.map((d, i) => {
                      const movement = debit ? debitOuts[i] : undefined;
                      return (
                        <ExpenseRow
                          key={d.importKey}
                          row={d}
                          on={isOn(d.importKey)}
                          existing={captured.get(d.importKey) ?? null}
                          tag={movement ? DEBIT_KIND_LABEL[movement.kind] : undefined}
                          categoryId={picked[d.importKey] ?? null}
                          options={options}
                          onToggle={(on) => setExpenseOn(d.importKey, on)}
                          onCategory={(id) => setPicked((prev) => ({ ...prev, [d.importKey]: id }))}
                          onNewCategory={() => setNewCategoryKey(d.importKey)}
                        />
                      );
                    })}
                    {debit && (
                      <>
                        <Typography sx={{ fontSize: 13, color: "text.secondary", mt: 1 }}>
                          Los retiros de efectivo y las transferencias vienen desmarcados: márcalos solo si fueron un gasto (por ejemplo, pagarle a alguien un servicio). Los pagos a tus tarjetas regístralos en Registrar pago.
                        </Typography>
                        <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
                          {`Depósitos del periodo: ${debitDeposits.length} por ${formatMoney(debitDeposits.reduce((s, m) => s + m.amount, 0))}`}
                        </Typography>
                      </>
                    )}
                  </>
                )}
              </Box>

              {expensesLoaded && paymentDrafts.length > 0 && (
                <Box>
                  <Typography sx={{ fontWeight: 800, fontSize: 14, mb: 0.5 }}>{`Pagos a la tarjeta (${paymentDrafts.length})`}</Typography>
                  {paymentDrafts.map((p) => {
                    const on = paymentOn[p.importKey] ?? p.selected;
                    const match = paymentMatches.get(p.importKey);
                    return (
                      <Box
                        key={p.importKey}
                        sx={{ display: "flex", alignItems: "flex-start", gap: 1, py: 1, borderBottom: 1, borderColor: "divider", opacity: on ? 1 : 0.6 }}
                      >
                        <Checkbox
                          checked={on}
                          onChange={(e) => setPaymentOn((prev) => ({ ...prev, [p.importKey]: e.target.checked }))}
                          slotProps={{ input: { "aria-label": `Importar pago del ${dateLabel(p.date)}` } }}
                          sx={{ mt: 0.5, p: 1 }}
                        />
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Typography sx={{ fontWeight: 800, fontSize: 15 }}>{`${formatMoney(p.amount)} · ${dateLabel(p.date)}`}</Typography>
                          <Typography sx={{ fontSize: 13, color: "text.secondary", overflowWrap: "anywhere" }}>{p.description}</Typography>
                          {on && (
                            <Typography sx={{ fontSize: 13, fontWeight: 700, color: match ? "warning.dark" : "text.secondary" }}>
                              {match ? `Coincide con tu pago del ${dateLabel(match.date)}: se cambia la fecha` : "Se agrega como pago"}
                            </Typography>
                          )}
                        </Box>
                      </Box>
                    );
                  })}
                  <Typography sx={{ fontSize: 13, color: "text.secondary", mt: 1 }}>
                    Si ya habías registrado el pago con el mismo monto, solo se cambia su fecha. Los pagos ya importados se omiten.
                  </Typography>
                </Box>
              )}

              {saveError && <Alert severity="error">{saveError}</Alert>}
            </>
          )}

          <NewCategoryDialog
            open={newCategoryKey !== null}
            parent={null}
            categories={categories}
            onClose={() => setNewCategoryKey(null)}
            onCreated={onCategoryFormCreated}
          />

          {step === "done" && result && (
            <Alert severity="success">
              {`Se importaron ${result.expensesCreated} gastos (${result.expensesSkipped} ya estaban) y ${result.plansCreated} planes (${result.plansSkipped} ya estaban).${
                result.paymentsCreated + result.paymentsMatched > 0
                  ? ` Pagos: ${result.paymentsCreated} agregados y ${result.paymentsMatched} con fecha actualizada.`
                  : ""
              }`}
            </Alert>
          )}
        </Box>
      </DialogContent>

      <DialogActions sx={{ px: 3, pb: 2, gap: 1, justifyContent: "space-between" }}>
        {step === "file" && (
          <Button onClick={finish} disabled={reading}>
            Cancelar
          </Button>
        )}
        {step === "review" && (
          <>
            <Button onClick={resetAll} disabled={saving || expensesLoading}>
              Elegir otro archivo
            </Button>
            <Button variant="contained" onClick={importNow} disabled={!canImport}>
              {saving
                ? "Importando…"
                : debit || movements || voucher
                  ? `Importar ${selectedExpenses.length} gastos`
                  : `Importar ${selectedExpenses.length} gastos y ${selectedPlans.length} planes`}
            </Button>
          </>
        )}
        {step === "done" && (
          <Button variant="contained" onClick={finish} sx={{ ml: "auto" }}>
            Cerrar
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default StatementImportDialog;
