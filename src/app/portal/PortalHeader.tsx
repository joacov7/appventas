"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Store, LogOut, Home, ShoppingBag, ClipboardList, MessageCircle } from "lucide-react";
import { useCartStore } from "@/store/cartStore";
import { CartDrawer } from "@/components/store/CartDrawer";

type MenuItem = { id: string; label: string; href: string; enabled?: boolean };
type Design = { storeName?: string; theme?: Record<string, string>; menuItems?: MenuItem[]; logoUrl?: string } | null;

function uniqueMenu(items: MenuItem[] | undefined): MenuItem[] {
  const source = Array.isArray(items) ? items : [];
  const seen = new Set<string>();
  return source.filter((item) => {
    if (!item || item.enabled === false || typeof item.label !== "string" || typeof item.href !== "string") return false;
    if (!item.href.startsWith("/") && !/^https:\/\//i.test(item.href)) return false;
    const key = item.href.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function MenuIcon({ item }: { item: MenuItem }) {
  const href = item.href.toLowerCase();
  if (href === "/portal" || item.id === "home") return <Home size={20} />;
  if (href.includes("pedido") || item.id === "orders" || item.id === "custom" || item.id === "wholesale") return <ClipboardList size={20} />;
  if (href.includes("contact") || item.id === "contact") return <MessageCircle size={20} />;
  return <ShoppingBag size={20} />;
}

// Recibe la configuración ya cargada en el servidor: evita mostrar un menú provisorio.
export function PortalHeader({ design: designProp = null }: { design?: Design }) {
  const [cartOpen, setCartOpen] = useState(false);
  const totalItems = useCartStore((s) => s.getTotalItems());
  // Si la página no pasó el diseño (ej. "Mis pedidos"), lo cargamos para mostrar
  // el nombre/logo/colores correctos de la tienda mayorista (no el genérico).
  const [design, setDesign] = useState<Design>(designProp);
  useEffect(() => {
    if (designProp) return;
    fetch("/api/store-config").then(r => r.json()).then(data => {
      const w = data?.storefrontWholesale ?? {};
      setDesign({
        storeName: data?.storeName,
        logoUrl: w.logoUrl ?? data?.logoUrl ?? undefined,
        theme: w.theme,
        menuItems: w.menuItems,
      });
    }).catch(() => {});
  }, [designProp]);
  const theme = {
    primary: "#183D32",
    secondary: "#E8E0D2",
    headerText: "#FFFFFF",
    navText: "#FFFFFF",
    ...(design?.theme ?? {}),
  };
  const configuredItems = uniqueMenu(design?.menuItems);
  const items = configuredItems.length ? configuredItems : [
    { id: "home", label: "Inicio", href: "/portal" },
    { id: "catalog", label: "Catálogo", href: "/productos" },
    { id: "orders", label: "Mis pedidos", href: "/portal/pedidos" },
  ];
  // Los links a las páginas compartidas (catálogo/producto) deben mantener el
  // canal mayorista para que NO se mezcle con la tienda minorista.
  const withCanal = (href: string) =>
    /^\/(productos|producto)(\/|$|\?)/.test(href)
      ? (href.includes("?") ? `${href}&canal=mayorista` : `${href}?canal=mayorista`)
      : href;

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-white/10 backdrop-blur" style={{ backgroundColor: theme.primary, color: theme.headerText }}>
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4 sm:h-16 sm:px-6">
          <Link href="/portal" className="flex min-w-0 items-center gap-2 font-bold" style={{ color: theme.headerText }}>
            {design?.logoUrl ? (
              <img src={design.logoUrl} alt={design?.storeName || "Regionales por Mayor"} className="h-9 w-auto shrink-0 object-contain" />
            ) : (
              <>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: theme.secondary, color: theme.primary }}>
                  <Store size={19} />
                </span>
                <span className="truncate text-sm sm:text-base">{design?.storeName || "Regionales por Mayor"}</span>
              </>
            )}
          </Link>
          <div className="ml-auto flex items-center gap-1">
            <nav aria-label="Navegación principal" className="hidden items-center gap-1 md:flex">
              {items.map((item) => (
                <Link key={item.id} href={withCanal(item.href)} className="rounded-lg px-3 py-2 text-sm font-medium transition hover:opacity-75" style={{ color: theme.navText }}>
                  {item.label}
                </Link>
              ))}
            </nav>
            <button type="button" onClick={() => setCartOpen(true)} aria-label="Abrir carrito"
              className="relative flex h-10 w-10 items-center justify-center rounded-lg transition hover:opacity-75" style={{ color: theme.headerText }}>
              <ShoppingBag size={20} />
              {totalItems > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none"
                  style={{ backgroundColor: theme.secondary, color: theme.primary }}>
                  {totalItems > 9 ? "9+" : totalItems}
                </span>
              )}
            </button>
            <form action="/api/portal/logout" method="POST">
              <button type="submit" className="flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition hover:opacity-75 sm:px-3 sm:text-sm" style={{ color: theme.headerText }}>
                <LogOut size={16} /><span className="hidden sm:inline">Cerrar sesión</span><span className="sm:hidden">Salir</span>
              </button>
            </form>
          </div>
        </div>
      </header>
      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />
      <nav aria-label="Navegación móvil" className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_18px_rgba(15,23,42,0.06)] backdrop-blur md:hidden" style={{ backgroundColor: theme.primary, color: theme.navText }}>
        <div className="mx-auto grid h-16 max-w-lg" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
          {items.map((item) => (
            <Link key={item.id} href={withCanal(item.href)} className="flex min-w-0 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition hover:opacity-75" style={{ color: theme.navText }}>
              <MenuIcon item={item} /><span className="max-w-full truncate">{item.label}</span>
            </Link>
          ))}
        </div>
      </nav>
    </>
  );
}
