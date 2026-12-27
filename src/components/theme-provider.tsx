"use client";

import type { ComponentProps } from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";

// The theme script must run from the server HTML, before first paint. React
// warns when a client render produces an executable script, so mark it inert there.
const scriptProps = {
  type: typeof window === "undefined" ? "text/javascript" : "text/plain",
};

/** Light, Dark and System themes, applied as a class on `<html>`. */
export function ThemeProvider({
  children,
  ...props
}: ComponentProps<typeof NextThemesProvider>) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      scriptProps={scriptProps}
      {...props}
    >
      {children}
    </NextThemesProvider>
  );
}
