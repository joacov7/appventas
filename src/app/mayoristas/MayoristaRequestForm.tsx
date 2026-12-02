"use client";

import { useState } from "react";
import { Check } from "lucide-react";

type Segmento = "comercio_revendedor" | "comprador_particular" | "emprendedor_reventa";

export function MayoristaRequestForm() {
  const [form, setForm] = useState({
    nombre: "", empresa: "", telefono: "", email: "", provincia: "", intereses: "", mensaje: "",
    segmento: "comercio_revendedor" as Segmento, consentimiento_contacto: false, website_trap: "",
  });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm(current => ({ ...current, [key]: value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.nombre.trim() || (!form.telefono.trim() && !form.email.trim())) {
      setError("Completá tu nombre y al menos un medio de contacto.");
      return;
    }
    if (!form.consentimiento_contacto) {
      setError("Autorizá que podamos responder tu consulta.");
      return;
    }
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/mayorista-solicitud", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, origen: "landing_materos" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo enviar");
      setSent(true);
    } catch (err: any) {
      setError(err?.message || "Hubo un error. Intentá de nuevo.");
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <div className="text-center py-10 space-y-3">
        <div className="w-14 h-14 bg-amber-500 rounded-full flex items-center justify-center mx-auto">
          <Check size={28} className="text-black" />
        </div>
        <h3 className="text-xl font-bold">¡Consulta recibida!</h3>
        <p className="text-white/60 text-sm">Vamos a revisar lo que buscás y te contactaremos por el medio que nos dejaste.</p>
      </div>
    );
  }

  const inputClass = "w-full bg-white/10 border border-white/20 text-white placeholder-white/30 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400";

  return (
    <form onSubmit={submit} className="space-y-4">
      <fieldset>
        <legend className="text-sm text-white/80 font-semibold mb-2">¿Qué estás buscando?</legend>
        <div className="grid gap-2">
          {([
            ["comercio_revendedor", "Tengo un comercio o ya revendo"],
            ["comprador_particular", "Quiero comprar para mí"],
            ["emprendedor_reventa", "Quiero empezar a revender"],
          ] as [Segmento, string][]).map(([value, label]) => (
            <label key={value} className={"flex items-center gap-3 rounded-xl border px-3 py-3 cursor-pointer " + (form.segmento === value ? "border-amber-400 bg-amber-400/10" : "border-white/15 bg-white/5")}>
              <input type="radio" name="segmento" value={value} checked={form.segmento === value}
                onChange={() => set("segmento", value)} className="accent-amber-400" />
              <span className="text-sm">{label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {[
        { key: "nombre" as const, label: "Nombre y apellido", placeholder: "Juan Pérez" },
        { key: "empresa" as const, label: "Comercio / emprendimiento", placeholder: "Nombre del local (opcional)" },
        { key: "telefono" as const, label: "WhatsApp", placeholder: "+54 9 ..." },
        { key: "email" as const, label: "Email", placeholder: "juan@ejemplo.com" },
        { key: "provincia" as const, label: "Provincia", placeholder: "Entre Ríos" },
      ].map(({ key, label, placeholder }) => (
        <div key={key}>
          <label className="text-sm text-white/70 block mb-1">{label}</label>
          <input value={form[key]} onChange={e => set(key, e.target.value)} placeholder={placeholder}
            required={key === "nombre"} className={inputClass} />
        </div>
      ))}

      <div>
        <label className="text-sm text-white/70 block mb-1">¿Qué productos te interesan?</label>
        <input value={form.intereses} onChange={e => set("intereses", e.target.value)}
          placeholder="Mates, bombillas, materas, termos..." className={inputClass} />
      </div>
      <div>
        <label className="text-sm text-white/70 block mb-1">Contanos un poco más (opcional)</label>
        <textarea value={form.mensaje} onChange={e => set("mensaje", e.target.value)}
          placeholder="Qué buscás, cantidades aproximadas, si tenés local..." rows={3}
          className={inputClass + " resize-none"} />
      </div>

      <div aria-hidden="true" className="absolute -left-[10000px] top-auto w-px h-px overflow-hidden">
        <label>Dejá vacío este campo<input tabIndex={-1} autoComplete="off" value={form.website_trap}
          onChange={e => set("website_trap", e.target.value)} /></label>
      </div>

      <label className="flex items-start gap-2 text-xs text-white/70">
        <input type="checkbox" checked={form.consentimiento_contacto}
          onChange={e => set("consentimiento_contacto", e.target.checked)} className="mt-0.5 accent-amber-400" />
        <span>Autorizo que utilicen mis datos para responder esta consulta y enviarme información relacionada con los productos que solicité.</span>
      </label>

      {error && <p className="text-red-400 text-sm">{error}</p>}
      <button type="submit" disabled={sending}
        className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black font-bold py-3 rounded-xl transition-colors">
        {sending ? "Enviando..." : "Enviar consulta"}
      </button>
      <p className="text-white/40 text-xs text-center">Podés solicitar que no volvamos a contactarte.</p>
    </form>
  );
}
