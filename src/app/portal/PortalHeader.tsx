import Link from "next/link";
import { Store, LogOut, Home, ShoppingBag, ClipboardList } from "lucide-react";

// Navegación del portal mayorista: barra superior en escritorio y navegación inferior en móvil.
export function PortalHeader() {
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-gray-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4 sm:h-16 sm:px-6">
          <Link href="/portal" className="flex min-w-0 items-center gap-2 font-bold text-gray-900">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Store size={19} />
            </span>
            <span className="truncate text-sm sm:text-base">Regionales por Mayor</span>
          </Link>

          <nav aria-label="Navegación principal" className="ml-auto hidden items-center gap-1 md:flex">
            <Link href="/portal" className="rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-50 hover:text-emerald-700">Inicio</Link>
            <Link href="/productos" className="rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-50 hover:text-emerald-700">Catálogo</Link>
            <Link href="/portal/pedidos" className="rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-50 hover:text-emerald-700">Mis pedidos</Link>
          </nav>

          <form action="/api/portal/logout" method="POST" className="ml-auto md:ml-2">
            <button type="submit" className="flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-gray-500 transition hover:bg-red-50 hover:text-red-600 sm:px-3 sm:text-sm">
              <LogOut size={16} /> <span className="hidden sm:inline">Cerrar sesión</span><span className="sm:hidden">Salir</span>
            </button>
          </form>
        </div>
      </header>

      <nav aria-label="Navegación móvil" className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_18px_rgba(15,23,42,0.06)] backdrop-blur md:hidden">
        <div className="mx-auto grid h-16 max-w-lg grid-cols-3">
          <Link href="/portal" className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-gray-600 transition hover:text-emerald-700">
            <Home size={20} /><span>Inicio</span>
          </Link>
          <Link href="/productos" className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-gray-600 transition hover:text-emerald-700">
            <ShoppingBag size={20} /><span>Catálogo</span>
          </Link>
          <Link href="/portal/pedidos" className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-gray-600 transition hover:text-emerald-700">
            <ClipboardList size={20} /><span>Mis pedidos</span>
          </Link>
        </div>
      </nav>
    </>
  );
}
