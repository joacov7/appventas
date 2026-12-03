export const dynamic = "force-dynamic";

import Link from "next/link";
import { ShoppingBag, ClipboardList, ArrowRight } from "lucide-react";
import { getClienteSesion } from "@/lib/cliente-auth";
import { PortalHeader } from "./PortalHeader";
import { Aclaraciones } from "@/components/Aclaraciones";
import { HeroSlider } from "@/components/store/HeroSlider";
import { loadStoreConfig } from "@/lib/store-config";

export default async function PortalHome() {
  const [ses, cfg] = await Promise.all([getClienteSesion(), loadStoreConfig()]);
  const design = cfg.storefrontWholesale;
  const theme = design?.theme ?? { primary: "#064e3b", secondary: "#ecfdf5", background: "#f9fafb", text: "#111827", accent: "#059669" };
  const slides = Array.isArray(design?.heroSlides) ? design.heroSlides.filter((s: any) => s.enabled && s.imageUrl) : [];

  return (
    <>
      <PortalHeader />
      <main className="mx-auto max-w-5xl space-y-6 px-4 pb-28 pt-6 sm:px-6 sm:pt-8 md:pb-10" style={{ backgroundColor: theme.background, color: theme.text }}>\n        {slides.length > 0 && <HeroSlider intervalSeconds={design?.heroIntervalSeconds ?? 5} slides={slides.map((s: any, i: number) => ({ id: s.id || String(i), imageUrl: s.imageUrl, title: s.title, subtitle: s.subtitle, buttonText: s.buttonText, buttonUrl: s.buttonUrl }))} />}
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl" style={{ color: theme.primary }}>Hola 👋</h1>
          <p className="text-sm text-gray-500">{ses?.email} · precios mayoristas</p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
          <Link href="/productos"
            className="group min-h-28 rounded-2xl border p-4 shadow-sm transition-all hover:shadow-md sm:p-5" style={{ backgroundColor: theme.secondary, borderColor: theme.primary + "22" }}>
            <div className="flex items-start gap-4">
              <div className="p-3 rounded-xl" style={{ backgroundColor: theme.background, color: theme.primary }}><ShoppingBag size={22} /></div>
              <div>
                <p className="font-semibold">Ver catálogo y pedir</p>
                <p className="text-xs text-gray-500">Con precios mayoristas</p>
              </div>
              <ArrowRight size={16} className="ml-auto text-gray-300 group-hover:text-emerald-500" />
            </div>
          </Link>

          <Link href="/portal/pedidos"
            className="group rounded-2xl border p-5 hover:shadow-sm transition-all" style={{ backgroundColor: theme.secondary, borderColor: theme.primary + "22" }}>
            <div className="flex items-start gap-4">
              <div className="p-3 rounded-xl" style={{ backgroundColor: theme.background, color: theme.accent }}><ClipboardList size={22} /></div>
              <div>
                <p className="font-semibold">Mis pedidos</p>
                <p className="text-xs text-gray-500">Historial y repetir</p>
              </div>
              <ArrowRight size={16} className="ml-auto text-gray-300 group-hover:text-emerald-500" />
            </div>
          </Link>
        </div>

        <p className="text-xs text-gray-400">
          Para que tus pedidos queden asociados a tu cuenta, usá el mismo email (<b>{ses?.email}</b>) al finalizar la compra en el catálogo.
        </p>

        <Aclaraciones />
      </main>
    </>
  );
}
