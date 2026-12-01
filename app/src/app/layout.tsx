import type { Metadata } from "next";
import "allo-font/allo.css";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

export const metadata: Metadata = {
  title: "Crypto agility con Vault",
  description: "Cambiar de algoritmo criptográfico sin tocar la aplicación: Transit y PKI de Vault Enterprise 2.2.",
  icons: { icon: "/favicon.svg" },
};

// Fija el tema guardado antes de pintar, para que no parpadee.
const themeScript = `try{var t=localStorage.getItem("theme");if(t)document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
