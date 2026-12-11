import { ThemeTokens } from "./themes";

export interface RowStyle {
  bgcolor?: string;
  borderRadius?: string;
  border?: string;
  boxShadow?: string;
  mb?: number;
  pl?: number;
  pr?: number;
}

// Estilo de un renglón de lista (tarjeta redondeada).
// "dashed" es para lo que todavía no está resuelto (pendiente por buscar, sugerido).
export function rowStyle(tokens: ThemeTokens, dashed = false): RowStyle {
  return {
    bgcolor: dashed ? "transparent" : tokens.surface,
    borderRadius: `${tokens.radius}px`,
    border: dashed ? `2px dashed ${tokens.line}` : undefined,
    mb: 0.75,
    pl: 2,
    pr: 0.5,
  };
}
