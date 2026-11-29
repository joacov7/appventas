export const dynamic = "force-dynamic";

import Link from "next/link";
import { PackageCheck, ShoppingBag, MessageCircle, Users, AlertTriangle, DollarSign, ArrowUpRight } from "lucide-react";
import { BriefingCard } from "@/components/admin/BriefingCard";
import { resumenDashboard } from "@/lib/services/dashboard.service";

export default async function AdminDashboard() {
  const r = await resumenDashboard().catch(() => null);
  const money = (n: number) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 0 }).format(n);
  const cards = r ? [
    { href: "/admin/deposito", label: "Pedidos a armar", value: r.pedidosArmar, sub: r.pedidosSinArmar > 0 ? r.pedidosSinArmar + " sin empezar" : "Todo en marcha", icon: PackageCheck, tone: "emerald", alert: r.pedidosSinArmar > 0 },
    { href: "/admin/ordenes", label: "Órdenes pendientes", value: r.ordenesPendientes, sub: "Esperando gestión", icon: ShoppingBag, tone: "blue", alert: r.ordenesPendientes > 0 },
    { href: "/admin/bandeja", label: "Conversaciones sin responder", value: r.convSinResponder, sub: "En WhatsApp", icon: MessageCircle, tone: "cyan", alert: r.convSinResponder > 0 },
    { href: "/admin/captacion", label: "Prospectos nuevos", value: r.prospectosNuevos, sub: "Sin contactar", icon: Users, tone: "violet", alert: false },
    { href: "/admin/productos", label: "Stock bajo / agotado", value: r.stockBajo + r.stockCero, sub: r.stockCero + " en 0 · " + r.stockBajo + " por agotarse", icon: AlertTriangle, tone: "amber", alert: r.stockCero > 0 },
    { href: "/admin/analytics", label: "Ingresos del mes", value: money(r.ingresosMes), sub: "Pagos aprobados", icon: DollarSign, tone: "slate", alert: false },
  ] : [];
  const tones: Record<string, string> = { emerald: "bg-emerald-50 text-emerald-700 ring-emerald-100", blue: "bg-blue-50 text-blue-700 ring-blue-100", cyan: "bg-cyan-50 text-cyan-700 ring-cyan-100", violet: "bg-violet-50 text-violet-700 ring-violet-100", amber: "bg-amber-50 text-amber-700 ring-amber-100", slate: "bg-slate-100 text-slate-700 ring-slate-200" };
  return (
    <div className="space-y-7">
      <section className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div><p className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-slate-400">Resumen operativo</p><h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-[30px]">Dashboard</h1><p className="mt-1 text-sm text-slate-500">Una vista general de la actividad de tu negocio.</p></div>
        <Link href="/admin/analytics" className="inline-flex w-fit items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50">Ver analytics <ArrowUpRight size={14} /></Link>
      </section>
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm"><BriefingCard /></section>
      <section>
        <div className="mb-3 flex items-center justify-between"><div><h2 className="text-sm font-bold text-slate-900">Indicadores principales</h2><p className="mt-0.5 text-xs text-slate-500">Datos operativos y comerciales disponibles.</p></div><span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">En tiempo real</span></div>
        {!r ? <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-5 text-sm text-amber-800">No se pudo cargar el resumen. Actualizá la página para volver a intentarlo.</div> :
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {cards.map(({ href, label, value, sub, icon: Icon, tone, alert }) => (
              <Link key={label} href={href} className="group rounded-xl border border-slate-200/80 bg-white p-5 shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md">
                <div className="flex items-start justify-between gap-3"><span className={"grid h-10 w-10 place-items-center rounded-xl ring-1 ring-inset " + tones[tone]}><Icon size={19} strokeWidth={1.9} /></span><span className="flex items-center gap-1.5">{alert && <span className="h-2 w-2 rounded-full bg-amber-500" />}<ArrowUpRight size={16} className="text-slate-300 transition-colors group-hover:text-slate-700" /></span></div>
                <div className="mt-5"><p className="text-[27px] font-bold leading-none tracking-tight text-slate-950">{value}</p><p className="mt-2 text-[13px] font-semibold text-slate-700">{label}</p><p className="mt-1 text-xs text-slate-400">{sub}</p></div>
              </Link>
            ))}
          </div>
        }
      </section>
    </div>
  );
}