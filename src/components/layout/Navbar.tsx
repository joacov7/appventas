"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ShoppingBag, Menu, X, Store, Home, ClipboardList } from "lucide-react";
import { useStoreFlags } from "@/hooks/useStoreFlags";
import { useCartStore } from "@/store/cartStore";
import { CartDrawer } from "@/components/store/CartDrawer";

type NavItem = { id: string; label: string; href: string; enabled: boolean };

export function Navbar({ initial }: { initial?: any }) {
  const [cartOpen, setCartOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const totalItems = useCartStore((s) => s.getTotalItems());
  const { modoMayorista } = useStoreFlags();
  const searchParams = useSearchParams();
  // Modo mayorista si el flag global está activo O si se está navegando el canal
  // mayorista (?canal=mayorista). Así el catálogo compartido toma el diseño y el
  // logo mayoristas cuando el cliente viene desde el portal.
  const esMayorista = modoMayorista || searchParams.get("canal") === "mayorista";
  // En modo mayorista, los links a páginas compartidas (catálogo/producto)
  // mantienen el canal para que no se mezcle con la tienda minorista.
  const withCanal = (href: string) =>
    esMayorista && /^\/(productos|producto)(\/|$|\?)/.test(href)
      ? (href.includes("?") ? `${href}&canal=mayorista` : `${href}?canal=mayorista`)
      : href;
  // Estado inicial desde la config del servidor (si llegó por props), para que el
  // menú/logo rendericen correctos desde el primer paint y no haya "flash".
  const [logoUrl, setLogoUrl] = useState<string | null>(initial?.logoUrl ?? null);
  const [logoAltura, setLogoAltura] = useState(initial?.logoAltura ?? 40);
  const [storeName, setStoreName] = useState(initial?.storeName ?? "Regionales por Mayor");
  const [textoAlCostado, setTextoAlCostado] = useState(initial?.textoAlCostado ?? "");
  const [design, setDesign] = useState<any>(initial ? { ...(initial.storefront ?? {}), storefrontWholesale: initial.storefrontWholesale ?? null } : null);

  useEffect(() => {
    if (initial) return; // ya tenemos la config del servidor; evitamos el re-render que causaba el flash
    fetch("/api/store-config").then(r => r.json()).then(data => {
      setLogoUrl(data.logoUrl ?? null);
      setLogoAltura(data.logoAltura ?? 40);
      setStoreName(data.storeName ?? "Regionales por Mayor");
      setTextoAlCostado(data.textoAlCostado ?? "");
      setDesign({ ...(data.storefront ?? {}), storefrontWholesale: data.storefrontWholesale ?? null });
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeDesign = esMayorista ? (design?.storefrontWholesale ?? null) : design;
  const theme = activeDesign?.theme ?? { primary: "#ffffff", secondary: "#f3f4f6", text: "#111827", accent: "#059669" };
  // Logo: en modo mayorista se usa el logo propio del portal (si tiene); si no,
  // cae al logo general. En minorista, el logo general de siempre.
  const activeLogo: string | null = esMayorista ? (design?.storefrontWholesale?.logoUrl || logoUrl) : logoUrl;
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
  const menuItems: NavItem[] = (Array.isArray(activeDesign?.menuItems) ? activeDesign.menuItems : (esMayorista ? wholesaleDefaults : defaultItems))
    .filter((item: NavItem) => item.enabled && (esMayorista || item.id !== "wholesale"));
  const homeHref = esMayorista ? "/portal" : "/";

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-gray-100/70 backdrop-blur" style={{ backgroundColor: `${theme.primary}f5`, color: theme.text ?? (theme.primary === "#ffffff" ? "#111827" : "#ffffff") }}>
        <nav className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link href={homeHref} className="flex min-w-0 items-center gap-2 font-bold text-xl">
            {activeLogo ? <><img src={activeLogo} alt={storeName} style={{ height: logoAltura, width: "auto", objectFit: "contain" }} />{!esMayorista && textoAlCostado && <span className="truncate">{textoAlCostado}</span>}</> :
              <><Store size={24} /><span className="truncate">{storeName}</span></>}
          </Link>
          <div className="hidden md:flex items-center gap-6 text-sm">
            {menuItems.map(item => <Link key={item.id} href={withCanal(item.href)} className="opacity-85 transition-opacity hover:opacity-100">{item.label}</Link>)}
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
          {menuItems.map(item => <Link key={item.id} href={withCanal(item.href)} onClick={() => setMenuOpen(false)} className="block py-2 text-sm">{item.label}</Link>)}
        </div>}
      </header>
      {esMayorista && <nav aria-label="Navegación móvil mayorista" className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_18px_rgba(15,23,42,0.06)] backdrop-blur md:hidden">
        <div className="mx-auto grid h-16 max-w-lg grid-cols-3">
          <Link href={homeHref} className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium" style={{ color: theme.text }}><Home size={20}/><span>Inicio</span></Link>
          <Link href={withCanal("/productos")} className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium" style={{ color: theme.text }}><ShoppingBag size={20}/><span>Catálogo</span></Link>
          <Link href="/portal/pedidos" className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium" style={{ color: theme.text }}><ClipboardList size={20}/><span>Mis pedidos</span></Link>
        </div>
      </nav>}
      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />
    </>
  );
}
