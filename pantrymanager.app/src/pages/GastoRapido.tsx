import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Box, Button, Chip, TextField, Typography } from "@mui/material";
import api from "../api/client";
import { useOutboxSync } from "../hooks/useOutboxSync";
import { lastForMerchant, todayKey } from "../lib/expenses";
import { newId } from "../lib/id";
import { formatMoney } from "../lib/money";
import { enqueueAction, loadOutbox, loadOutboxFailures } from "../lib/outbox";
import {
  RecentExpense,
  categoryLabel,
  defaultMethod,
  loadCards,
  loadCategories,
  loadLastMethod,
  loadRecent,
  parseAmount,
  quickCategoryOptions,
  saveCards,
  saveCategories,
  saveLastMethod,
  saveRecent,
  suggestCategory,
  toRecent,
  MAX_RECENT,
} from "../lib/quickExpense";
import type { Card, Expense, ExpenseCategory, ExpenseInput } from "../types";

// El API gratuito tarda en despertar. El gasto ya está a salvo en la cola, así que no se hace esperar más que esto.
const WAIT_MS = 5000;

const labelOf = (c: Card): string => (c.last4 ? `${c.name} ·${c.last4}` : c.name);

// Chips en una sola fila con desplazamiento horizontal, para no ocupar la pantalla.
const rowSx = { display: "flex", gap: 1, overflowX: "auto", pb: 0.5 } as const;
const chipSx = { height: 44, flexShrink: 0 } as const;

interface Notice {
  severity: "success" | "info" | "error";
  text: string;
}

