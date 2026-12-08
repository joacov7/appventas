import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import { loadStoreConfig } from "@/lib/store-config";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });

export async function generateMetadata(): Promise<Metadata> {
  const { storeName } = await loadStoreConfig().catch(() => ({ storeName: "Regionales por Mayor" }));
  return {
    title: `${storeName} — Venta mayorista`,
    description: `Tienda online de ${storeName}.`,
  };
}

// Escalado correcto en celulares (ancho del dispositivo).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${geist.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-white text-gray-900 font-sans">
        {children}
      </body>
    </html>
  );
}
