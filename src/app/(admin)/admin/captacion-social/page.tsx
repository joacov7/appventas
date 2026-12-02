"use client";

import { useCallback, useEffect, useState } from "react";

type Prospect = {
  id: string;
  platform: "FACEBOOK" | "INSTAGRAM";
  authorHandle: string | null;
  authorName: string | null;
  profileUrl: string | null;
  sourcePostUrl: string;
  commentText: string;
  commentCreatedAt: string | null;
  intent: string;
  segment: string;
  score: number;
  scoreReasons: string[] | null;
  status: string;
  contactPermission: string;
};

const STATUSES = ["NEW", "REVIEWED", "QUALIFIED", "CONTACT_APPROVED", "CONTACTED", "REPLIED", "WON", "LOST", "DISMISSED", "DO_NOT_CONTACT"];
const INTENTS = ["BUYING_NOW", "ASKING_PRICE", "ASKING_RECOMMENDATION", "LOOKING_FOR_RESELLER", "WHOLESALE_INTEREST", "COMPLAINT", "GENERAL_INTEREST", "IRRELEVANT", "UNKNOWN"];
const label = (value: string) => ({
  BUYING_NOW: "Quiere comprar",
  ASKING_PRICE: "Consulta precio",
  ASKING_RECOMMENDATION: "Pide recomendación",
  LOOKING_FOR_RESELLER: "Busca punto de venta",
  WHOLESALE_INTEREST: "Interés mayorista",
  COMPLAINT: "Reclamo",
  GENERAL_INTEREST: "Interés general",
  IRRELEVANT: "Irrelevante",
  UNKNOWN: "Sin clasificar",
  RETAIL_BUYER: "Comprador minorista",
  RESELLER: "Revendedor",
  RETAIL_STORE: "Comercio",
  WHOLESALER: "Mayorista",
  MAKER: "Fabricante",
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  NEW: "Nuevo",
  REVIEWED: "Revisado",
  QUALIFIED: "Calificado",
  CONTACT_APPROVED: "Contacto aprobado",
  CONTACTED: "Contactado",
  REPLIED: "Respondió",
  WON: "Venta",
  LOST: "Perdido",
  DISMISSED: "Descartado",
  DO_NOT_CONTACT: "No contactar",
}[value] ?? value);

export default function CaptacionSocialPage() {
  const [items, setItems] = useState<Prospect[]>([]);
  const [total, setTotal] = useState(0);
  const [platform, setPlatform] = useState("");
  const [intent, setIntent] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (platform) params.set("platform", platform);
      if (intent) params.set("intent", intent);
      if (status) params.set("status", status);
      if (q.trim()) params.set("q", q.trim());
      const res = await fetch(`/api/captacion/social/prospectos?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error("No se pudo cargar la bandeja.");
      const data = await res.json();
      setItems(data.items ?? []);
      setTotal(data.total ?? 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error inesperado.");
    } finally {
      setLoading(false);
    }
  }, [platform, intent, status, q]);

  useEffect(() => { void load(); }, [load]);

  async function changeStatus(id: string, nextStatus: string) {
    setSaving(id);
    try {
      const res = await fetch("/api/captacion/social/prospectos", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status: nextStatus }),
      });
      if (!res.ok) throw new Error("No se pudo guardar el estado.");
      setItems(current => current.map(item => item.id === id ? { ...item, status: nextStatus } : item));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error inesperado.");
    } finally {
      setSaving(null);
    }
  }

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-violet-600">AppVentas · Prospección</p>
          <h1 className="text-2xl font-bold text-gray-900">Captación social</h1>
          <p className="mt-1 text-sm text-gray-500">Conversaciones públicas sobre mates y accesorios. Revisá cada oportunidad antes de actuar.</p>
        </div>
        <div className="rounded-xl border bg-white px-4 py-2 text-sm">
          <span className="text-gray-500">Prospectos</span>
          <strong className="ml-2 text-gray-900">{total}</strong>
        </div>
      </header>

      <section className="grid grid-cols-1 gap-2 sm:grid-cols-4">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar comentario o autor…" className="min-w-0 rounded-xl border bg-white px-3 py-2 text-sm" />
        <select value={platform} onChange={e => setPlatform(e.target.value)} className="rounded-xl border bg-white px-3 py-2 text-sm">
          <option value="">Todas las plataformas</option><option value="FACEBOOK">Facebook</option><option value="INSTAGRAM">Instagram</option>
        </select>
        <select value={intent} onChange={e => setIntent(e.target.value)} className="rounded-xl border bg-white px-3 py-2 text-sm">
          <option value="">Todas las intenciones</option>{INTENTS.map(v => <option key={v} value={v}>{label(v)}</option>)}
        </select>
        <select value={status} onChange={e => setStatus(e.target.value)} className="rounded-xl border bg-white px-3 py-2 text-sm">
          <option value="">Todos los estados</option>{STATUSES.map(v => <option key={v} value={v}>{label(v)}</option>)}
        </select>
      </section>

      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading ? <p className="py-12 text-center text-sm text-gray-500">Cargando prospectos…</p>
        : items.length === 0 ? <div className="rounded-2xl border border-dashed bg-white p-10 text-center"><p className="font-medium text-gray-800">Todavía no hay comentarios capturados</p><p className="mt-1 text-sm text-gray-500">Cuando ingrese un lote normalizado, aparecerá en esta bandeja.</p></div>
        : <section className="space-y-3">
          {items.map(item => <article key={item.id} className="rounded-2xl border bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">{label(item.platform)}</span>
              <span className="rounded-full bg-violet-50 px-2 py-1 text-xs font-medium text-violet-700">{label(item.intent)}</span>
              <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">{item.score}/100</span>
              <span className="ml-auto text-xs text-gray-400">{item.commentCreatedAt ? new Date(item.commentCreatedAt).toLocaleString("es-AR") : "Fecha no disponible"}</span>
            </div>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-gray-800">{item.commentText}</p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 text-xs text-gray-500">
                {item.authorName || (item.authorHandle ? `@${item.authorHandle}` : "Autor no identificado")}
                {item.profileUrl && <> · <a href={item.profileUrl} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">Perfil público</a></>}
                {" · "}<a href={item.sourcePostUrl} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">Ver publicación</a>
              </div>
              <select aria-label="Estado del prospecto" disabled={saving === item.id} value={item.status} onChange={e => void changeStatus(item.id, e.target.value)} className="max-w-full rounded-lg border bg-white px-2 py-1.5 text-xs">
                {STATUSES.map(v => <option key={v} value={v}>{label(v)}</option>)}
              </select>
            </div>
            <p className="mt-2 text-[11px] text-gray-400">Permiso de contacto: {item.contactPermission === "NOT_GRANTED" ? "No otorgado. No enviar mensaje privado." : item.contactPermission}</p>
          </article>)}
        </section>}
    </main>
  );
}
