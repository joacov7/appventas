export const dynamic = "force-dynamic";

import { Suspense } from "react";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { WhatsAppButton } from "@/components/store/WhatsAppButton";
import { loadStoreConfig } from "@/lib/store-config";

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  // Config cargada en el servidor y pasada al Navbar para que el menú/logo se
  // rendericen correctos desde el primer paint (evita el "flash" del menú por defecto).
  const cfg = await loadStoreConfig().catch(() => null);
  return (
    <>
      <Suspense fallback={<div className="h-16 border-b border-gray-100/70" />}>
        <Navbar initial={cfg} />
      </Suspense>
      <main className="min-h-screen">{children}</main>
      <Footer storeName={cfg?.storeName} />
      <WhatsAppButton />
    </>
  );
}
