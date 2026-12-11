import { useEffect, useState } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from "@mui/material";
import { useBackToClose } from "../../hooks/useBackToClose";
import api from "../../api/client";
import { Card } from "../../types";
import { errorMessage } from "../../lib/errors";
import { todayKey } from "../../lib/expenses";
import { roundMoney } from "../../lib/money";

interface Props {
  open: boolean;
  card: Card | null;
  onClose: () => void;
  onSaved: (card: Card) => void;
}

const toNumber = (text: string): number => Number(text.replace(/,/g, ""));

// Saldo de la tarjeta de vales, capturado a mano con la fecha a la que corresponde.
// Requiere conexión: no pasa por la cola sin conexión.
const VoucherBalanceDialog = ({ open, card, onClose, onSaved }: Props) => {
  const [amountText, setAmountText] = useState("");
  const [date, setDate] = useState(todayKey());
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setTouched(false);
    setSaving(false);
    setError("");
    setAmountText(card && card.balance !== null ? String(card.balance) : "");
    setDate(todayKey());
  }, [open, card]);

  const amountValue = toNumber(amountText);
  const amountError = amountText.trim() === "" || !(amountValue >= 0);
  const dateError = date === "" || date > todayKey();

  const submit = async () => {
    setTouched(true);
    if (!card || amountError || dateError) return;

    setSaving(true);
    setError("");
    try {
      const r = await api.put<Card>(`/cards/${card.id}/balance`, { balance: roundMoney(amountValue), asOf: date });
      onSaved(r.data);
    } catch (err) {
      setError(errorMessage(err, "No se pudo guardar el saldo"));
      setSaving(false);
    }
  };

  useBackToClose(open, onClose);

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{card ? `Saldo de ${card.name}` : "Saldo de vales"}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 1 }}>
          <Typography sx={{ fontSize: 14, color: "text.secondary" }}>
            El resumen de movimientos no trae el saldo; tómalo de la app de tus vales. Desde esa fecha se restan las compras con esta tarjeta y se suman los depósitos de tus ingresos.
          </Typography>
          <TextField
            label="Saldo"
            value={amountText}
            autoFocus
            onChange={(e) => setAmountText(e.target.value)}
            error={touched && amountError}
            helperText={touched && amountError ? "Escribe un monto, 0 o más" : " "}
            slotProps={{ htmlInput: { inputMode: "decimal", "aria-label": "Saldo en pesos" } }}
            sx={{ "& input": { fontSize: 28, fontWeight: 800 } }}
          />
          <TextField
            label="Fecha del saldo"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            error={touched && dateError}
            helperText={touched && dateError ? "Elige una fecha de hoy o anterior" : " "}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: todayKey() } }}
          />
          {error && <Alert severity="error">{error}</Alert>}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2, gap: 1, justifyContent: "flex-end" }}>
        <Button onClick={onClose} disabled={saving}>
          Cancelar
        </Button>
        <Button variant="contained" onClick={submit} disabled={saving}>
          {saving ? "Guardando…" : "Guardar"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default VoucherBalanceDialog;
