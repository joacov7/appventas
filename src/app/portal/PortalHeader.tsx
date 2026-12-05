"use client";

import Link from "next/link";
import { Store, LogOut, Home, ShoppingBag, ClipboardList } from "lucide-react";
import { useEffect, useState } from "react";

// Navegación del portal mayorista: barra superior en escritorio y navegación inferior en móvil.
export function PortalHeader() {
  const [design, setDesign] = useState<any>(null);
  useEffect(() => { fetch("/api/store-config").then(r => r.json()).then(d => setDesign(d.storefrontWholesale ?? null)).catch(() => {}); }, []);
  const theme = { primary: "#183D32", secondary: "#ecfdf5", text: "#111827", accent: "#059669", headerText: "#FFFFFF", navText: "#FFFFFF", ...(design?.theme ?? {}) };
  const items = Array.isArray(design?.menuItems) ? design.menuItems.filter((i: any) => i.enabled) : [
    {id:"home",label:"Inicio",href:"/portal"},{id:"catalog",label:"Catálogo",href:"/productos"},{id:"orders",label:"Mis pedidos",href:"/portal/pedidos"}
  ];
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-gray-100 backdrop-blur" style={{ backgroundColor: `${theme.primary}f5`, color: theme.headerText }}>
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4 sm:h-16 sm:px-6">
          <Link href="/portal" className="flex min-w-0 items-center gap-2 font-bold" style={{ color: theme.headerText }}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: theme.secondary, color: theme.primary }}>
              <Store size={19} />
            </span>
            <span className="truncate text-sm sm:text-base">{design?.storeName || "Regionales por Mayor"}</span>
          </Link>

          <nav aria-label="Navegación principal" className="ml-auto hidden items-center gap-1 md:flex">
            {items.map((item: any) => <Link key={item.id} href={item.href} className="rounded-lg px-3 py-2 text-sm font-medium opacity-80 transition hover:opacity-100">{item.label}</Link>)}
          </nav>

          <form action="/api/portal/logout" method="POST" className="ml-auto md:ml-2">
            <button type="submit" className="flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-xs font-medium opacity-70 transition hover:opacity-100 sm:px-3 sm:text-sm">
              <LogOut size={16} /> <span className="hidden sm:inline">Cerrar sesión</span><span className="sm:hidden">Salir</span>
            </button>
          </form>
        </div>
      </header>

      <nav aria-label="Navegación móvil" className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_18px_rgba(15,23,42,0.06)] backdrop-blur md:hidden" style={{ backgroundColor: theme.primary, color: theme.navText }}>
        <div className="mx-auto grid h-16 max-w-lg grid-cols-3">
          <Link href="/portal" className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium opacity-80 transition hover:opacity-100">
            <Home size={20} /><span>Inicio</span>
          </Link>
          <Link href="/productos" className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium opacity-80 transition hover:opacity-100">
            <ShoppingBag size={20} /><span>Catálogo</span>
          </Link>
          <Link href="/portal/pedidos" className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium opacity-80 transition hover:opacity-100">
            <ClipboardList size={20} /><span>Mis pedidos</span>
          </Link>
        </div>
      </nav>
    </>
  );
}
