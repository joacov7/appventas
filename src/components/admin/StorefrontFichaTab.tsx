"use client";

import type { FichaProducto } from "@/lib/storefront-home";

function ToggleRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
      <span className="min-w-0"><span className="block text-sm font-medium text-slate-800">{label}</span>{hint && <span className="block text-xs text-slate-500">{hint}</span>}</span>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} className="h-5 w-5 shrink-0 accent-slate-900" />
    </label>
  );
}

export function StorefrontFichaTab({ value, onChange }: { value: FichaProducto; onChange: (v: FichaProducto) => void }) {
  const set = (patch: Partial<FichaProducto>) => onChange({ ...value, ...patch });
  const setBadge = (i: number, patch: Partial<FichaProducto["badges"][number]>) =>
    onChange({ ...value, badges: value.badges.map((b, j) => j === i ? { ...b, ...patch } : b) });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-semibold text-slate-900">Ficha de producto</h2>
        <p className="mt-1 text-xs text-slate-500">Elegí qué mostrar en la página de cada producto y editá los textos. Aplica solo a esta tienda.</p>
      </div>

      <div className="space-y-2">
        <ToggleRow label="“X personas viendo esto ahora”" hint="Contador de interés (estimado)" checked={value.showViewers} onChange={v => set({ showViewers: v })} />
        <ToggleRow label="Cuotas" hint="“N cuotas de $…”" checked={value.showCuotas} onChange={v => set({ showCuotas: v })} />
        <ToggleRow label="Descuento por monto del carrito" hint="Tabla de descuentos por volumen" checked={value.showVolumePricing} onChange={v => set({ showVolumePricing: v })} />
      </div>

      <div className="space-y-2 border-t border-slate-100 pt-5">
        <ToggleRow label="Estado de stock" checked={value.showStock} onChange={v => set({ showStock: v })} />
        {value.showStock && (
          <input value={value.stockText} onChange={e => set({ stockText: e.target.value })} placeholder="En stock — listo para despachar" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        )}
      </div>

      <div className="space-y-2 border-t border-slate-100 pt-5">
        <ToggleRow label="Aviso de reposición" hint="Invita a suscribirse para avisar cuando reponés" checked={value.showReposicion} onChange={v => set({ showReposicion: v })} />
        {value.showReposicion && (
          <input value={value.reposicionText} onChange={e => set({ reposicionText: e.target.value })} placeholder="¿Lo usás seguido? Suscribite…" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        )}
      </div>

      <div className="space-y-3 border-t border-slate-100 pt-5">
        <ToggleRow label="Sellos de confianza" hint="Cuotas · Envío · Compra protegida" checked={value.showBadges} onChange={v => set({ showBadges: v })} />
        {value.showBadges && (
          <div className="space-y-2">
            {value.badges.map((b, i) => (
              <div key={i} className="flex items-center gap-2 rounded-xl border border-slate-200 p-2.5">
                <input type="checkbox" checked={b.enabled} onChange={e => setBadge(i, { enabled: e.target.checked })} className="h-4 w-4 shrink-0 accent-slate-900" />
                <input value={b.label} onChange={e => setBadge(i, { label: e.target.value })} placeholder="Título" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm" />
                <input value={b.sub} onChange={e => setBadge(i, { sub: e.target.value })} placeholder="Subtítulo" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm" />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
