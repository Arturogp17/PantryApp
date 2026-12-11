// Valores de diseño de la app (tema Mercado). Las pantallas leen estos valores y el tema
// de MUI se construye a partir de ellos.
export interface ThemeTokens {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  line: string;

  primary: string;
  onPrimary: string;
  accent: string;
  onAccent: string;

  // Bloque del total ("Llevas")
  heroBg: string;
  heroText: string;
  heroLabel: string;
  totalSize: number;
  totalWeight: number;
  totalTracking: string;

  // Barra de acciones inferior (escanear / agregar)
  bar: string;
  barText: string;
  barRadius: number;
  scanBg: string;
  scanFg: string;
  addBg: string;
  addFg: string;

  radius: number;
  fontBody: string;
  fontDisplay: string;
  mascotOpacity: number;
}

const SANS = '"Nunito", "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

export const TOKENS: ThemeTokens = {
  bg: "#9FA950",
  surface: "#F6F7EA",
  text: "#1F2A0E",
  muted: "#2E3910",
  line: "#7C8738",
  primary: "#4F5C1F",
  onPrimary: "#FFFFFF",
  accent: "#FFD24A",
  onAccent: "#1F2A0E",
  heroBg: "#3B4517",
  heroText: "#FFFFFF",
  heroLabel: "#E4E8C4",
  totalSize: 46,
  totalWeight: 800,
  totalTracking: "0",
  bar: "#2A3314",
  barText: "#FFFFFF",
  barRadius: 36,
  scanBg: "#F6F7EA",
  scanFg: "#1F2A0E",
  addBg: "#FFD24A",
  addFg: "#1F2A0E",
  radius: 20,
  fontBody: SANS,
  fontDisplay: SANS,
  mascotOpacity: 0.16,
};
