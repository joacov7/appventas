"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Store, CheckCircle2 } from "lucide-react";

export default function PortalRegistro() {
  const [f, setF] = useState({ nombre: "", empresa: "", telefono: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [listo, setListo] = useState(false);
  const [logo, setLogo] = useState<string | null>(null);
  const [storeName, setStoreName] = useState("Regionales por Mayor");
  const [theme, setTheme] = useState({ primary: "#047857", secondary: "#ecfdf5", background: "#ffffff", text: "#111827", cardText: "#111827" });

  useEffect(() => {
    fetch("/api/store-config").then(r => r.json()).then(data => {
      const d = data?.storefrontWholesale;
      if (d?.theme) setTheme(t => ({ ...t, ...d.theme }));
      if (d?.logoUrl) setLogo(d.logoUrl);
      if (data?.storeName) setStoreName(data.storeName);
    }).catch(() => {});
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setError("");
    const r = await fetch("/api/portal/registro", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f),
    });
    setLoading(false);
    if (r.ok) setListo(true);
    else setError((await r.json().catch(() => ({}))).error ?? "No se pudo registrar");
  }

  if (listo) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4" style={{ backgroundColor: theme.background }}>
        <div className="rounded-2xl border border-black/10 shadow-sm p-8 w-full max-w-sm text-center space-y-4" style={{ backgroundColor: theme.secondary, color: theme.cardText }}>
          <CheckCircle2 size={40} className="mx-auto" style={{ color: theme.primary }} />
          <h1 className="text-xl font-bold" style={{ color: theme.cardText }}>¡Cuenta creada!</h1>
          <p className="text-sm opacity-70" style={{ color: theme.cardText }}>Tu cuenta quedó <b>pendiente de aprobación</b>. Te avisamos cuando esté lista para que puedas ingresar.</p>
          <Link href="/portal/login" className="inline-block font-medium hover:underline" style={{ color: theme.primary }}>Volver al inicio</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-8" style={{ backgroundColor: theme.background }}>
      <div className="rounded-2xl border border-black/10 shadow-sm p-8 w-full max-w-sm space-y-6" style={{ backgroundColor: theme.secondary, color: theme.cardText }}>
        <div className="text-center space-y-2">
          <div className="flex justify-center">
            {logo
              ? <img src={logo} alt={storeName} className="h-14 w-auto object-contain" />
              : <div className="p-3 rounded-2xl bg-black/5"><Store size={28} style={{ color: theme.primary }} /></div>}
          </div>
          <h1 className="text-2xl font-bold" style={{ color: theme.cardText }}>Crear cuenta mayorista</h1>
          <p className="text-sm opacity-70" style={{ color: theme.cardText }}>{storeName} · comprar por mayor</p>
        </div>
        <form onSubmit={submit} className="space-y-3">
          {([["empresa", "Empresa / comercio"], ["nombre", "Tu nombre"], ["telefono", "Teléfono"], ["email", "Email"], ["password", "Contraseña (mín. 6)"]] as [keyof typeof f, string][]).map(([k, label]) => (
            <div key={k}>
              <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
              <input
                type={k === "email" ? "email" : k === "password" ? "password" : "text"}
                value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })}
                required={k === "email" || k === "password"}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-400" />
            </div>
          ))}
          {error && <p className="text-sm text-red-600 bg-red-50 px-3 py-2 rounded-lg">{error}</p>}
          <button type="submit" disabled={loading}
            className="w-full disabled:opacity-50 text-white font-medium py-2.5 rounded-xl transition-opacity hover:opacity-90"
            style={{ backgroundColor: theme.primary }}>
            {loading ? "Creando..." : "Crear cuenta"}
          </button>
        </form>
        <p className="text-sm text-center text-gray-500">
          ¿Ya tenés cuenta? <Link href="/portal/login" className="font-medium hover:underline" style={{ color: theme.primary }}>Ingresá</Link>
        </p>
      </div>
    </div>
  );
}
