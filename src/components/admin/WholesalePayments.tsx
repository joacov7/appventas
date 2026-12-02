"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { formatPrice } from "@/lib/utils";

type Pago = {
  id: string; medium: "TRANSFERENCIA" | "EFECTIVO" | "OTRO"; amount: number;
  paid_at: string; reference: string | null; notes: string | null;
  status: "CONFIRMED" | "VOIDED"; confirmed_by: string; created_at: string;
  voided_at?: string | null; voided_by?: string | null; void_reason?: string | null;
};
type Props = { orderId: string; total: number; status: string };

const MEDIOS = [
  { value: "TRANSFERENCIA", label: "Transferencia" },
  { value: "EFECTIVO", label: "Efectivo" },
  { value: "OTRO", label: "Otro medio" },
] as const;

export default function WholesalePayments({ orderId, total, status }: Props) {
  const [payments, setPayments] = useState<Pago[]>([]);
  const [paid, setPaid] = useState(0);
  const [remaining, setRemaining] = useState(total);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [medium, setMedium] = useState<(typeof MEDIOS)[number]["value"]>("TRANSFERENCIA");
  const [amount, setAmount] = useState("");
  const [paidAt, setPaidAt] = useState("");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const response = await fetch(`/api/ordenes/${orderId}/pagos-mayoristas`, { cache: "no-store" });
    if (response.ok) {
      const rows: Pago[] = await response.json();
      setPayments(rows);
      const confirmed = rows.filter(p => p.status === "CONFIRMED").reduce((sum, p) => sum + Number(p.amount), 0);
      setPaid(confirmed);
      setRemaining(Math.max(0, total - confirmed));
    } else {
      const data = await response.json().catch(() => ({}));
      setError(data.error ?? "No se pudieron cargar los pagos");
    }
    setLoading(false);
  }, [orderId, total]);

  useEffect(() => {
    setPaidAt(new Date().toISOString().slice(0, 10));
    load();
  }, [load]);

  async function registrar() {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) { setError("Ingresá un importe válido."); return; }
    if (value > remaining + 0.001) { setError("El importe supera el saldo pendiente."); return; }
    setSaving(true); setError("");
    const response = await fetch(`/api/ordenes/${orderId}/pagos-mayoristas`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        medium, amount: value, paidAt: new Date(`${paidAt}T12:00:00-03:00`).toISOString(),
        reference: reference.trim() || null, notes: notes.trim() || null,
        idempotencyKey: crypto.randomUUID(),
      }),
    });
    const data = await response.json().catch(() => ({}));
    setSaving(false);
    if (!response.ok) { setError(data.error ?? "No se pudo registrar el pago."); return; }
    setAmount(""); setReference(""); setNotes("");
    await load();
  }

  async function anular(payment: Pago) {
    const reason = window.prompt("Motivo de anulación (obligatorio):");
    if (!reason || reason.trim().length < 3) return;
    const response = await fetch(`/api/ordenes/${orderId}/pagos-mayoristas/${payment.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: reason.trim() }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { setError(data.error ?? "No se pudo anular el pago."); return; }
    setError("");
    await load();
  }

  const dispatched = status === "SHIPPED" || status === "DELIVERED";
  return (
    <section className="bg-white rounded-2xl border border-gray-100 p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-gray-900">Cobros mayoristas</h2>
          <p className="text-xs text-gray-500">Registro administrativo · fuera de Mercado Pago</p>
        </div>
        <Badge variant={remaining <= 0.01 ? "success" : paid > 0 ? "warning" : "default"}>
          {remaining <= 0.01 ? "Pagado" : paid > 0 ? "Pago parcial" : "Pendiente"}
        </Badge>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-gray-50 p-3"><p className="text-xs text-gray-500">Liquidación</p><p className="font-semibold">{formatPrice(total)}</p></div>
        <div className="rounded-xl bg-gray-50 p-3"><p className="text-xs text-gray-500">Cobrado</p><p className="font-semibold text-emerald-700">{formatPrice(paid)}</p></div>
        <div className="rounded-xl bg-gray-50 p-3"><p className="text-xs text-gray-500">Pendiente</p><p className="font-semibold text-amber-700">{formatPrice(remaining)}</p></div>
      </div>

      {!dispatched && remaining > 0.01 && (
        <div className="border rounded-xl p-4 space-y-3">
          <h3 className="text-sm font-medium text-gray-800">Registrar cobro</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs text-gray-500">Medio
              <select value={medium} onChange={e => setMedium(e.target.value as typeof medium)} className="block w-full mt-1 border rounded-lg px-3 py-2 text-sm bg-white">
                {MEDIOS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </label>
            <label className="text-xs text-gray-500">Importe
              <input type="number" min="0.01" step="0.01" max={remaining} value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" className="block w-full mt-1 border rounded-lg px-3 py-2 text-sm" />
            </label>
            <label className="text-xs text-gray-500">Fecha de pago
              <input type="date" value={paidAt} onChange={e => setPaidAt(e.target.value)} className="block w-full mt-1 border rounded-lg px-3 py-2 text-sm" />
            </label>
            <label className="text-xs text-gray-500">Comprobante / referencia
              <input value={reference} onChange={e => setReference(e.target.value)} maxLength={180} placeholder="N.º de transferencia" className="block w-full mt-1 border rounded-lg px-3 py-2 text-sm" />
            </label>
          </div>
          <label className="block text-xs text-gray-500">Observaciones
            <input value={notes} onChange={e => setNotes(e.target.value)} maxLength={1000} className="block w-full mt-1 border rounded-lg px-3 py-2 text-sm" />
          </label>
          <button onClick={registrar} disabled={saving || loading || !paidAt} className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2.5 rounded-xl">
            {saving ? "Registrando..." : "Confirmar cobro"}
          </button>
        </div>
      )}
      {dispatched && <p className="text-xs text-gray-500">Pedido despachado. Los cobros ya no se pueden anular desde esta pantalla.</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="space-y-2">
        <h3 className="text-sm font-medium text-gray-800">Historial</h3>
        {loading ? <p className="text-xs text-gray-400">Cargando pagos...</p> : payments.length === 0 ? <p className="text-xs text-gray-400">Todavía no hay cobros registrados.</p> : payments.map(payment => (
          <div key={payment.id} className="border rounded-xl p-3 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-semibold">{formatPrice(Number(payment.amount))}</span>
                <Badge variant={payment.status === "CONFIRMED" ? "success" : "danger"}>{payment.status === "CONFIRMED" ? "Confirmado" : "Anulado"}</Badge>
                <span className="text-xs text-gray-500">{MEDIOS.find(m => m.value === payment.medium)?.label ?? payment.medium}</span>
              </div>
              <p className="text-xs text-gray-500">{new Date(payment.paid_at).toLocaleDateString("es-AR")} · {payment.reference || "Sin referencia"} · Registró: {payment.confirmed_by}</p>
              {payment.status === "VOIDED" && <p className="text-xs text-red-600">Anulado por {payment.voided_by}: {payment.void_reason}</p>}
              {payment.notes && <p className="text-xs text-gray-500">{payment.notes}</p>}
            </div>
            {payment.status === "CONFIRMED" && !dispatched && <button onClick={() => anular(payment)} className="text-xs text-red-600 hover:underline self-start">Anular con motivo</button>}
          </div>
        ))}
      </div>
    </section>
  );
}