// Pantalla mínima para capturar un gasto en segundos. Arranca desde la caché local, así que abre sin señal.
const GastoRapido = () => {
  const navigate = useNavigate();
  const { pending, syncNow } = useOutboxSync();
  const amountRef = useRef<HTMLInputElement>(null);

  const [cards, setCards] = useState<Card[]>(loadCards);
  const [categories, setCategories] = useState<ExpenseCategory[]>(loadCategories);
  const [recent, setRecent] = useState<RecentExpense[]>(loadRecent);
  const [lastMethod, setLastMethod] = useState(loadLastMethod);
  const [offline, setOffline] = useState(false);

  const [amount, setAmount] = useState("");
  const [merchant, setMerchant] = useState("");
  // undefined: la persona no ha elegido y manda la sugerencia. Tocar un chip la fija.
  const [pickedMethod, setPickedMethod] = useState<number | null | undefined>(undefined);
  const [pickedCategory, setPickedCategory] = useState<number | undefined>(undefined);
  const [showAll, setShowAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  // Datos frescos del servidor; si falla, se queda lo guardado.
  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      api.get<Card[]>("/cards"),
      api.get<ExpenseCategory[]>("/expense-categories"),
      api.get<Expense[]>("/expenses", { params: { take: MAX_RECENT } }),
    ]).then(([c, k, e]) => {
      if (cancelled) return;
      if (c.status === "fulfilled") {
        setCards(c.value.data);
        saveCards(c.value.data);
      }
      if (k.status === "fulfilled") {
        setCategories(k.value.data);
        saveCategories(k.value.data);
      }
      if (e.status === "fulfilled") {
        const list = e.value.data.map(toRecent);
        setRecent(list);
        saveRecent(list);
      }
      setOffline([c, k, e].some((r) => r.status === "rejected"));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeCards = useMemo(() => cards.filter((c) => c.isActive), [cards]);
  const options = useMemo(() => quickCategoryOptions(recent, categories), [recent, categories]);
  const merchantOptions = useMemo(() => {
    const seen = new Set<string>();
    for (const e of recent) {
      const name = e.merchant.trim();
      if (name) seen.add(name);
    }
    return [...seen];
  }, [recent]);

  // Sugerencias: el comercio escrito manda sobre lo general, salvo lo que la persona ya tocó.
  const fallbackMethod = defaultMethod(cards, lastMethod, recent);
  const match = lastForMerchant(recent, merchant);
  const suggestedMethod =
    match && (match.cardId === null || activeCards.some((c) => c.id === match.cardId)) ? match.cardId : fallbackMethod;
  const method = pickedMethod !== undefined ? pickedMethod : suggestedMethod;
  const categoryId = pickedCategory ?? suggestCategory(recent, categories, merchant);

  const amountValue = parseAmount(amount);
  const amountError = !(amountValue > 0);
  const categoryError = categoryId === null;

  // La categoría elegida debe verse aunque no esté entre las rápidas.
  const visible = useMemo(() => {
    if (showAll) return categories;
    const selected = categories.find((c) => c.id === categoryId);
    return selected && !options.some((c) => c.id === selected.id) ? [selected, ...options] : options;
  }, [showAll, categories, options, categoryId]);

  const methodName = (cardId: number | null): string =>
    cardId === null ? "Efectivo" : cards.find((c) => c.id === cardId)?.name ?? "tarjeta";

  const submit = useCallback(async () => {
    setTouched(true);
    if (saving) return;
    setNotice(null);
    if (amountError || categoryId === null) return;

    const input: ExpenseInput = {
      date: todayKey(),
      amount: amountValue,
      merchant: merchant.trim(),
      note: null,
      categoryId,
      cardId: method,
    };

    setSaving(true);
    // Primero a la cola (queda a salvo aunque se cierre la app) y luego se intenta enviar.
    const entry = enqueueAction({ kind: "expense", body: { ...input, clientRequestId: newId() } });
    await Promise.race([syncNow(), new Promise((resolve) => setTimeout(resolve, WAIT_MS))]);
    setSaving(false);

    const failure = loadOutboxFailures().find((f) => f.entry.id === entry.id);
    if (failure) {
      setNotice({ severity: "error", text: failure.error });
      return;
    }

    const queued = loadOutbox().some((e) => e.id === entry.id);
    const cat = categories.find((c) => c.id === categoryId);
    setNotice(
      queued
        ? { severity: "info", text: "Guardado en el teléfono. Se subirá solo." }
        : {
            severity: "success",
            text: `Guardado: ${formatMoney(amountValue)} en ${cat ? categoryLabel(cat, categories) : "categoría"} con ${methodName(method)}`,
          }
    );

    const next = { cardId: method };
    setLastMethod(next);
    saveLastMethod(next);
    const list = [toRecent({ ...input, categoryId }), ...recent].slice(0, MAX_RECENT);
    setRecent(list);
    saveRecent(list);

    setAmount("");
    setMerchant("");
    setPickedMethod(undefined);
    setPickedCategory(undefined);
    setTouched(false);
    amountRef.current?.focus();
  }, [saving, amountError, amountValue, categoryId, merchant, method, syncNow, categories, cards, recent]);

  return (
    <Box
      sx={{
        maxWidth: 480,
        mx: "auto",
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        px: 2,
        pt: 2,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 2 }}>
        <Typography component="h1" sx={{ fontWeight: 800, fontSize: 22 }}>
          Gasto rápido
        </Typography>
        <Button size="small" onClick={() => navigate("/gastos")}>
          Abrir PantryApp
        </Button>
      </Box>

      <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5, flex: 1 }}>
        <TextField
          value={amount}
          autoFocus
          inputRef={amountRef}
          placeholder="0.00"
          onChange={(e) => setAmount(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submit();
            }
          }}
          error={touched && amountError}
          helperText={touched && amountError ? "Escribe un monto mayor a 0" : "Hoy"}
          slotProps={{
            htmlInput: { inputMode: "decimal", "aria-label": "Monto en pesos", enterKeyHint: "done" },
            input: { startAdornment: <Typography sx={{ fontSize: 40, fontWeight: 800, mr: 0.5 }}>$</Typography> },
          }}
          sx={{ "& input": { fontSize: 40, fontWeight: 800 } }}
        />

        <Box>
          <Typography sx={{ fontWeight: 800, fontSize: 14, mb: 1 }}>Con qué pagaste</Typography>
          <Box sx={rowSx}>
            {[null, ...activeCards.map((c) => c.id)].map((id) => (
              <Chip
                key={id ?? "cash"}
                label={id === null ? "Efectivo" : labelOf(activeCards.find((c) => c.id === id)!)}
                clickable
                color={method === id ? "primary" : "default"}
                variant={method === id ? "filled" : "outlined"}
                onClick={() => setPickedMethod(id)}
                sx={chipSx}
              />
            ))}
          </Box>
        </Box>

        <Box>
          <Typography sx={{ fontWeight: 800, fontSize: 14, mb: 1 }}>Categoría</Typography>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
            {visible.map((c) => (
              <Chip
                key={c.id}
                label={categoryLabel(c, categories)}
                clickable
                color={categoryId === c.id ? "primary" : "default"}
                variant={categoryId === c.id ? "filled" : "outlined"}
                onClick={() => setPickedCategory(c.id)}
                sx={{ height: 44 }}
              />
            ))}
            {categories.length > options.length && (
              <Chip
                label={showAll ? "Menos" : "Más…"}
                clickable
                variant="outlined"
                onClick={() => setShowAll(!showAll)}
                sx={{ height: 44 }}
              />
            )}
          </Box>
          {touched && categoryError && (
            <Typography variant="caption" sx={{ color: "error.main" }}>
              Elige una categoría
            </Typography>
          )}
        </Box>

        <TextField
          label="Comercio (opcional)"
          value={merchant}
          onChange={(e) => setMerchant(e.target.value)}
          slotProps={{ htmlInput: { list: "quick-merchants", maxLength: 120 } }}
        />
        <datalist id="quick-merchants">
          {merchantOptions.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>

        {notice && <Alert severity={notice.severity}>{notice.text}</Alert>}
        {pending > 0 && (
          <Typography variant="caption" color="text.secondary">
            {pending === 1 ? "1 gasto por subir" : `${pending} gastos por subir`}
          </Typography>
        )}
        {offline && (
          <Typography variant="caption" color="text.secondary">
            Sin conexión: usando datos guardados
          </Typography>
        )}
      </Box>

      {/* Fijo abajo para alcanzarlo con el pulgar; el fondo evita que se encime con el contenido. */}
      <Box
        sx={{
          position: "sticky",
          bottom: 0,
          py: 2,
          pb: "max(16px, env(safe-area-inset-bottom))",
          bgcolor: "background.default",
        }}
      >
        <Button
          fullWidth
          variant="contained"
          size="large"
          disabled={saving}
          onClick={() => void submit()}
          sx={{ minHeight: 56, fontSize: 18, fontWeight: 800 }}
        >
          {saving ? "Guardando…" : "Guardar"}
        </Button>
      </Box>
    </Box>
  );
};

export default GastoRapido;
