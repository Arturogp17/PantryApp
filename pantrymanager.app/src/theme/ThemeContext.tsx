import { createContext, ReactNode, useContext, useEffect } from "react";
import { CssBaseline, ThemeProvider, createTheme } from "@mui/material";
import { ThemeTokens, TOKENS } from "./themes";

interface AppThemeContextType {
  tokens: ThemeTokens;
}

const AppThemeContext = createContext<AppThemeContextType>({ tokens: TOKENS });

// Convierte los valores del tema en un tema de MUI para que botones, diálogos y campos
// de todas las pantallas sigan el diseño elegido.
const buildMuiTheme = (t: ThemeTokens) =>
  createTheme({
    palette: {
      mode: "light",
      primary: { main: t.primary, contrastText: t.onPrimary },
      secondary: { main: t.accent, contrastText: t.onAccent },
      background: { default: t.bg, paper: t.surface },
      text: { primary: t.text, secondary: t.muted },
      divider: t.line,
    },
    shape: { borderRadius: t.radius },
    typography: {
      fontFamily: t.fontBody,
      h4: { fontFamily: t.fontDisplay, fontWeight: 800 },
      h5: { fontFamily: t.fontDisplay, fontWeight: 800 },
      h6: { fontFamily: t.fontDisplay, fontWeight: 800 },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: { backgroundColor: t.bg, color: t.text },
        },
      },
      MuiButton: {
        styleOverrides: {
          root: {
            textTransform: "none",
            fontWeight: 700,
            minHeight: 44,
          },
        },
      },
      MuiPaper: {
        styleOverrides: {
          root: {
            backgroundImage: "none",
          },
        },
      },
      MuiIconButton: {
        styleOverrides: { root: { minWidth: 44, minHeight: 44 } },
      },
    },
  });

const muiTheme = buildMuiTheme(TOKENS);
const value: AppThemeContextType = { tokens: TOKENS };

export const AppThemeProvider = ({ children }: { children: ReactNode }) => {
  // Limpia la preferencia de tema de versiones anteriores.
  useEffect(() => {
    try {
      localStorage.removeItem("pantry.theme");
    } catch {
      // Sin acceso a localStorage: no hay nada que limpiar.
    }
  }, []);

  // El color de la barra del navegador en el teléfono sigue al tema.
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", TOKENS.bg);
  }, []);

  return (
    <AppThemeContext.Provider value={value}>
      <ThemeProvider theme={muiTheme}>
        <CssBaseline />
        {children}
      </ThemeProvider>
    </AppThemeContext.Provider>
  );
};

export const useAppTheme = () => useContext(AppThemeContext);
