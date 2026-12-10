"use client";

import { useState, useEffect } from "react";
import { Plus, Tag, Pencil, Trash2, Gift } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { formatPrice } from "@/lib/utils";

interface Coupon {
  id: string;
  code: string;
  type: "PERCENT" | "FIXED";
  value: number;
  minAmount: number | null;
  maxUses: number | null;
  uses: number;
  active: boolean;
  expiresAt: string | null;
}

type PrimeraCompra = { enabled: boolean; type: "PERCENT" | "FIXED"; value: number; minAmount: number | null };

export default function CuponesPage() {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const [code, setCode] = useState("");
  const [type, setType] = useState<"PERCENT" | "FIXED">("PERCENT");
  const [value, setValue] = useState("");
  const [minAmount, setMinAmount] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [expiresAt, setExpiresAt] = useState("");

  // ── Primera compra ──
  const [pc, setPc] = useState<PrimeraCompra>({ enabled: false, type: "PERCENT", value: 10, minAmount: null });
  const [pcSaving, setPcSaving] = useState(false);
  const [pcMsg, setPcMsg] = useState("");

  useEffect(() => {
    fetch("/api/cupones").then((r) => r.json()).then((d) => setCoupons(Array.isArray(d) ? d : [])).finally(() => setLoading(false));
    fetch("/api/cupones/primera-compra").then((r) => r.json()).then((d) => { if (d && typeof d.enabled === "boolean") setPc(d); }).catch(() => {});
  }, []);

  function resetForm() {
    setEditingId(null); setCode(""); setType("PERCENT"); setValue(""); setMinAmount(""); setMaxUses(""); setExpiresAt(""); setError("");
  }

  function startEdit(c: Coupon) {
    setEditingId(c.id);
    setCode(c.code); setType(c.type); setValue(String(c.value));
    setMinAmount(c.minAmount != null ? String(c.minAmount) : "");
    setMaxUses(c.maxUses != null ? String(c.maxUses) : "");
    setExpiresAt(c.expiresAt ? c.expiresAt.slice(0, 10) : "");
    setError(""); setShowForm(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true); setError("");
    try {
      const payload = {
        code, type, value: parseFloat(value),
        minAmount: minAmount ? parseFloat(minAmount) : (editingId ? null : undefined),
        maxUses: maxUses ? parseInt(maxUses) : (editingId ? null : undefined),
        expiresAt: expiresAt || (editingId ? null : undefined),
      };
      const res = await fetch(editingId ? `/api/cupones/${editingId}` : "/api/cupones", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail ?? (typeof data.error === "string" ? data.error : JSON.stringify(data.error)));
      setCoupons((prev) => editingId ? prev.map((c) => c.id === editingId ? data : c) : [data, ...prev]);
      setShowForm(false); resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setCreating(false);
    }
  }

  async function toggleActive(c: Coupon) {
    const res = await fetch(`/api/cupones/${c.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: !c.active }),
    });
    if (res.ok) { const data = await res.json(); setCoupons((prev) => prev.map((x) => x.id === c.id ? data : x)); }
  }

  async function remove(c: Coupon) {
    if (!confirm(`¿Eliminar el cupón ${c.code}? Esta acción no se puede deshacer.`)) return;
    const res = await fetch(`/api/cupones/${c.id}`, { method: "DELETE" });
    if (res.ok) { setCoupons((prev) => prev.filter((x) => x.id !== c.id)); }
    else { const d = await res.json().catch(() => ({})); alert(d.error ?? "No se pudo eliminar el cupón."); }
  }

  async function savePrimeraCompra() {
    setPcSaving(true); setPcMsg("");
    try {
      const res = await fetch("/api/cupones/primera-compra", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: pc.enabled, type: pc.type, value: Number(pc.value) || 0, minAmount: pc.minAmount }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "No se pudo guardar.");
      setPc(data); setPcMsg("Guardado.");
    } catch (err) {
      setPcMsg(err instanceof Error ? err.message : "Error al guardar.");
    } finally {
      setPcSaving(false);
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Cupones de descuento</h1>
        <Button onClick={() => { if (showForm) { setShowForm(false); resetForm(); } else { resetForm(); setShowForm(true); } }}>
          <Plus size={16} /> Nuevo cupón
        </Button>
      </div>

      {/* ── Descuento de primera compra ── */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6 mb-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-emerald-50 p-2"><Gift size={20} className="text-emerald-600" /></div>
            <div>
              <h2 className="font-semibold text-gray-900">Descuento de primera compra</h2>
              <p className="text-xs text-gray-500 mt-0.5 max-w-md">Se aplica automáticamente a clientes nuevos (sin compras previas), en minorista y mayorista. No se acumula con cupón ni referido; en mayorista se suma al descuento por escala. No toca productos con oferta propia.</p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
            <input type="checkbox" checked={pc.enabled} onChange={(e) => setPc({ ...pc, enabled: e.target.checked })} className="h-5 w-5 accent-emerald-600" />
            <span className="text-sm font-medium text-gray-700">{pc.enabled ? "Activo" : "Inactivo"}</span>
          </label>
        </div>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Tipo</label>
            <select value={pc.type} onChange={(e) => setPc({ ...pc, type: e.target.value as "PERCENT" | "FIXED" })}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-400">
              <option value="PERCENT">Porcentaje (%)</option>
              <option value="FIXED">Monto fijo ($)</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Valor {pc.type === "PERCENT" ? "(%)" : "(ARS)"}</label>
            <input type="number" min="0" value={pc.value} onChange={(e) => setPc({ ...pc, value: Number(e.target.value) })}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-400" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Monto mínimo (ARS)</label>
            <input type="number" min="0" value={pc.minAmount ?? ""} onChange={(e) => setPc({ ...pc, minAmount: e.target.value ? Number(e.target.value) : null })}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-400" />
          </div>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <Button onClick={savePrimeraCompra} loading={pcSaving}>Guardar</Button>
          {pcMsg && <span className="text-sm text-gray-500">{pcMsg}</span>}
        </div>
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="bg-white rounded-2xl border border-gray-100 p-6 mb-6 space-y-4">
          <h2 className="font-semibold text-gray-900">{editingId ? "Editar cupón" : "Crear cupón"}</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Código *</label>
              <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required
                placeholder="VERANO20"
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-400 font-mono" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Tipo *</label>
              <select value={type} onChange={(e) => setType(e.target.value as "PERCENT" | "FIXED")}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-400">
                <option value="PERCENT">Porcentaje (%)</option>
                <option value="FIXED">Monto fijo ($)</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Valor * {type === "PERCENT" ? "(%)" : "(ARS)"}
              </label>
              <input type="number" value={value} onChange={(e) => setValue(e.target.value)} required min="0"
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-400" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Monto mínimo (ARS)</label>
              <input type="number" value={minAmount} onChange={(e) => setMinAmount(e.target.value)} min="0"
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-400" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Usos máximos</label>
              <input type="number" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} min="1"
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-400" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Vence el</label>
              <input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-400" />
            </div>
          </div>
          {editingId && <p className="text-xs text-gray-400">Dejá "Monto mínimo", "Usos máximos" o "Vence el" vacíos para quitar esos límites.</p>}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-3">
            <Button type="submit" loading={creating}>{editingId ? "Guardar cambios" : "Crear cupón"}</Button>
            <Button type="button" variant="secondary" onClick={() => { setShowForm(false); resetForm(); }}>Cancelar</Button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
        {loading ? (
          <div className="py-12 text-center text-gray-400">Cargando...</div>
        ) : coupons.length === 0 ? (
          <div className="py-12 text-center text-gray-400">No hay cupones aún.</div>
        ) : (
          <div className="overflow-x-auto"><table className="w-full text-sm min-w-[640px]">
            <thead className="bg-gray-50 border-b border-gray-100">
              <tr>
                {["Código", "Descuento", "Mín.", "Usos", "Vence", "Estado", ""].map((h, i) => (
                  <th key={i} className="text-left px-4 py-3 font-medium text-gray-500">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {coupons.map((c) => (
                <tr key={c.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-mono font-semibold text-gray-900 flex items-center gap-2">
                    <Tag size={14} className="text-emerald-500" /> {c.code}
                  </td>
                  <td className="px-4 py-3 text-gray-700">
                    {c.type === "PERCENT" ? `${c.value}%` : formatPrice(c.value)}
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {c.minAmount ? formatPrice(Number(c.minAmount)) : "—"}
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {c.uses}{c.maxUses ? `/${c.maxUses}` : ""}
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {c.expiresAt ? new Date(c.expiresAt).toLocaleDateString("es-AR") : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <button onClick={() => toggleActive(c)} title="Activar / desactivar"
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium transition-colors ${
                        c.active ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200" : "bg-gray-100 text-gray-500 hover:bg-gray-200"
                      }`}>
                      {c.active ? "Activo" : "Inactivo"}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1 justify-end">
                      <button onClick={() => startEdit(c)} aria-label={`Editar ${c.code}`} className="p-2 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100">
                        <Pencil size={15} />
                      </button>
                      <button onClick={() => remove(c)} aria-label={`Eliminar ${c.code}`} className="p-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50">
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}
