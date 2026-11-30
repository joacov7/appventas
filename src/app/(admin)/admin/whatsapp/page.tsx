"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MessageCircle, Users, ArrowDownLeft, ArrowUpRight, RefreshCw, ExternalLink, MessageSquare } from "lucide-react";

interface Mensaje {
  id: number;
  wa_id: string;
  direccion: "entrante" | "saliente";
  texto: string;
  creado_en: string;
}

interface Stats {
  conversaciones: number;
  entrantes: number;
  salientes: number;
}

const SETUP_STEPS = [
  {
    n: 1,
    title: "Crear app en Meta for Developers",
    desc: "Ir a developers.facebook.com → Create App → Business → agregar producto WhatsApp.",
    link: "https://developers.facebook.com",
  },
  {
    n: 2,
    title: "Obtener credenciales",
    desc: "En WhatsApp → API Setup: copiá el Access Token temporal y el Phone Number ID.",
    link: null,
  },
  {
    n: 3,
    title: "Cargar los datos acá arriba",
    desc: "Pegá el Access Token, el Phone Number ID e inventá un Token de verificación en el formulario de arriba, y guardá. (Ya no hace falta tocar Vercel.)",
    link: null,
  },
  {
    n: 4,
    title: "Registrar el webhook en Meta",
    desc: "En Meta → WhatsApp → Configuration → Webhook:",
    code: `URL: https://tudominio.vercel.app/api/whatsapp/webhook\nToken de verificación: (el mismo que pusiste arriba)\nSuscribir a: messages`,
  },
  {
    n: 5,
    title: "Agregar número de prueba",
    desc: "En WhatsApp → API Setup agregá tu número como recipient de prueba para testear antes de producción.",
    link: null,
  },
];

