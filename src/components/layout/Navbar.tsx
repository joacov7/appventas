"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { ShoppingBag, Menu, X, Store, Home, ClipboardList } from "lucide-react";
import { useStoreFlags } from "@/hooks/useStoreFlags";
import { useCartStore } from "@/store/cartStore";
import { CartDrawer } from "@/components/store/CartDrawer";

type NavItem = { id: string; label: string; href: string; enabled: boolean };

export function Navbar() {
  const [cartOpen, setCartOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const totalItems = useCartStore((s) => s.getTotalItems());
  const { modoMayorista } = useStoreFlags();
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoAltura, setLogoAltura] = useState(40);
  const [storeName, setStoreName] = useState("Regionales por Mayor");
  const [textoAlCostado, setTextoAlCostado] = useState("");
  const [design, setDesign] = useState<any>(null);

  useEffect(() => {
    fetch("/api/store-config").then(r => r.json()).then(data => {
      setLogoUrl(data.logoUrl ?? null);
      setLogoAltura(data.logoAltura ?? 40);
      setStoreName(data.storeName ?? "Regionales por Mayor");
      setTextoAlCostado(data.textoAlCostado ?? "");
      setDesign({ ...(data.storefront ?? {}), storefrontWholesale: data.storefrontWholesale ?? null });
    }).catch(() => {});
  }, []);

  const activeDesign = modoMayorista ? (design?.storefrontWholesale ?? null) : design;
  const theme = activeDesign?.theme ?? { primary: "#ffffff", secondary: "#f3f4f6", text: "#111827", accent: "#059669" };
  const defaultItems: NavItem[] = [
    { id: "home", label: "Inicio", href: "/", enabled: true },
    { id: "catalog", label: "Catálogo", href: "/productos", enabled: true },
    { id: "custom", label: "Personalizá tu virola", href: "/virolas", enabled: true },
    { id: "wholesale", label: "Acceso mayoristas", href: "/portal", enabled: true },
  ];
  const wholesaleDefaults: NavItem[] = [
    { id: "home", label: "Inicio", href: "/portal", enabled: true },
    { id: "catalog", label: "Catálogo", href: "/productos", enabled: true },
    { id: "orders", label: "Mis pedidos", href: "/portal/pedidos", enabled: true },
  ];
  const menuItems: NavItem[] = (Array.isArray(activeDesign?.menuItems) ? activeDesign.menuItems : (modoMayorista ? wholesaleDefaults : defaultItems))
    .filter((item: NavItem) => item.enabled && (modoMayorista || item.id !== "wholesale"));
  const homeHref = modoMayorista ? "/portal" : "/";

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-gray-100/70 backdrop-blur" style={{ backgroundColor: `${theme.primary}f5`, color: theme.text ?? (theme.primary === "#ffffff" ? "#111827" : "#ffffff") }}>
        <nav className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link href={homeHref} className="flex min-w-0 items-center gap-2 font-bold text-xl">
            {logoUrl ? <><img src={logoUrl} alt={storeName} style={{ height: logoAltura, width: "auto", objectFit: "contain" }} />{textoAlCostado && <span className="truncate">{textoAlCostado}</span>}</> :
              <><Store size={24} /><span className="truncate">{storeName}</span></>}
          </Link>
          <div className="hidden md:flex items-center gap-6 text-sm">
            {menuItems.map(item => <Link key={item.id} href={item.href} className="opacity-85 transition-opacity hover:opacity-100">{item.label}</Link>)}
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setCartOpen(true)} className="relative rounded-xl p-2 transition-colors hover:bg-black/5" aria-label="Abrir carrito">
              <ShoppingBag size={22} />
              {totalItems > 0 && <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full text-xs leading-none text-white" style={{ backgroundColor: theme.accent }}>{totalItems > 9 ? "9+" : totalItems}</span>}
            </button>
            <button onClick={() => setMenuOpen(!menuOpen)} className="rounded-xl p-2 hover:bg-black/5 md:hidden" aria-label="Abrir menú">{menuOpen ? <X size={22} /> : <Menu size={22} />}</button>
          </div>
        </nav>
        {menuOpen && <div className="space-y-1 border-t border-black/10 px-4 py-3 md:hidden" style={{ backgroundColor: theme.primary, color: theme.text ?? (theme.primary === "#ffffff" ? "#111827" : "#ffffff") }}>
          {menuItems.map(item => <Link key={item.id} href={item.href} onClick={() => setMenuOpen(false)} className="block py-2 text-sm">{item.label}</Link>)}
        </div>}
      </header>
      {modoMayorista && <nav aria-label="Navegación móvil mayorista" className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_18px_rgba(15,23,42,0.06)] backdrop-blur md:hidden">
        <div className="mx-auto grid h-16 max-w-lg grid-cols-3">
          <Link href={homeHref} className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium" style={{ color: theme.text }}><Home size={20}/><span>Inicio</span></Link>
          <Link href="/productos" className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium" style={{ color: theme.text }}><ShoppingBag size={20}/><span>Catálogo</span></Link>
          <Link href="/portal/pedidos" className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium" style={{ color: theme.text }}><ClipboardList size={20}/><span>Mis pedidos</span></Link>
        </div>
      </nav>}
      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />
    </>
  );
}
