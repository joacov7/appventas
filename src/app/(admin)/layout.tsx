"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import {
  LayoutDashboard, Package, ShoppingBag, Store, LogOut, Tag, Truck, Images,
  Users, BarChart2, Mail, Layers, Gift, RefreshCw, MessageCircle, TrendingDown,
  CircleDot, BookOpen, Megaphone, Menu, X, Settings, Paintbrush, Bot, Brain, Cpu, CheckSquare, Factory, Calculator, CalendarDays, Inbox, Clock, Heart, Receipt, HelpCircle, Wand2, Bell, PackageCheck, Eraser, Info, Tags, Film, Target, DollarSign, Handshake, Briefcase, KanbanSquare, ScrollText, ListChecks, ChevronDown, Route,
} from "lucide-react";

const GRUPOS = [
  { grupo: "Inicio", items: [
    { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
    { href: "/admin/ayuda", label: "Ayuda", icon: HelpCircle },
  ] },
  { grupo: "Ventas y operaciones", items: [
    { href: "/admin/ordenes", label: "Órdenes", icon: ShoppingBag },
    { href: "/admin/ventas", label: "Ventas manuales", icon: Receipt },
    { href: "/admin/pipeline", label: "Pipeline de ventas", icon: KanbanSquare },
    { href: "/admin/cotizador", label: "Cotizador", icon: Calculator },
    { href: "/admin/calculadora-ml", label: "Calculadora ML", icon: Calculator },
    { href: "/admin/titulos-ml", label: "Títulos ML (IA)", icon: Megaphone },
    { href: "/admin/deposito", label: "Depósito", icon: PackageCheck },
    { href: "/admin/envios", label: "Envíos", icon: Truck },
    { href: "/admin/mayorista", label: "Mayorista", icon: Layers },
    { href: "/admin/clientes", label: "Clientes mayoristas", icon: Store },
    { href: "/admin/cupones", label: "Cupones", icon: Tag },
  ] },
  { grupo: "Clientes y CRM", items: [
    { href: "/admin/bandeja", label: "Bandeja", icon: Inbox },
    { href: "/admin/captacion", label: "Captación", icon: Users },
    { href: "/admin/rutas-comerciales", label: "Rutas comerciales", icon: Route },
    { href: "/admin/seguimiento", label: "Seguimiento", icon: Clock },
    { href: "/admin/postventa", label: "Postventa", icon: Heart },
    { href: "/admin/referidos", label: "Referidos", icon: Gift },
    { href: "/admin/suscripciones", label: "Reposiciones", icon: RefreshCw },
    { href: "/admin/newsletter", label: "Newsletter", icon: Mail },
  ] },
  { grupo: "Productos y catálogo", items: [
    { href: "/admin/productos", label: "Productos", icon: Package },
    { href: "/admin/categorias", label: "Categorías", icon: Tags },
    { href: "/admin/fabricantes", label: "Fabricantes", icon: Factory },
    { href: "/admin/combos", label: "Combos", icon: Gift },
    { href: "/admin/catalogos", label: "Catálogos", icon: BookOpen },
    { href: "/admin/virolas", label: "Virolas", icon: CircleDot },
    { href: "/admin/personalizados", label: "Personalizados (mockup)", icon: Wand2 },
    { href: "/admin/quitar-fondo", label: "Quitar fondo", icon: Eraser },
    { href: "/admin/hero", label: "Hero Slider", icon: Images },
  ] },
  { grupo: "Marketing y métricas", items: [
    { href: "/admin/marketing", label: "Marketing", icon: CalendarDays },
    { href: "/admin/idea-viral", label: "Idea viral", icon: Target },
    { href: "/admin/videos", label: "Videos para redes", icon: Film },
    { href: "/admin/captacion/meta", label: "Meta Ads", icon: Megaphone },
    { href: "/admin/analytics", label: "Analytics", icon: BarChart2 },
    { href: "/admin/inteligencia", label: "Inteligencia comercial", icon: TrendingDown },
  ] },
  { grupo: "Inteligencia artificial", items: [
    { href: "/admin/jefe", label: "Jefe de Gabinete", icon: Briefcase },
    { href: "/admin/agentes", label: "Agentes", icon: Bot },
    { href: "/admin/ventas-agente", label: "Gerente de Ventas", icon: Handshake },
    { href: "/admin/decisiones", label: "Centro de Decisiones", icon: ListChecks },
    { href: "/admin/aprobaciones", label: "Aprobaciones", icon: CheckSquare },
    { href: "/admin/bitacora", label: "Bitácora de agentes", icon: ScrollText },
    { href: "/admin/ia", label: "Modelos y herramientas IA", icon: Cpu },
    { href: "/admin/ia-gasto", label: "Gasto de IA", icon: DollarSign },
    { href: "/admin/memoria", label: "Memoria", icon: Brain },
  ] },
  { grupo: "Administración y canales", items: [
    { href: "/admin/tiendas", label: "Gestión de tiendas", icon: Store },
    { href: "/admin/usuarios", label: "Usuarios y roles", icon: Users },
    { href: "/admin/aclaraciones", label: "Aclaraciones", icon: Info },
    { href: "/admin/whatsapp", label: "Bot WhatsApp", icon: MessageCircle },
    { href: "/admin/telegram", label: "Avisos Telegram", icon: Bell },
    { href: "/admin/configuracion", label: "Configuración", icon: Settings },
    { href: "/admin/personalizar", label: "Personalizar tienda minorista", icon: Paintbrush },
    { href: "/admin/personalizar-mayorista", label: "Personalizar tienda mayorista", icon: Paintbrush },
  ] },
];

// Secciones visibles para roles no-admin (debe coincidir con el middleware).
const PERMISOS_POR_ROL: Record<string, string[]> = {
  deposito: ["/admin/deposito"],
};

// Filtra los grupos/ítems del menú según el rol. El admin ve todo.
function gruposParaRol(rol: string | null) {
  if (!rol || rol === "admin") return GRUPOS;
  const permitidas = PERMISOS_POR_ROL[rol] ?? [];
  return GRUPOS
    .map(g => ({ ...g, items: g.items.filter(i => permitidas.some(p => i.href === p || i.href.startsWith(p + "/"))) }))
    .filter(g => g.items.length > 0);
}

// Lista plana derivada, para resolver la página actual (encabezado móvil).
const NAV = GRUPOS.flatMap(g => g.items);

function NavLinks({ pathname, rol, onNavigate }: { pathname: string; rol: string | null; onNavigate?: () => void }) {
  const grupos = gruposParaRol(rol);
  const grupoActivo = grupos.find(g => g.items.some(i => pathname === i.href || (i.href !== "/admin" && pathname.startsWith(i.href))));
  const [abiertos, setAbiertos] = useState<string[]>(grupoActivo ? [grupoActivo.grupo] : ["Inicio"]);

  useEffect(() => {
    if (grupoActivo) setAbiertos(prev => prev.includes(grupoActivo.grupo) ? prev : [...prev, grupoActivo.grupo]);
  }, [grupoActivo?.grupo]);

  function toggleGrupo(nombre: string) {
    setAbiertos(prev => prev.includes(nombre) ? prev.filter(x => x !== nombre) : [...prev, nombre]);
  }

  return (
    <nav className="flex-1 p-3 overflow-y-auto">
      {grupos.map(({ grupo, items }) => {
        const activo = items.some(i => pathname === i.href || (i.href !== "/admin" && pathname.startsWith(i.href)));
        const expandido = abiertos.includes(grupo);
        return (
          <section key={grupo} className="mb-2">
            <button
              type="button"
              onClick={() => toggleGrupo(grupo)}
              aria-expanded={expandido}
              className={`flex w-full items-center justify-between px-3 py-2 rounded-lg text-[11px] font-semibold uppercase tracking-wider transition-colors ${activo ? "text-slate-800 bg-slate-50" : "text-slate-400 hover:text-slate-700 hover:bg-slate-50"}`}
            >
              <span>{grupo}</span>
              <ChevronDown size={14} className={`transition-transform ${expandido ? "rotate-0" : "-rotate-90"}`} />
            </button>
            {expandido && (
              <div className="mt-1 space-y-0.5">
                {items.map(({ href, label, icon: Icon }) => {
                  const active = pathname === href || (href !== "/admin" && pathname.startsWith(href));
                  return (
                    <Link
                      key={href}
                      href={href}
                      onClick={onNavigate}
                      className={`flex items-center gap-3 px-3 py-2 rounded-xl text-sm transition-colors ${
                        active ? "bg-slate-900 text-white font-semibold" : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"
                      }`}
                    >
                      <Icon size={17} className={active ? "text-slate-300" : "text-slate-400"} />
                      {label}
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </nav>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [rol, setRol] = useState<string | null>(null);
  const [storeName, setStoreName] = useState("Regionales por Mayor");

  useEffect(() => {
    fetch("/api/auth/me").then(r => r.json()).then(d => setRol(d.rol ?? null)).catch(() => {});
    fetch("/api/store-config").then(r => r.json()).then(d => { if (d?.storeName) setStoreName(d.storeName); }).catch(() => {});
  }, []);

  const currentPage = NAV.find(n => n.href === pathname || (n.href !== "/admin" && pathname.startsWith(n.href)));

  return (
    <div className="admin-shell flex min-h-screen bg-slate-50 text-slate-900">
      {/* ── Desktop sidebar ── */}
      <aside className="hidden md:flex w-[264px] bg-white border-r border-slate-200/80 flex-col fixed h-full z-30">
        <div className="p-5 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-2 font-bold text-gray-900">
            <Store size={20} className="text-emerald-600" />
            {storeName} Admin
          </div>
        </div>
        <NavLinks pathname={pathname} rol={rol} />
        <div className="p-4 border-t shrink-0">
          <form action="/api/auth/admin-logout" method="POST">
            <button
              type="submit"
              className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-gray-500 hover:text-red-600 hover:bg-red-50 w-full transition-colors"
            >
              <LogOut size={17} />
              Cerrar sesión
            </button>
          </form>
        </div>
      </aside>

      {/* ── Mobile overlay ── */}
      {open && (
        <div
          className="fixed inset-0 bg-black/40 z-40 md:hidden"
          onClick={() => setOpen(false)}
        />
      )}

      {/* ── Mobile drawer ── */}
      <aside
        className={`fixed top-0 left-0 h-full w-72 bg-white z-50 flex flex-col shadow-2xl transition-transform duration-300 md:hidden ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="p-5 border-b flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 font-bold text-gray-900">
            <Store size={20} className="text-emerald-600" />
            {storeName} Admin
          </div>
          <button onClick={() => setOpen(false)} className="p-1 hover:bg-gray-100 rounded-lg">
            <X size={20} />
          </button>
        </div>
        <NavLinks pathname={pathname} rol={rol} onNavigate={() => setOpen(false)} />
        <div className="p-4 border-t shrink-0">
          <form action="/api/auth/admin-logout" method="POST">
            <button
              type="submit"
              className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-gray-500 hover:text-red-600 hover:bg-red-50 w-full transition-colors"
            >
              <LogOut size={17} />
              Cerrar sesión
            </button>
          </form>
        </div>
      </aside>

      {/* ── Main content ── */}
      <div className="flex-1 flex flex-col min-w-0 md:ml-[264px]">
        {/* Mobile top bar */}
        <header className="md:hidden sticky top-0 z-30 bg-white border-b px-4 py-3 flex items-center gap-3">
          <button
            onClick={() => setOpen(true)}
            className="p-1.5 hover:bg-gray-100 rounded-lg"
          >
            <Menu size={22} />
          </button>
          <div className="flex items-center gap-2 font-bold text-gray-900 text-sm">
            <Store size={17} className="text-emerald-600" />
            {currentPage?.label ?? "Admin"}
          </div>
        </header>

        <header className="hidden md:flex h-[66px] items-center justify-between border-b border-slate-200/80 bg-white/90 px-7 lg:px-9"><div><p className="text-[13px] font-semibold text-slate-900">{currentPage?.label ?? "Panel de administración"}</p><p className="text-[11px] text-slate-400">{storeName} <span className="px-1 text-slate-300">/</span> Administración</p></div><span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-medium text-slate-500">Panel administrativo</span></header>
        <main className="flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
