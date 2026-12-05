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
  const management = cfg.storefrontManagement;
  if (management?.wholesale?.enabled === false) {
    return <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-6 text-center"><h1 className="text-2xl font-bold text-gray-900">Tienda mayorista temporalmente no disponible</h1><p className="mt-2 text-sm text-gray-500">La tienda minorista continúa disponible.</p><Link href="/" className="mt-4 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">Ir a la tienda minorista</Link></main>;
  }
  const design = cfg.storefrontWholesale;
  const theme = { primary: "#183D32", secondary: "#E8E0D2", background: "#FFFFFF", text: "#202923", accent: "#B87945", headingText: "#183D32", mutedText: "#667085", cardText: "#202923", ...(design?.theme ?? {}) };
  const slides = Array.isArray(design?.heroSlides) ? design.heroSlides.filter((s: any) => s.enabled && s.imageUrl) : [];

  return (
    <>
      <PortalHeader design={design} />
      <main className="mx-auto max-w-5xl space-y-6 px-4 pb-28 pt-6 sm:px-6 sm:pt-8 md:pb-10" style={{ backgroundColor: theme.background, color: theme.text }}>
        {slides.length > 0 && <HeroSlider intervalSeconds={design?.heroIntervalSeconds ?? 5} slides={slides.map((s: any, i: number) => ({ id: s.id || String(i), imageUrl: s.imageUrl, title: s.title, subtitle: s.subtitle, buttonText: s.buttonText, buttonUrl: s.buttonUrl }))} />}
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl" style={{ color: theme.headingText }}>Hola 👋</h1>
          <p className="text-sm" style={{ color: theme.mutedText }}>{ses?.email} · precios mayoristas</p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
          <Link href="/productos?canal=mayorista"
            className="group min-h-28 rounded-2xl border p-4 shadow-sm transition-all hover:shadow-md sm:p-5" style={{ backgroundColor: theme.secondary, borderColor: theme.primary + "22", color: theme.cardText }}>
            <div className="flex items-start gap-4">
              <div className="p-3 rounded-xl" style={{ backgroundColor: theme.background, color: theme.primary }}><ShoppingBag size={22} /></div>
              <div>
                <p className="font-semibold" style={{ color: theme.cardText }}>Ver catálogo y pedir</p>
                <p className="text-xs" style={{ color: theme.mutedText }}>Con precios mayoristas</p>
              </div>
              <ArrowRight size={16} className="ml-auto text-gray-300 group-hover:text-emerald-500" />
            </div>
          </Link>

          <Link href="/portal/pedidos"
            className="group rounded-2xl border p-5 hover:shadow-sm transition-all" style={{ backgroundColor: theme.secondary, borderColor: theme.primary + "22" }}>
            <div className="flex items-start gap-4">
              <div className="p-3 rounded-xl" style={{ backgroundColor: theme.background, color: theme.accent }}><ClipboardList size={22} /></div>
              <div>
                <p className="font-semibold" style={{ color: theme.cardText }}>Mis pedidos</p>
                <p className="text-xs" style={{ color: theme.mutedText }}>Historial y repetir</p>
              </div>
              <ArrowRight size={16} className="ml-auto text-gray-300 group-hover:text-emerald-500" />
            </div>
          </Link>
        </div>

        <p className="text-xs" style={{ color: theme.mutedText }}>
          Para que tus pedidos queden asociados a tu cuenta, usá el mismo email (<b>{ses?.email}</b>) al finalizar la compra en el catálogo.
        </p>

        <Aclaraciones />
      </main>
    </>
  );
}
