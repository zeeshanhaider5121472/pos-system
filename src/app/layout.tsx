import { PWARegister } from "@/components/PWARegister";
import { LanguageProvider } from "@/lib/i18n";
import type { Metadata, Viewport } from "next";
import {
  Gulzar,
  Inter,
  Lora,
  Noto_Naskh_Arabic,
  Noto_Nastaliq_Urdu,
  Poppins,
  Roboto,
} from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";

// All fonts are self-hosted by next/font at BUILD time (downloaded once,
// served from /_next/static) — the app stays fully offline in shops.
// The user picks a pair in Settings; the choice is applied at runtime by
// setting --font-app / --font-ur-app on <html> (see (app)/layout.tsx).
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-poppins",
});
const roboto = Roboto({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-roboto",
});
const lora = Lora({ subsets: ["latin"], variable: "--font-lora" });
const nastaliq = Noto_Nastaliq_Urdu({
  subsets: ["arabic"],
  weight: ["400", "700"],
  variable: "--font-nastaliq",
});
const naskh = Noto_Naskh_Arabic({
  subsets: ["arabic"],
  variable: "--font-naskh",
});
const gulzar = Gulzar({ subsets: ["arabic"], weight: "400", variable: "--font-gulzar" });

export const metadata: Metadata = {
  title: "Clothing POS",
  description: "Offline-first clothing shop management",
};

export const viewport: Viewport = { themeColor: "#18181b" };

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      // The font .variable classes MUST live on <html> (not <body>) so that
      // :root's --font-app / --font-ur-app and (app)/layout's applyFonts()
      // can reference them — CSS variables do not resolve upward.
      className={`${inter.variable} ${poppins.variable} ${roboto.variable} ${lora.variable} ${nastaliq.variable} ${naskh.variable} ${gulzar.variable}`}
    >
      <body className="font-sans antialiased bg-background">
        <LanguageProvider>{children}</LanguageProvider>
        <Toaster richColors position="top-center" />
        <PWARegister />
      </body>
    </html>
  );
}
