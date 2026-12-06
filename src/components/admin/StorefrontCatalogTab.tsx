"use client";

import { useEffect, useState } from "react";
import { ArrowUp, ArrowDown, Eye, EyeOff, Star, Search, X } from "lucide-react";
import { ordenarCategorias } from "@/lib/storefront-home";

type Cat = { id: string; name: string; slug: string };
type Prod = { id: string; name: string };
export type CatalogoValue = {
  categoryOrder: string[];
  hiddenCategories: string[];
  featuredCategories: string[];
  featuredProducts: string[];
};

export function StorefrontCatalogTab({
  categories, value, onChange,
}: { categories: Cat[]; value: CatalogoValue; onChange: (v: CatalogoValue) => void }) {
  const [busqueda, setBusqueda] = useState("");
  const [resultados, setResultados] = useState<Prod[]>([]);
  const [seleccionados, setSeleccionados] = useState<Prod[]>([]);

  // Nombres de los productos ya elegidos (para mostrar los chips aunque no estén en la búsqueda).
  useEffect(() => {
    const faltan = value.featuredProducts.filter(id => !seleccionados.some(p => p.id === id));
    if (!faltan.length) return;
    fetch(`/api/productos?ids=${faltan.join(",")}`).then(r => r.json()).then(data => {
      const list: Prod[] = Array.isArray(data) ? data : (data.products ?? []);
      if (list.length) setSeleccionados(prev => [...prev, ...list.filter(p => !prev.some(q => q.id === p.id))]);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.featuredProducts.join(",")]);

  useEffect(() => {
    const q = busqueda.trim();
    if (q.length < 2) { setResultados([]); return; }
    const t = setTimeout(() => {
      fetch(`/api/productos?search=${encodeURIComponent(q)}`).then(r => r.json()).then(data => {
        const list: Prod[] = Array.isArray(data) ? data : (data.products ?? []);
        setResultados(list.slice(0, 20));
      }).catch(() => setResultados([]));
    }, 300);
    return () => clearTimeout(t);
  }, [busqueda]);

  const ordenadas = ordenarCategorias(categories, value);

  function reordenar(index: number, dir: -1 | 1) {
    const slugs = ordenadas.map(c => c.slug);
    const target = index + dir;
    if (target < 0 || target >= slugs.length) return;
    [slugs[index], slugs[target]] = [slugs[target], slugs[index]];
    onChange({ ...value, categoryOrder: slugs });
  }
  function toggleOculta(slug: string) {
    const hidden = value.hiddenCategories.includes(slug)
      ? value.hiddenCategories.filter(s => s !== slug)
      : [...value.hiddenCategories, slug];
    onChange({ ...value, hiddenCategories: hidden });
  }
  function toggleDestacada(slug: string) {
    const fav = value.featuredCategories.includes(slug)
      ? value.featuredCategories.filter(s => s !== slug)
      : [...value.featuredCategories, slug];
    onChange({ ...value, featuredCategories: fav });
  }
  function toggleProducto(p: Prod) {
    const ya = value.featuredProducts.includes(p.id);
    const next = ya ? value.featuredProducts.filter(id => id !== p.id) : [...value.featuredProducts, p.id];
    if (!ya) setSeleccionados(prev => prev.some(q => q.id === p.id) ? prev : [...prev, p]);
    onChange({ ...value, featuredProducts: next });
  }

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <div>
          <h2 className="font-semibold text-slate-900">Categorías</h2>
          <p className="mt-1 text-xs text-slate-500">Ordená, ocultá o destacá categorías solo en esta tienda. (El nombre y la imagen se editan en Catálogos → Categorías.)</p>
        </div>
        {categories.length === 0 && <p className="text-sm text-slate-400">No hay categorías cargadas.</p>}
        <div className="space-y-2">
          {ordenadas.map((c, i) => {
            const oculta = value.hiddenCategories.includes(c.slug);
            const destacada = value.featuredCategories.includes(c.slug);
            return (
              <div key={c.id} className={`flex items-center gap-2 rounded-xl border p-3 ${oculta ? "border-slate-100 bg-slate-50 opacity-60" : "border-slate-200 bg-white"}`}>
                <div className="flex flex-col">
                  <button type="button" onClick={() => reordenar(i, -1)} disabled={i === 0} className="text-slate-400 hover:text-slate-700 disabled:opacity-30" aria-label="Subir"><ArrowUp size={15} /></button>
                  <button type="button" onClick={() => reordenar(i, 1)} disabled={i === ordenadas.length - 1} className="text-slate-400 hover:text-slate-700 disabled:opacity-30" aria-label="Bajar"><ArrowDown size={15} /></button>
                </div>
                <span className="flex-1 text-sm font-medium text-slate-800">{c.name}</span>
                <button type="button" onClick={() => toggleDestacada(c.slug)} title="Destacar (aparece primero)" className={destacada ? "text-amber-500" : "text-slate-300 hover:text-amber-400"}><Star size={17} fill={destacada ? "currentColor" : "none"} /></button>
                <button type="button" onClick={() => toggleOculta(c.slug)} title={oculta ? "Mostrar" : "Ocultar"} className="text-slate-400 hover:text-slate-700">{oculta ? <EyeOff size={17} /> : <Eye size={17} />}</button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="space-y-3 border-t border-slate-100 pt-6">
        <div>
          <h2 className="font-semibold text-slate-900">Productos destacados</h2>
          <p className="mt-1 text-xs text-slate-500">Elegí qué productos aparecen en “Productos destacados”. Si no elegís ninguno, se usan los marcados como destacados en el catálogo.</p>
        </div>
        {seleccionados.filter(p => value.featuredProducts.includes(p.id)).length > 0 && (
          <div className="flex flex-wrap gap-2">
            {seleccionados.filter(p => value.featuredProducts.includes(p.id)).map(p => (
              <span key={p.id} className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3 py-1.5 text-xs font-medium text-white">
                {p.name}
                <button type="button" onClick={() => toggleProducto(p)} aria-label="Quitar"><X size={13} /></button>
              </span>
            ))}
          </div>
        )}
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar productos para destacar…" className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm" />
        </div>
        {resultados.length > 0 && (
          <div className="max-h-64 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2">
            {resultados.map(p => {
              const elegido = value.featuredProducts.includes(p.id);
              return (
                <label key={p.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-slate-50">
                  <input type="checkbox" checked={elegido} onChange={() => toggleProducto(p)} className="h-4 w-4 accent-slate-900" />
                  <span className="text-slate-700">{p.name}</span>
                </label>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