export default function WhatsAppBotPage() {
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [stats, setStats] = useState<Stats>({ conversaciones: 0, entrantes: 0, salientes: 0 });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"historial" | "config">("historial");

  async function load() {
    setLoading(true);
    const res = await fetch("/api/whatsapp/historial");
    const data = await res.json();
    setMensajes(data.mensajes ?? []);
    setStats(data.stats ?? { conversaciones: 0, entrantes: 0, salientes: 0 });
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  // Group messages by wa_id for conversation view
  const byContact = mensajes.reduce<Record<string, Mensaje[]>>((acc, m) => {
    if (!acc[m.wa_id]) acc[m.wa_id] = [];
    acc[m.wa_id].push(m);
    return acc;
  }, {});

  const contacts = Object.entries(byContact).slice(0, 20);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <MessageCircle size={22} className="text-emerald-600" />
          <h1 className="text-2xl font-bold text-gray-900">Bot de WhatsApp</h1>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/admin/whatsapp/mensajes"
            className="flex items-center gap-1.5 text-sm text-emerald-700 hover:text-emerald-800 font-medium border border-emerald-200 hover:bg-emerald-50 px-3 py-1.5 rounded-lg">
            <MessageSquare size={15} /> Editar mensajes
          </Link>
          <button onClick={load} className="p-2 text-gray-400 hover:text-gray-600">
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-gray-100 p-1 rounded-xl w-fit">
        {(["historial", "config"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              tab === t ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"
            }`}
          >
            {t === "historial" ? "Historial" : "Configuración"}
          </button>
        ))}
      </div>

      {tab === "historial" && (
        <>
          {/* Stats */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white rounded-2xl border border-gray-100 p-5 flex items-center gap-4">
              <div className="p-3 rounded-xl bg-emerald-50 text-emerald-600"><Users size={20} /></div>
              <div>
                <p className="text-2xl font-bold text-gray-900">{stats.conversaciones}</p>
                <p className="text-xs text-gray-500">Conversaciones</p>
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-gray-100 p-5 flex items-center gap-4">
              <div className="p-3 rounded-xl bg-blue-50 text-blue-600"><ArrowDownLeft size={20} /></div>
              <div>
                <p className="text-2xl font-bold text-gray-900">{stats.entrantes}</p>
                <p className="text-xs text-gray-500">Mensajes recibidos</p>
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-gray-100 p-5 flex items-center gap-4">
              <div className="p-3 rounded-xl bg-violet-50 text-violet-600"><ArrowUpRight size={20} /></div>
              <div>
                <p className="text-2xl font-bold text-gray-900">{stats.salientes}</p>
                <p className="text-xs text-gray-500">Respuestas enviadas</p>
              </div>
            </div>
          </div>

          {/* Conversations */}
          <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-50">
              <span className="text-sm font-semibold text-gray-700">Conversaciones recientes</span>
            </div>
            {loading ? (
              <div className="flex items-center justify-center py-16">
                <div className="w-5 h-5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : contacts.length === 0 ? (
              <p className="text-center text-sm text-gray-400 py-16">
                Sin conversaciones aún. Configurá el bot y empezá a recibir mensajes.
              </p>
            ) : (
              <div className="divide-y divide-gray-50">
                {contacts.map(([waId, msgs]) => {
                  const last = msgs[0];
                  return (
                    <details key={waId} className="group">
                      <summary className="flex items-center gap-3 px-5 py-3 cursor-pointer hover:bg-gray-50 list-none">
                        <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700 font-bold text-xs shrink-0">
                          {waId.slice(-2)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-gray-800">+{waId}</p>
                          <p className="text-xs text-gray-400 truncate">{last.texto.slice(0, 60)}{last.texto.length > 60 ? "…" : ""}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs text-gray-400">{new Date(last.creado_en).toLocaleDateString("es-AR")}</p>
                          <p className="text-xs text-gray-300">{msgs.length} msgs</p>
                        </div>
                      </summary>
                      <div className="px-5 pb-4 space-y-2 bg-gray-50">
                        {[...msgs].reverse().map((m) => (
                          <div
                            key={m.id}
                            className={`flex ${m.direccion === "saliente" ? "justify-end" : "justify-start"}`}
                          >
                            <div className={`max-w-xs px-3 py-2 rounded-xl text-xs ${
                              m.direccion === "saliente"
                                ? "bg-emerald-600 text-white"
                                : "bg-white border border-gray-200 text-gray-800"
                            }`}>
                              <p className="whitespace-pre-wrap">{m.texto}</p>
                              <p className={`text-[10px] mt-1 ${m.direccion === "saliente" ? "text-emerald-200" : "text-gray-400"}`}>
                                {new Date(m.creado_en).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </details>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {tab === "config" && (
        <div className="space-y-4 max-w-2xl">
          <div className="bg-emerald-50 border border-emerald-100 rounded-xl px-4 py-3 text-sm text-emerald-800">
            Pegá acá los datos de Meta y guardá. <strong>No hace falta tocar Vercel.</strong> El webhook (paso en Meta) usa el "Token de verificación" que pongas abajo.
          </div>

          <WhatsAppMenuEditor />

          <WhatsAppConfigForm />

          <div className="bg-amber-50 border border-amber-100 rounded-xl px-4 py-3 text-sm text-amber-700">
            ¿De dónde saco cada dato? Seguí los pasos de referencia debajo.
          </div>

          <div className="bg-gray-900 rounded-xl px-4 py-3 font-mono text-xs text-emerald-400 space-y-1">
            <p className="text-gray-500"># Comandos que entiende el bot:</p>
            <p>hola / hey / buenos días → menú principal</p>
            <p>1 / catalogo → lista de productos con precios y links</p>
            <p>2 / precio [producto] → búsqueda de precio</p>
            <p>3 / ayuda → mensaje para hablar con humano</p>
            <p>[nombre de producto] → búsqueda directa</p>
            <p>comprar / pedido → link al checkout</p>
            <p>horario → horario de atención</p>
          </div>

          {SETUP_STEPS.map((step) => (
            <div key={step.n} className="bg-white rounded-2xl border border-gray-100 p-5 space-y-2">
              <div className="flex items-center gap-3">
                <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {step.n}
                </span>
                <h3 className="font-semibold text-gray-900 text-sm">{step.title}</h3>
                {step.link && (
                  <a href={step.link} target="_blank" rel="noopener noreferrer" className="ml-auto text-gray-400 hover:text-emerald-600">
                    <ExternalLink size={14} />
                  </a>
                )}
              </div>
              <p className="text-sm text-gray-500 ml-9">{step.desc}</p>
              {"code" in step && step.code && (
                <pre className="ml-9 bg-gray-50 border border-gray-100 rounded-lg px-3 py-2 text-xs font-mono text-gray-700 whitespace-pre-wrap">{step.code}</pre>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}



type MenuAction = "catalogo" | "regalos" | "consultar" | "asesor" | "horarios" | "mensaje";
type MenuOption = { numero: string; titulo: string; accion: MenuAction; activo: boolean; mensaje?: string };

function WhatsAppMenuEditor() {
  const [opciones, setOpciones] = useState<MenuOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    fetch("/api/whatsapp/menu").then(r => r.json()).then(d => setOpciones(d.opciones ?? [])).catch(() => setMsg("No se pudo cargar el menú")).finally(() => setLoading(false));
  }, []);

  function editar(i: number, patch: Partial<MenuOption>) {
    setOpciones(prev => prev.map((o, n) => n === i ? { ...o, ...patch } : o));
  }

  function agregar() {
    const usados = new Set(opciones.map(o => o.numero));
    const libre = ["1","2","3","4","5","6","7","8","9"].find(n => !usados.has(n));
    if (!libre) { setMsg("Ya tenés las 9 opciones disponibles."); return; }
    setOpciones(prev => [...prev, { numero: libre, titulo: "Nueva opción", accion: "mensaje", activo: true, mensaje: "" }]);
    setMsg("");
  }

  async function guardar() {
    setSaving(true); setMsg("");
    try {
      const r = await fetch("/api/whatsapp/menu", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ opciones }) });
      const d = await r.json();
      if (!r.ok) { setMsg(d.error ?? "No se pudo guardar"); return; }
      setOpciones(d.menu?.opciones ?? opciones);
      setMsg("✓ Menú guardado. Los cambios se aplican a los próximos mensajes.");
    } catch { setMsg("Error de conexión al guardar"); }
    finally { setSaving(false); }
  }

  const acciones: { value: MenuAction; label: string }[] = [
    { value: "catalogo", label: "Mostrar catálogo" },
    { value: "regalos", label: "Regalos empresariales" },
    { value: "consultar", label: "Consultar producto / precio" },
    { value: "asesor", label: "Hablar con asesor" },
    { value: "horarios", label: "Informar horarios" },
    { value: "mensaje", label: "Enviar mensaje personalizado" },
  ];

  if (loading) return <p className="text-sm text-gray-400">Cargando menú...</p>;
  return (
    <div className="bg-white rounded-2xl border p-5 space-y-4 shadow-sm">
      <div>
        <h3 className="font-semibold text-gray-900">Menú de opciones numeradas</h3>
        <p className="text-xs text-gray-500 mt-1">Definí qué hace cada número. Podés cambiar números, títulos, acciones y orden sin tocar código.</p>
      </div>
      <div className="space-y-3">
        {opciones.map((o, i) => (
          <div key={i} className="rounded-xl border border-gray-200 p-3 space-y-2">
            <div className="grid grid-cols-[76px_1fr_auto] gap-2 items-center">
              <div>
                <label className="text-[11px] text-gray-500">Número</label>
                <input aria-label="Número de opción" value={o.numero} onChange={e => editar(i, { numero: e.target.value })} className="w-full border rounded-lg px-2 py-2 text-sm" maxLength={1} />
              </div>
              <div>
                <label className="text-[11px] text-gray-500">Texto visible</label>
                <input value={o.titulo} onChange={e => editar(i, { titulo: e.target.value })} className="w-full border rounded-lg px-2 py-2 text-sm" maxLength={100} />
              </div>
              <label className="flex items-center gap-1 text-xs text-gray-600 pt-4">
                <input type="checkbox" checked={o.activo} onChange={e => editar(i, { activo: e.target.checked })} /> Activa
              </label>
            </div>
            <div>
              <label className="text-[11px] text-gray-500">Acción al recibir ese número</label>
              <select value={o.accion} onChange={e => editar(i, { accion: e.target.value as MenuAction })} className="w-full border rounded-lg px-2 py-2 text-sm bg-white">
                {acciones.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
              </select>
            </div>
            {o.accion === "mensaje" && (
              <textarea value={o.mensaje ?? ""} onChange={e => editar(i, { mensaje: e.target.value })} placeholder="Escribí el mensaje que enviará el bot..." rows={3} className="w-full border rounded-lg px-3 py-2 text-sm" />
            )}
            <div className="flex justify-end">
              <button type="button" onClick={() => setOpciones(prev => prev.filter((_, n) => n !== i))} className="text-xs text-red-600 hover:underline">Eliminar opción</button>
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={agregar} className="border rounded-lg px-3 py-2 text-sm font-medium hover:bg-gray-50">+ Agregar opción</button>
        <button type="button" onClick={guardar} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg px-4 py-2 text-sm font-medium">{saving ? "Guardando..." : "Guardar menú"}</button>
        {msg && <span className={`text-xs ${msg.startsWith("✓") ? "text-emerald-700" : "text-red-600"}`}>{msg}</span>}
      </div>
      <div className="bg-gray-50 rounded-xl p-3">
        <p className="text-xs font-semibold text-gray-600 mb-2">Vista previa del menú</p>
        <p className="text-sm whitespace-pre-wrap">{opciones.filter(o => o.activo).sort((a,b) => Number(a.numero)-Number(b.numero)).map(o => `${o.numero}️⃣ ${o.titulo}`).join("\\n") || "Sin opciones activas"}</p>
      </div>
    </div>
  );
}

// ─── Formulario de configuración de WhatsApp (guarda en la base, no en Vercel) ─
function WhatsAppConfigForm() {
  const [cfg, setCfg] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => { fetch("/api/whatsapp/config").then(r => r.json()).then(setCfg); }, []);

  async function guardar() {
    setSaving(true); setMsg("");
    try {
      const r = await fetch("/api/whatsapp/config", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cfg),
      });
      const data = await r.json();
      if (!r.ok) { setMsg(data.error ?? "Error"); return; }
      setCfg(data);
      setMsg("✓ Datos guardados");
    } finally { setSaving(false); }
  }

  if (!cfg) return <p className="text-sm text-gray-400">Cargando...</p>;
  const campo = (k: string, label: string, ph: string, help?: string, secreto = false) => (
    <div>
      <label className="text-sm font-medium text-gray-700">{label}</label>
      <input
        type={secreto ? "text" : "text"}
        value={cfg[k] ?? ""}
        onChange={(e) => setCfg({ ...cfg, [k]: e.target.value })}
        placeholder={ph}
        className="mt-1 w-full border rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
      />
      {help && <p className="text-xs text-gray-400 mt-1">{help}</p>}
    </div>
  );

  return (
    <div className="bg-white rounded-2xl border p-5 space-y-3 shadow-sm">
      {campo("accessToken", "Access Token", cfg.hasToken ? "•••• (guardado — dejá así para no cambiarlo)" : "Pegá el token de Meta", "El token de acceso de la Configuración de la API en Meta.", true)}
      {campo("phoneNumberId", "Phone Number ID", "Ej: 123456789012345", "El identificador del número de teléfono (no el número en sí).")}
      {campo("verifyToken", "Token de verificación", "Ej: mate2026", "Inventalo vos. Después lo pegás igual en el webhook de Meta.")}
      {campo("numeroPublico", "Número visible al cliente", "Ej: 5493444522915", "Con código de país, solo dígitos. Se muestra en la tienda.")}
      <div className="flex items-center gap-3 pt-1">
        <button onClick={guardar} disabled={saving}
          className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-5 py-2.5 rounded-xl text-sm font-medium">
          {saving ? "Guardando..." : "Guardar datos de WhatsApp"}
        </button>
        {msg && <span className={`text-sm ${msg.startsWith("✓") ? "text-emerald-600" : "text-red-600"}`}>{msg}</span>}
      </div>
    </div>
  );
}
