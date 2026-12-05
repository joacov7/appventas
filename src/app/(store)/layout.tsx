export const dynamic = "force-dynamic";

import Link from "next/link";
import { Store } from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { WhatsAppButton } from "@/components/store/WhatsAppButton";
import { loadStoreConfig } from "@/lib/store-config";
import { getClienteSesion } from "@/lib/cliente-auth";

export default async function StoreLayout({ children }: { children: React.ReactNode }) {

  return (
    <>
      <Navbar />
      <main className={`min-h-screen ${cfg?.modoMayorista ? "pb-24 md:pb-0" : ""}`}>{children}</main>
      <Footer />
      <WhatsAppButton />
    </>
  );
}
