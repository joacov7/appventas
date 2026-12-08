"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Store } from "lucide-react";

export default function PortalLogin() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [logo, setLogo] = useState<string | null>(null);
  const [storeName, setStoreName] = useState("Regionales por Mayor");
  const [theme, setTheme] = useState({ primary: "#047857", secondary: "#ecfdf5", background: "#ffffff", text: "#111827", cardText: "#111827" });

  // Toma colores y logo de la tienda mayorista publicada.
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
    const r = await fetch("/api/portal/login", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }),
    });
    setLoading(false);
    if (r.ok) router.push("/portal");
    else setError((await r.json().catch(() => ({}))).error ?? "No se pudo ingresar");
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4" style={{ backgroundColor: theme.background, color: theme.text }}>
      <div className="rounded-2xl border border-black/10 shadow-sm p-8 w-full max-w-sm space-y-6" style={{ backgroundColor: theme.secondary, color: theme.cardText }}>
        <div className="text-center space-y-2">
          <div className="flex justify-center">
            {logo
              ? <img src={logo} alt={storeName} className="h-14 w-auto object-contain" />
              : <div className="p-3 rounded-2xl bg-black/5"><Store size={28} style={{ color: theme.primary }} /></div>}
          </div>
          <h1 className="text-2xl font-bold" style={{ color: theme.cardText }}>{storeName}</h1>
          <p className="text-sm opacity-70" style={{ color: theme.cardText }}>Portal mayorista</p>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} required
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-gray-300" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Contraseña</label>
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} required
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-gray-300" />
          </div>
          {error && <p className="text-sm text-red-600 bg-red-50 px-3 py-2 rounded-lg">{error}</p>}
          <button type="submit" disabled={loading}
            className="w-full disabled:opacity-50 text-white font-medium py-2.5 rounded-xl transition-opacity hover:opacity-90"
            style={{ backgroundColor: theme.primary }}>
            {loading ? "Ingresando..." : "Ingresar"}
          </button>
        </form>
        <div className="pt-2 border-t text-center space-y-2">
          <p className="text-sm text-gray-500">¿Todavía no tenés cuenta mayorista?</p>
          <Link href="/portal/registro"
            className="block w-full border font-medium py-2.5 rounded-xl transition-colors hover:opacity-80"
            style={{ borderColor: theme.primary, color: theme.primary }}>
            Crear cuenta mayorista
          </Link>
        </div>
      </div>
    </div>
  );
}
