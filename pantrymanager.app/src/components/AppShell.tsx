import { Box, Tab, Tabs, Typography } from "@mui/material";
import ShoppingCartOutlined from "@mui/icons-material/ShoppingCartOutlined";
import ReceiptLongOutlined from "@mui/icons-material/ReceiptLongOutlined";
import AccountBalanceWalletOutlined from "@mui/icons-material/AccountBalanceWalletOutlined";
import Inventory2Outlined from "@mui/icons-material/Inventory2Outlined";
import SellOutlined from "@mui/icons-material/SellOutlined";
import SettingsOutlined from "@mui/icons-material/SettingsOutlined";
import { ReactElement } from "react";
import { FishMascot } from "./Mascots";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useAppTheme } from "../theme/ThemeContext";
import SyncBanner from "./SyncBanner";
import { useOutboxSync } from "../hooks/useOutboxSync";

interface NavTab {
  to: string;
  label: string;
  icon: ReactElement;
}

// Barra de navegación superior. La pantalla Súper dibuja su propia barra inferior,
// por eso la navegación va arriba.
const AppShell = () => {
  const { isAdmin } = useAuth();
  const { tokens } = useAppTheme();
  const { pathname } = useLocation();

  const tabs: NavTab[] = [
    { to: "/super", label: "Súper", icon: <ShoppingCartOutlined /> },
    { to: "/compras", label: "Compras", icon: <ReceiptLongOutlined /> },
    { to: "/gastos", label: "Gastos", icon: <AccountBalanceWalletOutlined /> },
    { to: "/inventario", label: "Inventario", icon: <Inventory2Outlined /> },
    ...(isAdmin ? [{ to: "/admin/products", label: "Productos", icon: <SellOutlined /> }] : []),
    { to: "/ajustes", label: "Ajustes", icon: <SettingsOutlined /> },
  ];

  const current = tabs.find((t) => pathname.startsWith(t.to))?.to ?? false;
  const outbox = useOutboxSync();

  const syncLine = outbox.syncing
    ? "Sincronizando…"
    : outbox.pending > 0
      ? `${outbox.pending} pendiente${outbox.pending === 1 ? "" : "s"}`
      : "Todo sincronizado";

  return (
    <Box sx={{ minHeight: "100dvh", ml: { md: "232px" } }}>
      <Box
        component="aside"
        sx={{
          display: { xs: "none", md: "flex" },
          flexDirection: "column",
          position: "fixed",
          top: 0,
          left: 0,
          bottom: 0,
          width: 232,
          zIndex: 5,
          bgcolor: tokens.bar,
          color: tokens.barText,
          px: 2,
          py: 3,
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, px: 1, mb: 3 }}>
          <FishMascot size={40} />
          <Typography sx={{ fontWeight: 900, fontSize: 20, fontFamily: tokens.fontDisplay }}>
            PantryApp
          </Typography>
        </Box>
        <Box component="nav" aria-label="Secciones" sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
          {tabs.map((tab) => {
            const active = tab.to === current;
            return (
              <Box
                key={tab.to}
                component={Link}
                to={tab.to}
                aria-current={active ? "page" : undefined}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1.5,
                  px: 1.5,
                  py: 1.25,
                  borderRadius: 999,
                  textDecoration: "none",
                  fontWeight: 800,
                  fontSize: 15,
                  bgcolor: active ? tokens.barText : "transparent",
                  color: active ? tokens.bar : tokens.barText,
                  "&:hover": { bgcolor: active ? tokens.barText : "rgba(255,255,255,0.1)" },
                }}
              >
                {tab.icon}
                {tab.label}
              </Box>
            );
          })}
        </Box>
        <Box sx={{ mt: "auto", px: 1.5, pt: 2, borderTop: `1px solid ${tokens.barText}33` }}>
          <Typography sx={{ fontSize: 13, fontWeight: 700, opacity: 0.85 }}>{syncLine}</Typography>
          {outbox.failures > 0 && (
            <Typography sx={{ fontSize: 12, opacity: 0.7 }}>
              {outbox.failures} con error
            </Typography>
          )}
        </Box>
      </Box>
      <Box
        component="nav"
        sx={{
          display: { xs: "block", md: "none" },
          position: "sticky",
          top: 0,
          zIndex: 5,
          bgcolor: tokens.bg,
          borderBottom: `1px solid ${tokens.line}`,
        }}
      >
        <Tabs
          value={current}
          variant="scrollable"
          scrollButtons={false}
          aria-label="Secciones"
          sx={{ maxWidth: 720, mx: "auto" }}
        >
          {tabs.map((tab) => (
            <Tab
              key={tab.to}
              value={tab.to}
              label={tab.label}
              component={Link}
              nativeButton={false}
              to={tab.to}
              sx={{ textTransform: "none", fontWeight: 800, minHeight: 48 }}
            />
          ))}
        </Tabs>
      </Box>
      <SyncBanner {...outbox} />
      <Outlet />
    </Box>
  );
};

export default AppShell;
