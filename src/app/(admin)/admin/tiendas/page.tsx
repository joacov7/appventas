"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, Save, Store, ShoppingBag } from "lucide-react";

type Config = {
  retail: { enabled: boolean };
  wholesale: { enabled: boolean; loginRequired: boolean };
  primary: "minorista" | "mayorista";
};

const DEFAULT: Config = {
  retail: { enabled: true },
  wholesale: { enabled: true, loginRequired: true },
  primary: "minorista",
};

export default function TiendasPage() {
  const [config, setConfig] = useState<Config>(DEFAULT);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    fetch("/api/storefront-management")
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "No se pudo cargar");
        setConfig(data);
      })
      .catch(error => setMessage(error.message))
      .finally(() => setLoading(false));
  }, []);

  function toggle(channel: "retail" | "wholesale", enabled: boolean) {
    setConfig(current => {
      const next: Config = { ...current, [channel]: { ...current[channel], enabled } };
      if (!enabled && current.primary === (channel === "retail" ? "minorista" : "mayorista")) {
        next.primary = channel === "retail" ? "mayorista" : "minorista";
      }
      if (!next.retail.enabled && !next.wholesale.enabled) return current;
      return next;
    });
  }

  async function save() {
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/storefront-management", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo guardar");
      setMessage("Configuración de tiendas guardada.");
    } catch (error: any) {
      setMessage(error.message || "Ocurrió un error");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="p-8 text-sm text-slate-500">Cargando tiendas...</div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <p className="text-xs font-bold uppercase tracking-[.18em] text-slate-400">Canales de venta</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-950">Gestión de tiendas</h1>
        <p className="mt-1 text-sm text-slate-500">Administrá la disponibilidad de cada canal y elegí cuál será el acceso principal.</p>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><ShoppingBag size={21}/></span>
            <div><h2 className="font-semibold text-slate-900">Tienda minorista</h2><p className="text-xs text-slate-500">Venta al consumidor final</p></div>
          </div>
          <label className="mt-5 flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
            <span className="text-sm font-medium text-slate-700">Tienda activa</span>
            <input type="checkbox" checked={config.retail.enabled} onChange={e => toggle("retail", e.target.checked)} className="h-5 w-5 accent-emerald-600"/>
          </label>
          <button onClick={() => setConfig(c => ({ ...c, primary: "minorista" }))} disabled={!config.retail.enabled} className={"mt-3 w-full rounded-xl border px-3 py-2.5 text-sm font-semibold " + (config.primary === "minorista" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-slate-200 text-slate-600 disabled:opacity-40")}>
            {config.primary === "minorista" ? "Tienda principal" : "Establecer como principal"}
          </button>
          <Link href="/admin/personalizar" className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-emerald-700">Diseño minorista <ExternalLink size={14}/></Link>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-teal-50 text-teal-700"><Store size={21}/></span>
            <div><h2 className="font-semibold text-slate-900">Tienda mayorista</h2><p className="text-xs text-slate-500">Venta a comercios y distribuidores</p></div>
          </div>
          <label className="mt-5 flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
            <span className="text-sm font-medium text-slate-700">Tienda activa</span>
            <input type="checkbox" checked={config.wholesale.enabled} onChange={e => toggle("wholesale", e.target.checked)} className="h-5 w-5 accent-emerald-600"/>
          </label>
          <button onClick={() => setConfig(c => ({ ...c, primary: "mayorista" }))} disabled={!config.wholesale.enabled} className={"mt-3 w-full rounded-xl border px-3 py-2.5 text-sm font-semibold " + (config.primary === "mayorista" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-slate-200 text-slate-600 disabled:opacity-40")}>
            {config.primary === "mayorista" ? "Tienda principal" : "Establecer como principal"}
          </button>
          <label className="mt-3 flex items-start justify-between gap-3 rounded-xl bg-slate-50 p-3">
            <span>
              <span className="block text-sm font-medium text-slate-700">Requerir inicio de sesión</span>
              <span className="mt-0.5 block text-xs text-slate-500">Si lo desactivás, cualquiera puede ver el catálogo mayorista y hacer pedidos sin crear cuenta (login opcional).</span>
            </span>
            <input type="checkbox" checked={config.wholesale.loginRequired} onChange={e => setConfig(c => ({ ...c, wholesale: { ...c.wholesale, loginRequired: e.target.checked } }))} className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-600"/>
          </label>
          <Link href="/admin/personalizar-mayorista" className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-emerald-700">Diseño mayorista <ExternalLink size={14}/></Link>
        </section>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold text-slate-900">Reglas de administración</h2>
        <ul className="mt-3 space-y-2 text-sm text-slate-600">
          <li>• Las dos tiendas pueden estar activas al mismo tiempo.</li>
          <li>• La tienda principal se puede cambiar sin apagar la otra.</li>
          <li>• Desactivar una tienda no elimina sus productos, precios, diseños ni pedidos.</li>
          <li>• Los productos y el inventario se mantienen compartidos; los precios por canal siguen separados.</li>
        </ul>
      </section>

      {message && <p role="status" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">{message}</p>}
      <button onClick={save} disabled={saving || (!config.retail.enabled && !config.wholesale.enabled)} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">
        {saving ? "Guardando..." : "Guardar configuración"}
        <Save size={16}/>
      </button>
    </div>
  );
}
