import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  FormControlLabel,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import PageContainer from "../components/PageContainer";
import api from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { useAppTheme } from "../theme/ThemeContext";
import { AppUser } from "../types";
import { errorMessage } from "../lib/errors";

const Ajustes = () => {
  const { isAdmin, logout, username: currentUser } = useAuth();
  const { tokens } = useAppTheme();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [makeAdmin, setMakeAdmin] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const [users, setUsers] = useState<AppUser[] | null>(null);
  const [usersError, setUsersError] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    try {
      const { data } = await api.get<AppUser[]>("/auth/users");
      setUsers(data);
      setUsersError(null);
    } catch (error) {
      setUsersError(errorMessage(error, "No se pudo cargar la lista de usuarios"));
    }
  }, []);

  useEffect(() => {
    if (isAdmin) void loadUsers();
  }, [isAdmin, loadUsers]);

  const createUser = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setResult(null);

    try {
      await api.post("/auth/users", { username: username.trim(), password, isAdmin: makeAdmin });
      setResult({ ok: true, text: `Usuario ${username.trim()} creado` });
      setUsername("");
      setPassword("");
      setMakeAdmin(false);
      void loadUsers();
    } catch (error) {
      setResult({ ok: false, text: errorMessage(error, "No se pudo crear el usuario") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageContainer sx={{ pb: 6 }}>
      <Typography component="h1" variant="h4" sx={{ lineHeight: 1.1, mb: 2 }}>
        Ajustes
      </Typography>

      {/* En escritorio: usuarios a la izquierda, crear usuario y sesión a la derecha. */}
      <Box
        sx={{
          display: { md: "grid" },
          gridTemplateColumns: { md: "minmax(0, 1.6fr) minmax(0, 1fr)" },
          columnGap: { md: 4 },
          alignItems: { md: "start" },
        }}
      >
      <Box>
      {isAdmin && (
        <Box sx={{ mb: 4 }}>
          <Typography component="h2" variant="h6" sx={{ mb: 1 }}>
            Usuarios
          </Typography>

          {usersError && <Alert severity="error">{usersError}</Alert>}
          {!users && !usersError && <CircularProgress size={24} aria-label="Cargando usuarios" />}

          {users && (
            <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
              {users.map((u) => (
                <Box
                  component="li"
                  key={u.id}
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    minHeight: 56,
                    px: 2,
                    mb: 0.75,
                    bgcolor: tokens.surface,
                    borderRadius: `${tokens.radius}px`,
                    border: u.username === currentUser ? `2px solid ${tokens.primary}` : undefined,
                  }}
                >
                  <Typography sx={{ flex: 1, minWidth: 0, fontWeight: 700, overflowWrap: "anywhere" }}>
                    {u.username}
                    {u.username === currentUser && (
                      <Typography component="span" variant="body2" sx={{ ml: 1, color: "text.secondary" }}>
                        (tú)
                      </Typography>
                    )}
                  </Typography>
                  {u.isAdmin && <Chip size="small" color="primary" label="Administrador" />}
                </Box>
              ))}
            </Box>
          )}
        </Box>
      )}
      </Box>

      <Box>
      {isAdmin && (
        <Box component="form" onSubmit={createUser} sx={{ mb: 4 }}>
          <Typography component="h2" variant="h6" sx={{ mb: 1 }}>
            Crear usuario
          </Typography>
          <Typography variant="body2" sx={{ mb: 1.5, color: "text.secondary" }}>
            La app no tiene registro abierto: las cuentas las crea el administrador.
          </Typography>

          {result && (
            <Alert severity={result.ok ? "success" : "error"} sx={{ mb: 1.5 }}>
              {result.text}
            </Alert>
          )}

          <TextField
            fullWidth
            label="Usuario"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="off"
            margin="dense"
            slotProps={{ input: { sx: { bgcolor: tokens.surface } } }}
          />
          <TextField
            fullWidth
            label="Contraseña"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            margin="dense"
            helperText="Mínimo 8 caracteres"
            slotProps={{ input: { sx: { bgcolor: tokens.surface } } }}
          />
          <FormControlLabel
            control={<Switch checked={makeAdmin} onChange={(e) => setMakeAdmin(e.target.checked)} />}
            label="Administrador"
          />
          <Button
            type="submit"
            variant="contained"
            fullWidth
            disabled={saving || username.trim() === "" || password.length < 8}
            sx={{ mt: 1 }}
          >
            Crear usuario
          </Button>
        </Box>
      )}

      <Button variant="outlined" fullWidth onClick={logout}>
        Cerrar sesión
      </Button>
      </Box>
      </Box>
    </PageContainer>
  );
};

export default Ajustes;
