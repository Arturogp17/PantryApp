import { Box, BoxProps } from "@mui/material";
import { ReactNode } from "react";

interface PageContainerProps extends Omit<BoxProps, "children"> {
  wide?: boolean;
  children?: ReactNode;
}

// Contenedor de página: columna de teléfono en pantallas chicas y más ancho en escritorio.
const PageContainer = ({ wide = true, sx, children, ...rest }: PageContainerProps) => (
  <Box
    {...rest}
    sx={[
      {
        position: "relative",
        zIndex: 1,
        mx: "auto",
        px: { xs: 2, md: 4 },
        pt: { xs: 2, md: 4 },
        maxWidth: { xs: 520, md: wide ? 1200 : 520 },
      },
      ...(Array.isArray(sx) ? sx : [sx]),
    ]}
  >
    {children}
  </Box>
);

export default PageContainer;
