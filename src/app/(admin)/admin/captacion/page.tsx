"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { Users, RefreshCw, Plus, Trash2, X, MessageCircle, Search, Store, Phone, Globe, Instagram, Facebook, ExternalLink, MapPin, Clock, BarChart2 } from "lucide-react";
import { esProbableFijo } from "@/lib/telefono";

type PerfilCaptacion = { id: string; nombre: string; descripcion?: string; activo: boolean };

type Prospecto = {
  id: number;
  tipo_cliente?: "revendedor" | "corporativo" | "particular" | null;
  segmento?: "comercio_revendedor" | "comprador_particular" | "emprendedor_reventa" | null;
  origen?: string | null;
  nombre: string;
  rubro: string | null;
  direccion: string | null;
  telefono: string | null;
  website: string | null;
  instagram: string | null;
  facebook: string | null;
  provincia: string | null;
  lat: number | null;
  lon: number | null;
  estado: string;
  notas: string | null;
  mensaje_abordaje: string | null;
  puntaje: string | null;
  puntos: number | null;
  sin_whatsapp?: boolean;
  abordaje_estado?: string | null;
  creado_en: string;
};

// Estado de entrega del mensaje en frío (abordaje) según WhatsApp.
const ABORDAJE_ESTADO: Record<string, { label: string; icon: string; cls: string }> = {
  sent:      { label: "Enviado",   icon: "✓",  cls: "text-gray-400" },
  delivered: { label: "Entregado", icon: "✓✓", cls: "text-gray-500" },
  read:      { label: "Leído",     icon: "✓✓", cls: "text-sky-600" },
  failed:    { label: "Falló",     icon: "✗",  cls: "text-red-500" },
};

function hora(s: string) {
  return new Date(s).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

const PUNTAJE_STYLE: Record<string, string> = {
  A: "bg-emerald-600 text-white",
  B: "bg-amber-400 text-amber-950",
  C: "bg-gray-200 text-gray-500",
};

// Prioridad de contacto: nuevos y contactables primero
function prioridadProspecto(p: Prospecto): number {
  let score = 0;
  if (p.estado === "nuevo") score += 4;
  else if (p.estado === "interesado") score += 6; // los calientes, arriba de todo
  else if (p.estado === "contactado") score += 2;
  if (p.telefono) score += 3;
  if (p.instagram || p.facebook) score += 1;
  return score;
}

const GRUPOS_RUBRO: { grupo: string; rubros: { key: string; label: string }[] }[] = [
  {
    grupo: "Barrido amplio (toda la zona)",
    rubros: [
      { key: "todos_comercios", label: "🏬 Todos los comercios" },
      { key: "todas_oficinas", label: "🏢 Todas las oficinas/empresas" },
    ],
  },
  {
    grupo: "Comercios (revendedores)",
    rubros: [
      { key: "regaleria", label: "Regalerías" },
      { key: "tabaqueria", label: "Tabaquerías" },
      { key: "kiosco", label: "Kioscos / Almacenes" },
      { key: "bazar", label: "Bazares" },
      { key: "hogar", label: "Artículos de hogar" },
      { key: "artesanias", label: "Artesanías" },
      { key: "ropa", label: "Indumentaria" },
      { key: "joyeria", label: "Joyería / bijou" },
      { key: "floreria", label: "Florerías" },
      { key: "libreria", label: "Librerías" },
      { key: "deportes", label: "Deportes" },
      { key: "supermercado", label: "Supermercados" },
      { key: "ferreteria", label: "Ferreterías" },
      { key: "mascotas", label: "Mascotas" },
      { key: "agropecuaria", label: "Agropecuarias" },
    ],
  },
  {
    grupo: "Talleres y oficios especializados",
    rubros: [
      { key: "grabado_laser", label: "Grabado / grabado láser" },
      { key: "carteleria", label: "Cartelería / señalética" },
    ],
  },
  {
    grupo: "Empresas (clientes de personalizados)",
    rubros: [
      { key: "industria", label: "Industrias / fábricas" },
      { key: "empresa", label: "Empresas / oficinas" },
      { key: "publicidad", label: "Agencias de publicidad" },
      { key: "seguros", label: "Agencias de seguros" },
      { key: "inmobiliaria", label: "Inmobiliarias" },
      { key: "cooperativa", label: "Cooperativas" },
      { key: "acopio", label: "Silos / acopio" },
      { key: "gobierno", label: "Organismos públicos" },
    ],
  },
];

const ESTADOS = ["nuevo", "contactado", "interesado", "descartado"];

const estadoColor: Record<string, string> = {
  nuevo: "bg-blue-100 text-blue-700",
  contactado: "bg-yellow-100 text-yellow-700",
  interesado: "bg-emerald-100 text-emerald-700",
  descartado: "bg-gray-100 text-gray-500",
};

export default function CaptacionPage() {
  // ── Prospectos ──
  const [prospectos, setProspectos] = useState<Prospecto[]>([]);
  const [pLoading, setPLoading] = useState(true);
  const [pFiltro, setPFiltro] = useState("");
  const [pZona, setPZona] = useState("");
  const [pPais, setPPais] = useState("Argentina");
  const [pConsulta, setPConsulta] = useState("");
  const [perfiles, setPerfiles] = useState<PerfilCaptacion[]>([]);
  const [perfilId, setPerfilId] = useState("mates-regionales");
  const [tipoCliente, setTipoCliente] = useState<"revendedor" | "corporativo">("revendedor");
  const [pRubros, setPRubros] = useState<string[]>(["regaleria", "tabaqueria", "bazar"]);
  const [pBuscando, setPBuscando] = useState(false);
  const [pMsg, setPMsg] = useState("");
  // Alta manual de contacto
  const [manualOpen, setManualOpen] = useState(false);
  const [manualForm, setManualForm] = useState<any>({ nombre: "", rubro: "", telefono: "", email: "", instagram: "", facebook: "", website: "", provincia: "", notas: "" });
  const [manualSaving, setManualSaving] = useState(false);
  const [manualError, setManualError] = useState("");
  // Filtros de la lista de resultados
  const [pTexto, setPTexto] = useState("");
  const [pRubrosFiltro, setPRubrosFiltro] = useState<string[]>([]);
  const [rubrosPanelOpen, setRubrosPanelOpen] = useState(false);
  const [abordandoLote, setAbordandoLote] = useState(false);
  const [pZonaFiltro, setPZonaFiltro] = useState("");
  const [pSoloContacto, setPSoloContacto] = useState(false);
  const [pSoloCelular, setPSoloCelular] = useState(false);
  const [pPuntajeFiltro, setPPuntajeFiltro] = useState("");
  const [seleccionados, setSeleccionados] = useState<number[]>([]);
  const [estadoLote, setEstadoLote] = useState(false);
  const [mensajeLote, setMensajeLote] = useState("");

  // Paginado: trae de a PAGINA filas; "Cargar más" apila la siguiente tanda.
  const PAGINA = 200;
  const [pHayMas, setPHayMas] = useState(false);
  const [pCargandoMas, setPCargandoMas] = useState(false);
  // Zona que estás viendo (filtro server-side). Vacío = toda la cartera.
  const [zonaVista, setZonaVista] = useState("");
  const zonaVistaRef = useRef("");

  async function fetchProspectos(estado?: string, offset = 0) {
    if (offset === 0) setPLoading(true); else setPCargandoMas(true);
    const params = new URLSearchParams({ limit: String(PAGINA), offset: String(offset) });
    if (estado) params.set("estado", estado);
    if (zonaVistaRef.current) params.set("zona", zonaVistaRef.current);
    // Mostrar también consultas entrantes de particulares y emprendedores,
    // aunque el selector de búsqueda OSM siga definiendo el rubro comercial.
    params.set("perfil_id", perfilId);
    const res = await fetch(`/api/captacion/prospectos?${params}`);
    if (res.ok) {
      const data: Prospecto[] = await res.json();
      setProspectos(prev => offset === 0 ? data : [...prev, ...data]);
      setPHayMas(data.length === PAGINA);
    }
    if (offset === 0) setPLoading(false); else setPCargandoMas(false);
  }

  // Muestra en la lista solo la zona indicada (o toda si es vacío).
  function verZona(z: string) {
    zonaVistaRef.current = z;
    setZonaVista(z);
    fetchProspectos(pFiltro || undefined);
  }

  useEffect(() => { fetchProspectos(); }, [tipoCliente, perfilId]);
  useEffect(() => { fetch("/api/captacion/perfiles").then(r => r.ok ? r.json() : []).then(d => setPerfiles(Array.isArray(d) ? d.filter((p: PerfilCaptacion) => p.activo) : [])).catch(() => {}); }, []);

  async function crearPerfil() {
    const nombre = window.prompt("Nombre del nuevo perfil (ej.: Alarmas y cámaras):");
    if (!nombre?.trim()) return;
    const objetivo = window.prompt("¿Qué tipo de cliente querés encontrar?", "Empresas o personas con necesidad real del producto/servicio.");
    const objetivos = window.prompt("Palabras y señales de alta afinidad, separadas por coma:", "");
    if (!objetivos?.trim()) { setPMsg("El perfil necesita palabras objetivo para evaluar afinidad."); return; }
    const relacionados = window.prompt("Rubros relacionados o complementarios, separados por coma:", "") ?? "";
    const excluir = window.prompt("Rubros que querés excluir, separados por coma:", "") ?? "";
    const id = nombre.trim().toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,60);
    const res = await fetch("/api/captacion/perfiles", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({id,nombre:nombre.trim(),descripcion:objetivo ?? "",activo:true,configuracion:{
        objetivo:objetivo ?? "",
        target_terms:objetivos.split(",").map(x=>x.trim()).filter(Boolean),
        adjacent_terms:relacionados.split(",").map(x=>x.trim()).filter(Boolean),
        excluded_terms:excluir.split(",").map(x=>x.trim()).filter(Boolean),
        criterios:[]
      }})
    });
    const data=await res.json();
    if(!res.ok){setPMsg(data.error ?? "No se pudo crear el perfil");return;}
    const lista=Array.isArray(data.perfiles)?data.perfiles:[];
    setPerfiles(lista.filter((p:PerfilCaptacion)=>p.activo));
    setPerfilId(id);
    setPMsg("Perfil creado. Las próximas búsquedas y puntuaciones usarán sus criterios.");
  }

  async function buscarProspectos() {
    if (!pZona.trim()) { setPMsg("Escribí una provincia o ciudad"); return; }
    if (!pRubros.length) { setPMsg("Elegí al menos un rubro"); return; }
    setPBuscando(true); setPMsg("");
    try {
      const res = await fetch("/api/captacion/prospectos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ zona: pZona.trim(), pais: pPais.trim() || "Argentina", rubros: pRubros, tipo_cliente: tipoCliente, perfil_id: perfilId }),
      });
      const data = await res.json();
      if (!res.ok) { setPMsg(data.error ?? "Error en la búsqueda"); return; }
      if (data.total === 0) { setPMsg(data.error ?? "Sin resultados"); return; }
      setPMsg(`Se encontraron y guardaron ${data.total} comercios en ${pZona.trim()}.`);
      await fetch("/api/captacion/puntuar", { method: "POST" }).catch(() => {});
      verZona(pZona.trim()); // muestra justo lo que encontró
    } catch {
      setPMsg("Error de conexión");
    } finally { setPBuscando(false); }
  }

  // Búsqueda con Google Places (trae teléfono/web que OSM no siempre tiene).
  const [gBuscando, setGBuscando] = useState(false);
  async function buscarPlaces() {
    if (!pZona.trim()) { setPMsg("Escribí una provincia o ciudad"); return; }
    if (!pRubros.length) { setPMsg("Elegí al menos un rubro"); return; }
    setGBuscando(true); setPMsg("");
    try {
      const res = await fetch("/api/captacion/places", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ zona: pZona.trim(), pais: pPais.trim() || "Argentina", rubros: pRubros, perfil_id: perfilId }),
      });
      const data = await res.json();
      if (!res.ok) { setPMsg(data.error ?? "Error en la búsqueda"); return; }
      if (data.total === 0) { setPMsg(data.error ?? "Sin resultados"); return; }
      setPMsg(`Google: ${data.total} negocios (${data.con_telefono} con teléfono) en ${pZona.trim()}.`);
      await fetch("/api/captacion/puntuar", { method: "POST" }).catch(() => {});
      verZona(pZona.trim()); // muestra justo lo que encontró
    } catch {
      setPMsg("Error de conexión");
    } finally { setGBuscando(false); cargarPresupuesto(); }
  }

  // Búsqueda libre para rubros específicos que no están en el catálogo.
  async function buscarEspecificos() {
    if (!pZona.trim()) { setPMsg("Escribí una provincia o ciudad"); return; }
    if (!pConsulta.trim()) { setPMsg("Describí qué tipo de negocio querés encontrar"); return; }
    setGBuscando(true); setPMsg("");
    try {
      const res = await fetch("/api/captacion/places", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ zona: pZona.trim(), pais: pPais.trim() || "Argentina", consulta: pConsulta.trim(), tipo_cliente: tipoCliente, perfil_id: perfilId }),
      });
      const data = await res.json();
      if (!res.ok) { setPMsg(data.error ?? "Error en la búsqueda específica"); return; }
      if (!data.total) { setPMsg(data.error ?? "No se encontraron resultados"); return; }
      setPMsg(`Búsqueda específica: se guardaron ${data.total} resultados en ${pZona.trim()} (${data.con_telefono} con teléfono).`);
      await fetch("/api/captacion/puntuar", { method: "POST" }).catch(() => {});
      verZona(pZona.trim());
    } catch {
      setPMsg("Error de conexión");
    } finally {
      setGBuscando(false);
      cargarPresupuesto();
    }
  }

  // Presupuesto de Google Places (gasto del mes y límite).
  const [presu, setPresu] = useState<{ limite_usd: number; gasto_usd: number; requests: number } | null>(null);
  async function cargarPresupuesto() {
    try {
      const r = await fetch("/api/captacion/places/presupuesto");
      if (r.ok) setPresu(await r.json());
    } catch { /* sin red: se oculta la línea */ }
  }
  useEffect(() => { cargarPresupuesto(); }, []);

  async function cambiarLimite() {
    const v = prompt("Límite mensual de gasto en Google Places (USD):", String(presu?.limite_usd ?? 10));
    if (v === null) return;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) { alert("Poné un número válido"); return; }
    const r = await fetch("/api/captacion/places/presupuesto", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ limite_usd: n }),
    });
    if (r.ok) setPresu(await r.json());
  }

  // Barrido por provincia: recorre ciudad por ciudad con la fuente OSM (gratis).
  const [barrido, setBarrido] = useState<{ total: number; hecho: number; encontrados: number; ciudad: string } | null>(null);
  const barridoCancelado = useRef(false);

  async function barrerProvincia() {
    if (!pZona.trim()) { setPMsg("Escribí una provincia para barrer"); return; }
    if (!pRubros.length) { setPMsg("Elegí al menos un rubro"); return; }
    setPMsg("");
    const r = await fetch(`/api/captacion/ciudades?zona=${encodeURIComponent(pZona.trim())}&pais=${encodeURIComponent(pPais.trim() || "Argentina")}`);
    const d = await r.json();
    if (!r.ok || !d.ok || !d.ciudades?.length) { setPMsg(d.error ?? "No encontré ciudades en esa zona."); return; }
    if (!confirm(`Voy a recorrer ${d.total} ciudades/pueblos de ${pZona.trim()} con OpenStreetMap (gratis). Puede tardar varios minutos y podés cancelar cuando quieras. ¿Arranco?`)) return;

    barridoCancelado.current = false;
    let encontrados = 0, hecho = 0;
    for (const c of d.ciudades) {
      if (barridoCancelado.current) break;
      setBarrido({ total: d.total, hecho, encontrados, ciudad: c.nombre });
      try {
        // Incluimos la provincia como contexto para desambiguar ciudades
        // homónimas (ej: "Colón" hay en varias provincias).
        const zonaCiudad = `${c.nombre}, ${pZona.trim()}`;
        const res = await fetch("/api/captacion/prospectos", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ zona: zonaCiudad, pais: pPais.trim() || "Argentina", rubros: pRubros }),
        });
        const data = await res.json();
        if (res.ok && data.total) encontrados += Number(data.total) || 0;
      } catch { /* ciudad que falla no corta el barrido */ }
      hecho++;
    }
    setBarrido(null);
    // Puntuar lo nuevo antes de refrescar, para que los A queden arriba.
    await fetch("/api/captacion/puntuar", { method: "POST" }).catch(() => {});
    setPMsg(barridoCancelado.current
      ? `Barrido cancelado: ${encontrados} comercios guardados de ${hecho} ciudades recorridas.`
      : `Barrido completo: ${encontrados} comercios guardados recorriendo ${hecho} ciudades de ${pZona.trim()}.`);
    fetchProspectos(pFiltro || undefined);
  }

  // Depuración de duplicados (OSM ↔ Google) + normalización de teléfonos.
  const [depurando, setDepurando] = useState(false);
  const [dedupMsg, setDedupMsg] = useState("");
  async function depurarDuplicados() {
    setDepurando(true); setDedupMsg("");
    try {
      const res = await fetch("/api/captacion/dedup", { method: "POST" });
      const d = await res.json();
      if (!res.ok) { setDedupMsg(d.error ?? "Error al depurar"); return; }
      const pj = d.puntajes ? ` · Puntajes: ${d.puntajes.A} A, ${d.puntajes.B} B, ${d.puntajes.C} C.` : "";
      setDedupMsg(`✅ ${d.total_fusionados} duplicado(s) fusionado(s) (${d.fusionados_por_telefono} por teléfono, ${d.fusionados_por_nombre_geo} por nombre+ubicación). ${d.telefonos_normalizados} teléfono(s) normalizado(s).${pj}`);
      fetchProspectos(pFiltro || undefined);
    } catch {
      setDedupMsg("Error de conexión");
    } finally { setDepurando(false); }
  }

  async function guardarManual() {
    if (!manualForm.nombre.trim()) { setManualError("El nombre es obligatorio"); return; }
    setManualSaving(true); setManualError("");
    try {
      const res = await fetch("/api/captacion/prospectos", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ manual: true, ...manualForm, tipo_cliente: tipoCliente }),
      });
      if (res.ok) {
        setManualOpen(false);
        setManualForm({ nombre: "", rubro: "", telefono: "", email: "", instagram: "", facebook: "", website: "", provincia: "", notas: "" });
        fetchProspectos(pFiltro || undefined);
      } else setManualError((await res.json()).error ?? "Error al guardar");
    } catch { setManualError("Error de conexión"); }
    finally { setManualSaving(false); }
  }

  // Enriquecimiento: buscar email/redes en el sitio web de cada prospecto.
  const [enriq, setEnriq] = useState<{ hechos: number; emails: number; restantes: number } | null>(null);
  const enriqCancelado = useRef(false);

  async function buscarEmails() {
    enriqCancelado.current = false;
    let hechos = 0, emails = 0;
    setEnriq({ hechos, emails, restantes: -1 });
    try {
      while (!enriqCancelado.current) {
        const r = await fetch("/api/captacion/enriquecer", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ limit: 10 }),
        });
        const d = await r.json();
        if (!r.ok) { setDedupMsg(d.error ?? "Error buscando emails"); break; }
        hechos += d.procesados; emails += d.con_email;
        setEnriq({ hechos, emails, restantes: d.restantes });
        if (!d.restantes || !d.procesados) break;
      }
      setDedupMsg(`📧 Revisé ${hechos} sitio(s): ${emails} email(es) encontrados.`);
      fetchProspectos(pFiltro || undefined);
      fetch("/api/captacion/puntuar", { method: "POST" }).catch(() => {});
    } finally { setEnriq(null); }
  }

  // ── Historial de interacciones ──
  type Interaccion = { id: number; tipo: string; canal: string | null; detalle: string | null; creado_en: string };
  const [histAbierto, setHistAbierto] = useState<number | null>(null);
  const [histItems, setHistItems] = useState<Interaccion[]>([]);
  const [histCargando, setHistCargando] = useState(false);
  const [notaNueva, setNotaNueva] = useState("");

  async function abrirHistorial(id: number) {
    if (histAbierto === id) { setHistAbierto(null); return; }
    setHistAbierto(id); setHistItems([]); setHistCargando(true); setNotaNueva("");
    const r = await fetch(`/api/captacion/prospectos/${id}/interacciones`);
    if (r.ok) setHistItems(await r.json());
    setHistCargando(false);
  }

  // Registra una interacción sin bloquear la acción principal.
  function logInteraccion(id: number, tipo: string, canal?: string, detalle?: string) {
    fetch(`/api/captacion/prospectos/${id}/interacciones`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tipo, canal, detalle }),
    }).catch(() => {});
  }

  // Al abrir WhatsApp con un mensaje: queda registrado y el prospecto pasa a "contactado".
  function registrarEnvioWhatsapp(p: Prospecto, mensaje?: string | null) {
    logInteraccion(p.id, "contacto", "whatsapp", mensaje ?? undefined);
    if (p.estado === "nuevo") cambiarEstadoProspecto(p.id, "contactado");
  }

  async function agregarNota(id: number) {
    const detalle = notaNueva.trim();
    if (!detalle) return;
    setNotaNueva("");
    await fetch(`/api/captacion/prospectos/${id}/interacciones`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tipo: "nota", detalle }),
    });
    const r = await fetch(`/api/captacion/prospectos/${id}/interacciones`);
    if (r.ok) setHistItems(await r.json());
  }

  async function cambiarEstadoProspecto(id: number, estado: string) {
    await fetch(`/api/captacion/prospectos/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ estado }),
    });
    setProspectos((prev) => prev.map((p) => p.id === id ? { ...p, estado } : p));
  }

  function toggleSeleccion(id: number) {
    setSeleccionados(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }

  async function cambiarEstadoLote(estado: string, ids: number[]) {
    const unicos = Array.from(new Set(ids)).filter(id => prospectos.some(p => p.id === id));
    if (!unicos.length || estadoLote) return;
    if (!confirm(`Cambiar ${unicos.length} prospecto(s) a "${estado}"? No se enviarán mensajes.`)) return;
    setEstadoLote(true);
    setMensajeLote("");
    const correctos: number[] = [];
    const fallidos: number[] = [];
    try {
      for (const id of unicos) {
        try {
          const r = await fetch(`/api/captacion/prospectos/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ estado }),
          });
          if (r.ok) correctos.push(id); else fallidos.push(id);
        } catch { fallidos.push(id); }
      }
      if (correctos.length) setProspectos(prev => prev.map(p => correctos.includes(p.id) ? { ...p, estado } : p));
      setSeleccionados(prev => prev.filter(id => !correctos.includes(id)));
      setMensajeLote(`${correctos.length} actualizado(s)${fallidos.length ? `; ${fallidos.length} con error (siguen seleccionados)` : ""}.`);
    } finally { setEstadoLote(false); }
  }

  async function delProspecto(id: number) {
    if (!confirm("¿Eliminar este prospecto?")) return;
    await fetch(`/api/captacion/prospectos/${id}`, { method: "DELETE" });
    setProspectos((prev) => prev.filter((p) => p.id !== id));
  }

  function waLink(tel: string, texto?: string | null) {
    const d = tel.replace(/[^\d]/g, "");
    const num = d.startsWith("54") ? d : `54${d}`;
    return `https://wa.me/${num}${texto ? `?text=${encodeURIComponent(texto)}` : ""}`;
  }

  const [generandoMsg, setGenerandoMsg] = useState<number | null>(null);
  const [msgAbierto, setMsgAbierto] = useState<number | null>(null);
  // Edición manual del mensaje.
  const [editandoMsg, setEditandoMsg] = useState<number | null>(null);
  const [borradorMsg, setBorradorMsg] = useState("");

  async function generarAbordaje(p: Prospecto) {
    setGenerandoMsg(p.id);
    try {
      const r = await fetch("/api/empleado/abordaje", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prospectoId: p.id }),
      });
      const data = await r.json();
      if (r.ok) {
        setProspectos(prev => prev.map(x => x.id === p.id ? { ...x, mensaje_abordaje: data.mensaje } : x));
        setMsgAbierto(p.id);
      } else {
        alert(data.error ?? "Error al generar el mensaje");
      }
    } catch {
      alert("Error de conexión");
    } finally { setGenerandoMsg(null); }
  }

  // Abordaje manual: abre el editor (con el texto actual si existe).
  function editarAbordaje(p: Prospecto) {
    setEditandoMsg(p.id);
    setBorradorMsg(p.mensaje_abordaje ?? "");
    setMsgAbierto(p.id);
  }

  async function guardarAbordajeManual(id: number) {
    const texto = borradorMsg.trim();
    await fetch(`/api/captacion/prospectos/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mensaje_abordaje: texto || null }),
    });
    setProspectos(prev => prev.map(x => x.id === id ? { ...x, mensaje_abordaje: texto || null } : x));
    setEditandoMsg(null);
  }

  // Genera abordajes con IA en lote para los prospectos A visibles sin mensaje.
  const [loteAbordaje, setLoteAbordaje] = useState<{ hechos: number; total: number } | null>(null);
  const loteCancelado = useRef(false);

  async function generarAbordajesA(candidatos: Prospecto[]) {
    const pendientes = candidatos.filter(p => p.puntaje === "A" && !p.mensaje_abordaje);
    if (!pendientes.length) { setDedupMsg("No hay prospectos A sin mensaje en la vista actual."); return; }
    if (!confirm(`Voy a generar el mensaje de abordaje con IA para ${pendientes.length} prospecto(s) A. Consume tokens de OpenAI (unos centavos c/u). ¿Sigo?`)) return;
    loteCancelado.current = false;
    let hechos = 0;
    for (const p of pendientes) {
      if (loteCancelado.current) break;
      setLoteAbordaje({ hechos, total: pendientes.length });
      try {
        const r = await fetch("/api/empleado/abordaje", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prospectoId: p.id }),
        });
        const data = await r.json();
        if (r.ok) setProspectos(prev => prev.map(x => x.id === p.id ? { ...x, mensaje_abordaje: data.mensaje } : x));
      } catch { /* uno que falle no corta el lote */ }
      hechos++;
    }
    setLoteAbordaje(null);
    setDedupMsg(loteCancelado.current ? `Lote cancelado: ${hechos} mensaje(s) generados.` : `✅ ${hechos} mensaje(s) de abordaje generados.`);
  }

  function copiar(texto: string) {
    navigator.clipboard?.writeText(texto).catch(() => {});
  }

  // Envía el abordaje por la API (plantilla), desde el número del bot.
  const [enviandoWa, setEnviandoWa] = useState<number | null>(null);
  const [menuAbordaje, setMenuAbordaje] = useState<number | null>(null);
  const TIPOS_ABORDAJE: { clave: string; etiqueta: string }[] = [
    { clave: "mayorista", etiqueta: "🛒 Comercio mayorista" },
    { clave: "empresa", etiqueta: "🎁 Regalo empresarial" },
    { clave: "concesionaria", etiqueta: "🚗 Concesionaria" },
  ];
  async function enviarAbordajeApi(p: Prospecto, tipo: string) {
    setMenuAbordaje(null);
    const et = TIPOS_ABORDAJE.find(t => t.clave === tipo)?.etiqueta ?? tipo;
    if (!confirm(`Enviar el abordaje "${et}" a ${p.nombre} por WhatsApp (desde el número del bot)?`)) return;
    setEnviandoWa(p.id);
    try {
      const r = await fetch("/api/captacion/enviar-abordaje", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prospectoId: p.id, tipo }),
      });
      const d = await r.json();
      if (r.ok) {
        setProspectos(prev => prev.map(x => x.id === p.id ? { ...x, estado: x.estado === "nuevo" ? "contactado" : x.estado } : x));
        alert("✅ Abordaje enviado. Cuando responda, la charla te llega a la Bandeja (el bot no interrumpe).");
      } else {
        alert(d.error ?? "No se pudo enviar");
      }
    } catch { alert("Error de conexión"); }
    finally { setEnviandoWa(null); }
  }

  const [menuLoteOpen, setMenuLoteOpen] = useState(false);
  async function abordarLote(lista: Prospecto[], tipo: string) {
    setMenuLoteOpen(false);
    const et = TIPOS_ABORDAJE.find(t => t.clave === tipo)?.etiqueta ?? tipo;
    const conTel = lista.filter(p => p.telefono && !p.sin_whatsapp);
    if (!conTel.length) { alert("Ninguno de los prospectos filtrados tiene teléfono (o están marcados sin WhatsApp)."); return; }
    if (!confirm(`Enviar el abordaje "${et}" a ${conTel.length} prospecto(s) por WhatsApp (desde el número del bot)?\n\nSe respeta el tope de gasto mensual.`)) return;
    setAbordandoLote(true);
    try {
      const r = await fetch("/api/captacion/enviar-abordaje-lote", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prospectoIds: conTel.map(p => p.id), tipo }),
      });
      const d = await r.json();
      if (r.ok) {
        const ids = new Set(conTel.map(p => p.id));
        setProspectos(prev => prev.map(x => ids.has(x.id) && x.estado === "nuevo" ? { ...x, estado: "contactado" } : x));
        let msg = `✅ Abordaje enviado a ${d.enviados}.`;
        if (d.sinTelefono) msg += `\n${d.sinTelefono} sin teléfono (omitidos).`;
        if (d.errores) msg += `\n${d.errores} con error.`;
        if (d.cortadoPorPresupuesto) msg += `\n⚠️ ${d.cortadoPorPresupuesto} quedaron sin enviar: se alcanzó el tope de gasto mensual.`;
        if (d.pendientes) msg += `\n⏳ ${d.pendientes} quedaron para una próxima tanda (lote muy grande). Volvé a tocar 'Abordar en lote' para seguir.`;
        alert(msg);
      } else alert(d.error ?? "No se pudo enviar el lote");
    } catch { alert("Error de conexión"); }
    finally { setAbordandoLote(false); }
  }

  return (
    <div className="max-w-5xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Users className="text-emerald-600" size={22} />
        <h1 className="text-xl font-bold text-gray-900">Captación de Leads</h1>
        <Link href="/admin/captacion/metricas"
          className="ml-auto flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800 font-medium">
          <BarChart2 size={15} /> Métricas
        </Link>
      </div>

      {/* ── Prospectos ───────────────────────────────────────────────────────── */}
      {(
        <>
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 mb-5 text-sm text-emerald-800">
            <p className="font-medium mb-1 flex items-center gap-2"><Store size={16} /> Buscá clientes automáticamente</p>
            <p className="text-emerald-700">Elegí primero el tipo de cliente, después la zona y los rubros. El puntaje estima adecuación comercial; no confirma intención de compra.</p>
          </div>

          <div className="bg-white rounded-2xl border p-4 mb-3 shadow-sm">
            <p className="text-sm font-semibold text-gray-800 mb-2">¿Qué tipo de cliente querés captar?</p>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => { setTipoCliente("revendedor"); setPRubros(["regaleria", "tabaqueria", "bazar"]); setSeleccionados([]); }} className={`rounded-xl border px-3 py-3 text-left ${tipoCliente === "revendedor" ? "border-emerald-500 bg-emerald-50 text-emerald-800" : "border-gray-200 text-gray-600"}`}><span className="block text-sm font-semibold">Comercios revendedores</span><span className="block text-xs mt-1">Locales que compran para revender</span></button>
              <button onClick={() => { setTipoCliente("corporativo"); setPRubros(["industria", "empresa", "cooperativa"]); setSeleccionados([]); }} className={`rounded-xl border px-3 py-3 text-left ${tipoCliente === "corporativo" ? "border-blue-500 bg-blue-50 text-blue-800" : "border-gray-200 text-gray-600"}`}><span className="block text-sm font-semibold">Empresas / regalos corporativos</span><span className="block text-xs mt-1">Compras por volumen y personalizados</span></button>
            </div>
            <p className="text-xs text-gray-500 mt-2">{tipoCliente === "revendedor" ? "Comercios con posible afinidad para mates, regionales y regalos." : "Organizaciones con posible necesidad de regalos, kits o productos personalizados."}</p>
          </div>
          {/* Perfil de captación: el motor se reutiliza cambiando esta configuración */}
          <div className="bg-white rounded-2xl border p-4 mb-3 shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-2"><label className="block text-sm font-semibold text-gray-800">Perfil comercial de esta búsqueda</label><button type="button" onClick={crearPerfil} className="text-xs font-semibold text-emerald-700 hover:underline">+ Crear perfil</button></div>
            <select value={perfilId} onChange={e => setPerfilId(e.target.value)} className="w-full border rounded-xl px-3 py-2 text-sm bg-white">
              {perfiles.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
            <p className="text-xs text-gray-500 mt-2">El perfil define qué negocios son relevantes. Podés crear otros perfiles para proyectos y rubros diferentes.</p>
          </div>
          {/* Buscador */}
          <div className="bg-white rounded-2xl border p-5 mb-5 shadow-sm">
            <div className="mb-4 rounded-xl bg-sky-50 border border-sky-100 p-3 text-sm text-sky-950">
              <p className="font-semibold mb-1">Cómo hacer una búsqueda</p>
              <ol className="list-decimal pl-5 space-y-1 text-xs sm:text-sm">
                <li>Escribí una ciudad o provincia (por ejemplo, <b>Gualeguay</b>).</li>
                <li>Marcá los rubros que querés encontrar.</li>
                <li>Elegí la fuente: <b>OSM</b> para buscar gratis o <b>Google</b> para intentar obtener teléfonos y sitios web.</li>
                <li>Los resultados se guardan en este perfil comercial y aparecen debajo para que los puedas revisar.</li>
              </ol>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 mb-3">
              <div className="flex-1">
                <label className="text-sm font-medium text-gray-700">Provincia o ciudad</label>
                <input
                  value={pZona}
                  onChange={(e) => setPZona(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && buscarProspectos()}
                  className="mt-1 w-full border rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-500"
                  placeholder="Ej: Gualeguay, Entre Ríos"
                />
                <p className="text-[11px] text-gray-400 mt-1">Para una búsqueda local, empezá por una ciudad. Para ampliar, usá el barrido por provincia.</p>
              </div>
              <div className="sm:w-48">
                <label className="text-sm font-medium text-gray-700">País</label>
                <input
                  value={pPais}
                  onChange={(e) => setPPais(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && buscarProspectos()}
                  className="mt-1 w-full border rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-500"
                  placeholder="Argentina"
                />
              </div>
              <div className="flex items-end gap-2">
                <button onClick={buscarProspectos} disabled={pBuscando || gBuscando}
                  className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-5 py-2.5 rounded-xl text-sm font-medium"
                  title="Fuente OpenStreetMap (gratis)">
                  {pBuscando ? <RefreshCw size={16} className="animate-spin" /> : <Search size={16} />}
                  {pBuscando ? "Buscando gratis..." : "Buscar gratis (OSM)"}
                </button>
                <button onClick={buscarPlaces} disabled={pBuscando || gBuscando || !!barrido}
                  className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-5 py-2.5 rounded-xl text-sm font-medium"
                  title="Google Places: trae teléfono y web (tiene costo por búsqueda)">
                  {gBuscando ? <RefreshCw size={16} className="animate-spin" /> : <MapPin size={16} />}
                  {gBuscando ? "Consultando Google..." : "Google · con contactos"}
                </button>
                <button onClick={barrerProvincia} disabled={pBuscando || gBuscando || !!barrido}
                  className="flex items-center gap-2 border border-emerald-600 text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 px-4 py-2.5 rounded-xl text-sm font-medium"
                  title="Recorre todas las ciudades de la provincia con OSM (gratis)">
                  <Store size={16} /> Barrer provincia
                </button>
              </div>
            </div>

            <div className="mt-3 mb-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border border-emerald-100 bg-emerald-50 p-3">
                <b className="text-emerald-800">OpenStreetMap · Gratis</b>
                <p className="text-emerald-900 mt-1">Encuentra comercios registrados en el mapa. Puede traer menos teléfonos y datos de contacto.</p>
              </div>
              <div className="rounded-lg border border-blue-100 bg-blue-50 p-3">
                <b className="text-blue-800">Google Places · Puede tener costo</b>
                <p className="text-blue-900 mt-1">Busca negocios y suele aportar teléfono o web. Se controla con el límite mensual configurado.</p>
              </div>
            </div>

            {/* Búsqueda libre para nichos y oficios específicos */}
            <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/60 p-4">
              <div className="flex items-center gap-2 mb-1">
                <Search size={15} className="text-indigo-600" />
                <p className="text-sm font-semibold text-indigo-900">Buscar un rubro específico</p>
              </div>
              <p className="text-xs text-indigo-800 mb-2">
                Escribílo como lo buscarías en Google. Ej.: talleres de grabado láser, corte láser, impresión 3D,
                fabricantes de mates personalizados o empresas que compran regalos corporativos.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={pConsulta}
                  onChange={(e) => setPConsulta(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && buscarEspecificos()}
                  maxLength={180}
                  className="flex-1 border border-indigo-200 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-400 bg-white"
                  placeholder="Ej.: emprendedores y talleres de grabado láser"
                />
                <button onClick={buscarEspecificos} disabled={pBuscando || gBuscando || !!barrido || !pConsulta.trim()}
                  className="flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white px-4 py-2.5 rounded-xl text-sm font-medium">
                  {gBuscando ? <RefreshCw size={15} className="animate-spin" /> : <Search size={15} />}
                  Buscar específico (Google)
                </button>
              </div>
              <p className="text-[11px] text-indigo-700 mt-2">
                Usa Google Places y consume presupuesto. Encuentra negocios públicos registrados; no garantiza detectar
                emprendimientos informales o perfiles que solo venden por redes sociales.
              </p>
              <div className="mt-3 pt-3 border-t border-indigo-100 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-indigo-900">Ampliar a redes públicas:</span>
                <a
                  href={`https://www.google.com/search?q=${encodeURIComponent(`site:instagram.com ${pConsulta.trim()} ${pZona.trim()}`)}`}
                  target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-pink-200 bg-white px-3 py-1.5 text-xs font-medium text-pink-700 hover:bg-pink-50">
                  <Instagram size={13} /> Buscar en Instagram
                </a>
                <a
                  href={`https://www.google.com/search?q=${encodeURIComponent(`site:facebook.com ${pConsulta.trim()} ${pZona.trim()}`)}`}
                  target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50">
                  <Facebook size={13} /> Buscar en Facebook
                </a>
                <span className="w-full text-[10px] text-indigo-600">
                  Abre resultados públicos de Google; revisá los perfiles y cargá manualmente los prospectos que correspondan.
                </span>
              </div>
            </div>

            {/* Progreso del barrido */}
            {barrido && (
              <div className="mb-3">
                <div className="flex items-center justify-between text-xs text-gray-600 mb-1">
                  <span>Barriendo <b>{barrido.ciudad}</b> ({barrido.hecho + 1}/{barrido.total}) · {barrido.encontrados} comercios guardados</span>
                  <button onClick={() => { barridoCancelado.current = true; }} className="text-red-500 hover:underline">Cancelar</button>
                </div>
                <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500 transition-all" style={{ width: `${(barrido.hecho / barrido.total) * 100}%` }} />
                </div>
              </div>
            )}

            {/* Gasto de Google Places del mes */}
            {pMsg && (
              <div role="status" className={`mb-3 rounded-xl border px-3 py-2 text-sm ${/error|rechazó|falta|límite|no se pudo|sin resultados|no encontr/i.test(pMsg) ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>
                {pMsg}
              </div>
            )}
            {presu && (
              <p className="text-xs text-gray-400 mb-1">
                Google Places este mes: <b className={presu.gasto_usd >= presu.limite_usd ? "text-red-500" : "text-gray-600"}>~US${presu.gasto_usd}</b> de US${presu.limite_usd} ({presu.requests} búsquedas) ·{" "}
                <button onClick={cambiarLimite} className="text-indigo-500 hover:underline">cambiar límite</button>
              </p>
            )}
            <div className="space-y-2.5">
              {GRUPOS_RUBRO.filter(g => tipoCliente === "revendedor" ? g.grupo === "Comercios (revendedores)" : g.grupo === "Empresas (clientes de personalizados)" || g.grupo === "Talleres y oficios especializados").map((g) => (
                <div key={g.grupo}>
                  <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">{g.grupo}</p>
                  <div className="flex gap-2 flex-wrap">
                    {g.rubros.map((r) => {
                      const on = pRubros.includes(r.key);
                      return (
                        <button key={r.key}
                          onClick={() => setPRubros(prev => on ? prev.filter(x => x !== r.key) : [...prev, r.key])}
                          className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${on ? "bg-emerald-600 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
                          {r.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            {pMsg && <p className={`text-sm mt-3 ${pMsg.startsWith("Se encontraron") ? "text-emerald-600" : "text-amber-600"}`}>{pMsg}</p>}
          </div>

          {/* Filtros de estado */}
          <div className="flex items-center justify-between mb-3">
            <div className="flex gap-2 flex-wrap">
              <button onClick={() => { setPFiltro(""); fetchProspectos(); }}
                className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${pFiltro === "" ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
                Todos
              </button>
              {ESTADOS.map((e) => (
                <button key={e} onClick={() => { setPFiltro(e); fetchProspectos(e); }}
                  className={`px-3 py-1.5 rounded-full text-sm font-medium capitalize transition-colors ${pFiltro === e ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
                  {e}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {enriq ? (
                <span className="text-xs text-gray-500 flex items-center gap-2">
                  <RefreshCw size={13} className="animate-spin" />
                  Buscando emails... {enriq.hechos} sitios, {enriq.emails} emails{enriq.restantes >= 0 ? ` · faltan ${enriq.restantes}` : ""}
                  <button onClick={() => { enriqCancelado.current = true; }} className="text-red-500 hover:underline">Cancelar</button>
                </span>
              ) : (
                <button onClick={buscarEmails} disabled={depurando}
                  className="flex items-center gap-1.5 border border-gray-200 hover:bg-gray-50 disabled:opacity-50 text-gray-700 text-sm font-medium px-3 py-1.5 rounded-lg"
                  title="Visita el sitio web de cada prospecto y extrae el email y las redes">
                  📧 Buscar emails
                </button>
              )}
              <button onClick={depurarDuplicados} disabled={depurando || !!enriq}
                className="flex items-center gap-1.5 border border-gray-200 hover:bg-gray-50 disabled:opacity-50 text-gray-700 text-sm font-medium px-3 py-1.5 rounded-lg"
                title="Fusiona el mismo negocio que entró por OSM y por Google, y normaliza teléfonos">
                <RefreshCw size={15} className={depurando ? "animate-spin" : ""} /> {depurando ? "Depurando..." : "Depurar duplicados"}
              </button>
              {loteAbordaje ? (
                <span className="text-xs text-gray-500 flex items-center gap-2">
                  <RefreshCw size={13} className="animate-spin" /> Generando abordajes... {loteAbordaje.hechos}/{loteAbordaje.total}
                  <button onClick={() => { loteCancelado.current = true; }} className="text-red-500 hover:underline">Cancelar</button>
                </span>
              ) : (
                <button onClick={() => generarAbordajesA(prospectos)} disabled={depurando || !!enriq}
                  className="flex items-center gap-1.5 border border-purple-200 text-purple-700 hover:bg-purple-50 disabled:opacity-50 text-sm font-medium px-3 py-1.5 rounded-lg"
                  title="Genera con IA el mensaje de abordaje de los prospectos A que aún no tienen (los de la vista actual)">
                  ✨ Abordajes para los A
                </button>
              )}
              <button onClick={() => { setManualOpen(true); setManualError(""); }}
                className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium px-3 py-1.5 rounded-lg">
                <Plus size={15} /> Cargar contacto
              </button>
            </div>
          </div>
          {dedupMsg && <p className="text-sm text-emerald-600 mb-3">{dedupMsg}</p>}

          {manualOpen && (
            <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50" onClick={() => setManualOpen(false)}>
              <div className="bg-white rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between p-5 border-b sticky top-0 bg-white">
                  <h2 className="font-semibold text-gray-900">Cargar contacto manual</h2>
                  <button onClick={() => setManualOpen(false)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
                </div>
                <div className="p-5 grid grid-cols-2 gap-3">
                  {([
                    ["nombre", "Nombre *", "col-span-2"],
                    ["rubro", "Rubro", ""],
                    ["provincia", "Zona / provincia", ""],
                    ["telefono", "Teléfono", ""],
                    ["email", "Email", ""],
                    ["website", "Sitio web", ""],
                    ["instagram", "Instagram", ""],
                    ["facebook", "Facebook", ""],
                  ] as [string, string, string][]).map(([k, label, cls]) => (
                    <div key={k} className={cls}>
                      <label className="text-xs text-gray-500">{label}</label>
                      <input value={manualForm[k]} onChange={e => setManualForm({ ...manualForm, [k]: e.target.value })}
                        className="w-full mt-1 text-sm border rounded-lg px-3 py-2 outline-none" />
                    </div>
                  ))}
                  <div className="col-span-2">
                    <label className="text-xs text-gray-500">Notas</label>
                    <textarea value={manualForm.notas} onChange={e => setManualForm({ ...manualForm, notas: e.target.value })} rows={2}
                      className="w-full mt-1 text-sm border rounded-lg px-3 py-2 outline-none resize-none" />
                  </div>
                  {manualError && <p className="col-span-2 text-sm text-red-500">{manualError}</p>}
                </div>
                <div className="flex justify-end gap-2 p-5 border-t sticky bottom-0 bg-white">
                  <button onClick={() => setManualOpen(false)} className="text-sm text-gray-500 px-4 py-2">Cancelar</button>
                  <button onClick={guardarManual} disabled={manualSaving}
                    className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-xl">
                    {manualSaving ? "Guardando..." : "Guardar contacto"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Filtros de la lista: buscador + rubro + zona + solo con contacto */}
          {prospectos.length > 0 && (() => {
            const rubrosDisponibles = Array.from(new Set(prospectos.map(p => p.rubro).filter(Boolean))) as string[];
            const zonasDisponibles = Array.from(new Set(prospectos.map(p => p.provincia).filter(Boolean))) as string[];
            return (
              <div className="flex flex-wrap gap-2 mb-4 items-center">
                <div className="relative flex-1 min-w-[180px]">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input value={pTexto} onChange={e => setPTexto(e.target.value)}
                    placeholder="Buscar por nombre..."
                    className="w-full border rounded-xl pl-9 pr-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-500" />
                </div>
                {rubrosDisponibles.length > 1 && (
                  <div className="relative">
                    <button onClick={() => setRubrosPanelOpen(v => !v)}
                      className="border rounded-xl px-3 py-2 text-sm bg-white hover:bg-gray-50">
                      {pRubrosFiltro.length ? `Rubros (${pRubrosFiltro.length})` : "Todos los rubros"} ▾
                    </button>
                    {rubrosPanelOpen && (
                      <div className="absolute z-30 mt-1 w-64 max-h-72 overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-lg p-2">
                        <div className="flex justify-between items-center px-1 pb-1 mb-1 border-b">
                          <button onClick={() => setPRubrosFiltro(rubrosDisponibles)} className="text-xs text-emerald-600 hover:underline">Todos</button>
                          <button onClick={() => setPRubrosFiltro([])} className="text-xs text-gray-400 hover:underline">Ninguno</button>
                        </div>
                        {rubrosDisponibles.sort().map(r => (
                          <label key={r} className="flex items-center gap-2 px-1 py-1 text-sm text-gray-700 hover:bg-gray-50 rounded cursor-pointer">
                            <input type="checkbox" checked={pRubrosFiltro.includes(r)}
                              onChange={e => setPRubrosFiltro(prev => e.target.checked ? [...prev, r] : prev.filter(x => x !== r))}
                              className="accent-emerald-600" />
                            <span className="truncate">{r}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {zonasDisponibles.length > 1 && (
                  <select value={pZonaFiltro} onChange={e => setPZonaFiltro(e.target.value)}
                    className="border rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-500 bg-white">
                    <option value="">Todas las zonas</option>
                    {zonasDisponibles.sort().map(z => <option key={z} value={z}>{z}</option>)}
                  </select>
                )}
                <button onClick={() => setPSoloContacto(v => !v)}
                  className={`px-3 py-2 rounded-xl text-sm font-medium transition-colors ${pSoloContacto ? "bg-emerald-600 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
                  Con teléfono
                </button>
                <button onClick={() => setPSoloCelular(v => !v)}
                  title="Oculta los que NO muestran marcador de celular. Ojo: es una estimación (los números de Google suelen venir sin el 15/9), puede esconder celulares reales."
                  className={`px-3 py-2 rounded-xl text-sm font-medium transition-colors ${pSoloCelular ? "bg-emerald-600 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
                  📱 ¿Solo celular?
                </button>
                {["A", "B", "C"].map(l => (
                  <button key={l} onClick={() => setPPuntajeFiltro(v => v === l ? "" : l)}
                    title={l === "A" ? "Los mejores: rubro afín y contactables" : l === "B" ? "Valen la pena" : "Baja prioridad"}
                    className={`px-3 py-2 rounded-xl text-sm font-bold transition-colors ${pPuntajeFiltro === l ? PUNTAJE_STYLE[l] : "bg-gray-100 text-gray-500 hover:bg-gray-200"}`}>
                    {l}
                  </button>
                ))}
              </div>
            );
          })()}

          {(() => {
            const q = pTexto.trim().toLowerCase();
            const filtrados = prospectos.filter(p =>
              (!q || p.nombre.toLowerCase().includes(q)) &&
              (pRubrosFiltro.length === 0 || (!!p.rubro && pRubrosFiltro.includes(p.rubro))) &&
              (!pZonaFiltro || p.provincia === pZonaFiltro) &&
              (!pSoloContacto || !!p.telefono) &&
              (!pSoloCelular || (!!p.telefono && !esProbableFijo(p.telefono))) &&
              (!pPuntajeFiltro || p.puntaje === pPuntajeFiltro)
            );

          return pLoading ? (
            <p className="text-gray-400 text-sm">Cargando prospectos...</p>
          ) : prospectos.length === 0 ? (
            <div className="text-center py-16 text-gray-400">
              <Store size={40} strokeWidth={1} className="mx-auto mb-3" />
              <p className="mb-2">Todavía no buscaste comercios.</p>
              <p className="text-xs max-w-sm mx-auto">Escribí una provincia arriba y hacé clic en Buscar para traer revendedores potenciales.</p>
            </div>
          ) : filtrados.length === 0 ? (
            <div className="text-center py-12 text-gray-400">
              <p className="text-sm">Ningún prospecto coincide con los filtros.</p>
              <button onClick={() => { setPTexto(""); setPRubrosFiltro([]); setPZonaFiltro(""); setPSoloContacto(false); setPSoloCelular(false); setPPuntajeFiltro(""); }}
                className="text-xs text-emerald-600 hover:underline mt-2">Limpiar filtros</button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                <p className="text-xs text-gray-400">{filtrados.length} de {prospectos.length} prospectos</p>
                {zonaVista && (
                  <span className="text-xs bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full flex items-center gap-1">
                    Viendo: {zonaVista}
                    <button onClick={() => verZona("")} className="hover:text-emerald-900 font-bold">✕</button>
                  </span>
                )}
                {/* Abordar en lote a los prospectos filtrados con teléfono */}
                {(() => {
                  const conTel = filtrados.filter(p => p.telefono && !p.sin_whatsapp);
                  return conTel.length > 0 ? (
                    <div className="relative ml-auto">
                      <button onClick={() => setMenuLoteOpen(v => !v)} disabled={abordandoLote}
                        className="text-xs bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-medium px-3 py-1.5 rounded-xl">
                        {abordandoLote ? "Enviando…" : `📤 Abordar en lote (${conTel.length}) ▾`}
                      </button>
                      {menuLoteOpen && (
                        <div className="absolute right-0 z-30 mt-1 w-56 bg-white border border-gray-200 rounded-xl shadow-lg py-1">
                          <p className="text-[11px] text-gray-400 px-3 py-1">Enviar plantilla a los {conTel.length} filtrados:</p>
                          {TIPOS_ABORDAJE.map(t => (
                            <button key={t.clave} onClick={() => abordarLote(filtrados, t.clave)}
                              className="block w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-emerald-50">
                              {t.etiqueta}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : null;
                })()}
              </div>
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2">
                <label className="flex items-center gap-2 text-xs text-gray-700">
                  <input type="checkbox"
                    checked={filtrados.length > 0 && filtrados.every(p => seleccionados.includes(p.id))}
                    onChange={(e) => setSeleccionados(prev => e.target.checked
                      ? Array.from(new Set([...prev, ...filtrados.map(p => p.id)]))
                      : prev.filter(id => !filtrados.some(p => p.id === id)))}
                    className="accent-indigo-600" />
                  Seleccionar los {filtrados.length} visibles
                </label>
                <span className="text-xs text-gray-500">{seleccionados.filter(id => filtrados.some(p => p.id === id)).length} seleccionado(s)</span>
                <select defaultValue="" disabled={!seleccionados.length || estadoLote}
                  onChange={(e) => { const estado = e.target.value; if (estado) cambiarEstadoLote(estado, seleccionados.filter(id => filtrados.some(p => p.id === id))); e.target.value = ""; }}
                  className="ml-auto border rounded-lg bg-white px-2 py-1.5 text-xs disabled:opacity-50">
                  <option value="">Cambiar estado seleccionado…</option>
                  {ESTADOS.map(e => <option key={e} value={e}>{e}</option>)}
                </select>
                {seleccionados.length > 0 && <button onClick={() => setSeleccionados([])} disabled={estadoLote}
                  className="text-xs text-gray-500 hover:text-gray-800 disabled:opacity-50">Limpiar selección</button>}
                {estadoLote && <span className="text-xs text-indigo-600">Actualizando…</span>}
                {mensajeLote && <span className="w-full text-xs text-gray-600">{mensajeLote}</span>}
              </div>
              {[...filtrados].sort((a, b) => (b.puntos ?? prioridadProspecto(b)) - (a.puntos ?? prioridadProspecto(a))).map((p) => (
                <div key={p.id} className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      <input type="checkbox" checked={seleccionados.includes(p.id)}
                        onChange={() => toggleSeleccion(p.id)} aria-label={`Seleccionar ${p.nombre}`}
                        className="mt-1 accent-indigo-600 shrink-0" />
                      <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        {p.puntaje && (
                          <span title={`${p.puntos ?? 0} puntos`}
                            className={`text-[11px] font-bold w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${PUNTAJE_STYLE[p.puntaje] ?? "bg-gray-100 text-gray-400"}`}>
                            {p.puntaje}
                          </span>
                        )}
                        <span className="font-semibold text-gray-900 text-sm">{p.nombre}</span>
                        {p.segmento ? <span className="text-[10px] rounded-full px-2 py-0.5 bg-violet-50 text-violet-700">{p.segmento === "comprador_particular" ? "Particular" : p.segmento === "emprendedor_reventa" ? "Emprendedor" : "Comercio / revendedor"}</span> : p.tipo_cliente && <span className="text-[10px] rounded-full px-2 py-0.5 bg-slate-100 text-slate-600">{p.tipo_cliente === "revendedor" ? "Revendedor" : p.tipo_cliente === "corporativo" ? "Corporativo" : "Particular"}</span>}
                        {p.rubro && <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full">{p.rubro}</span>}
                        {p.provincia && <span className="text-xs text-gray-400">{p.provincia}</span>}
                      </div>
                      {p.direccion && <p className="text-sm text-gray-600 mt-1 flex items-center gap-1"><MapPin size={12} className="shrink-0" /> {p.direccion}</p>}
                      <div className="flex items-center gap-3 mt-2 flex-wrap">
                        {p.telefono && (
                          <>
                            <span className="text-xs text-gray-500 flex items-center gap-1"><Phone size={11} /> {p.telefono}</span>
                            {p.abordaje_estado && ABORDAJE_ESTADO[p.abordaje_estado] && (
                              <span
                                className={`text-[11px] font-semibold ${ABORDAJE_ESTADO[p.abordaje_estado].cls} flex items-center gap-0.5`}
                                title={`Mensaje en frío — ${ABORDAJE_ESTADO[p.abordaje_estado].label}`}>
                                {ABORDAJE_ESTADO[p.abordaje_estado].icon}
                                <span className="hidden sm:inline">{ABORDAJE_ESTADO[p.abordaje_estado].label}</span>
                              </span>
                            )}
                            {p.sin_whatsapp ? (
                              <span className="text-[10px] bg-red-50 text-red-500 px-1.5 py-0.5 rounded-full" title="Un abordaje no se pudo entregar: probablemente este número no tiene WhatsApp">❌ sin WhatsApp</span>
                            ) : (
                              <a href={waLink(p.telefono)} target="_blank" rel="noopener noreferrer"
                                onClick={() => registrarEnvioWhatsapp(p)}
                                className="flex items-center gap-1.5 bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-medium px-3 py-1 rounded-full transition-colors">
                                <MessageCircle size={12} fill="white" strokeWidth={0} /> WhatsApp
                              </a>
                            )}
                            {esProbableFijo(p.telefono) && !p.sin_whatsapp && (
                              <span className="text-[10px] bg-gray-100 text-gray-400 px-1.5 py-0.5 rounded-full" title="Estimación: el número no muestra marcador de celular. Puede tener WhatsApp igual — probá el abordaje.">📞 ¿fijo?</span>
                            )}
                            <div className="relative">
                              <button onClick={() => setMenuAbordaje(menuAbordaje === p.id ? null : p.id)} disabled={enviandoWa !== null}
                                className="flex items-center gap-1 text-xs text-amber-700 hover:text-amber-900 font-medium disabled:opacity-50"
                                title="Envía el abordaje (plantilla) desde el número del bot por la API">
                                {enviandoWa === p.id ? "Enviando..." : "📤 Abordar (bot) ▾"}
                              </button>
                              {menuAbordaje === p.id && (
                                <div className="absolute z-10 mt-1 left-0 bg-white border border-gray-200 rounded-xl shadow-lg py-1 min-w-[180px]">
                                  {TIPOS_ABORDAJE.map(t => (
                                    <button key={t.clave} onClick={() => enviarAbordajeApi(p, t.clave)}
                                      className="block w-full text-left px-3 py-1.5 text-xs text-gray-700 hover:bg-amber-50">
                                      {t.etiqueta}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                            <button onClick={() => copiar(p.telefono!)}
                              className="text-xs text-gray-400 hover:text-gray-700" title="Copiar el número">Copiar Nº</button>
                          </>
                        )}
                        {p.instagram && (
                          <a href={p.instagram} target="_blank" rel="noopener noreferrer"
                            className="text-xs text-pink-500 hover:text-pink-600 flex items-center gap-1"><Instagram size={11} /> Instagram</a>
                        )}
                        {p.facebook && (
                          <a href={p.facebook} target="_blank" rel="noopener noreferrer"
                            className="text-xs text-blue-600 hover:text-blue-700 flex items-center gap-1"><Facebook size={11} /> Facebook</a>
                        )}
                        {p.website && (
                          <a href={p.website.startsWith("http") ? p.website : `https://${p.website}`} target="_blank" rel="noopener noreferrer"
                            className="text-xs text-gray-400 hover:text-emerald-600 flex items-center gap-1"><Globe size={11} /> Sitio web</a>
                        )}
                        {p.lat && p.lon && (
                          <a href={`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}`} target="_blank" rel="noopener noreferrer"
                            className="text-xs text-gray-400 hover:text-emerald-600 flex items-center gap-1"><ExternalLink size={11} /> Ver en mapa</a>
                        )}
                      </div>

                      {/* Mensaje de abordaje IA + historial */}
                      <div className="mt-3 flex items-center gap-4 flex-wrap">
                        <button onClick={() => abrirHistorial(p.id)}
                          className="inline-flex items-center gap-1 text-xs text-gray-400 hover:text-gray-700 font-medium">
                          <Clock size={11} /> {histAbierto === p.id ? "Ocultar historial" : "Historial"}
                        </button>
                        {p.mensaje_abordaje ? (
                          <button onClick={() => setMsgAbierto(msgAbierto === p.id ? null : p.id)}
                            className="text-xs text-purple-600 hover:text-purple-800 font-medium">
                            {msgAbierto === p.id ? "Ocultar mensaje" : "Ver mensaje de abordaje"}
                          </button>
                        ) : (
                          <button onClick={() => generarAbordaje(p)} disabled={generandoMsg !== null}
                            className="inline-flex items-center gap-1.5 text-xs text-purple-600 hover:text-purple-800 font-medium disabled:opacity-50">
                            {generandoMsg === p.id
                              ? <><RefreshCw size={11} className="animate-spin" /> Generando...</>
                              : <>✨ Generar con IA</>}
                          </button>
                        )}
                        <button onClick={() => editarAbordaje(p)}
                          className="text-xs text-gray-400 hover:text-gray-700 font-medium">
                          ✍️ {p.mensaje_abordaje ? "Editar a mano" : "Escribir a mano"}
                        </button>
                        {/* Editor manual */}
                        {editandoMsg === p.id && (
                          <div className="w-full mt-1">
                            <textarea value={borradorMsg} onChange={e => setBorradorMsg(e.target.value)} rows={4}
                              placeholder="Escribí tu mensaje de abordaje para este negocio..."
                              className="w-full text-sm border rounded-xl px-3 py-2 outline-none resize-none focus:ring-2 focus:ring-purple-300" />
                            <div className="flex items-center gap-2 mt-2">
                              <button onClick={() => guardarAbordajeManual(p.id)}
                                className="text-xs bg-purple-600 hover:bg-purple-700 text-white px-3 py-1.5 rounded-lg font-medium">Guardar</button>
                              <button onClick={() => setEditandoMsg(null)} className="text-xs text-gray-400 hover:text-gray-600 px-2">Cancelar</button>
                            </div>
                          </div>
                        )}
                        {msgAbierto === p.id && p.mensaje_abordaje && editandoMsg !== p.id && (
                          <div className="w-full mt-1 bg-purple-50 rounded-xl p-3 text-sm text-gray-700 leading-relaxed">
                            {p.mensaje_abordaje}
                            <div className="flex items-center gap-3 mt-3 flex-wrap">
                              <button onClick={() => navigator.clipboard.writeText(p.mensaje_abordaje!)}
                                className="text-xs text-purple-600 hover:underline">Copiar texto</button>
                              <button onClick={() => generarAbordaje(p)} disabled={generandoMsg !== null}
                                className="text-xs text-gray-400 hover:text-gray-600 disabled:opacity-50">
                                {generandoMsg === p.id ? "Generando..." : "Regenerar"}
                              </button>
                              {p.telefono && (
                                <a href={waLink(p.telefono, p.mensaje_abordaje)} target="_blank" rel="noopener noreferrer"
                                  onClick={() => registrarEnvioWhatsapp(p, p.mensaje_abordaje)}
                                  className="flex items-center gap-1.5 bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-medium px-3 py-1.5 rounded-full transition-colors">
                                  <MessageCircle size={12} fill="white" strokeWidth={0} /> Enviar por WhatsApp
                                </a>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Panel de historial */}
                        {histAbierto === p.id && (
                          <div className="w-full mt-1 bg-gray-50 rounded-xl p-3">
                            {histCargando ? (
                              <p className="text-xs text-gray-400">Cargando historial...</p>
                            ) : histItems.length === 0 ? (
                              <p className="text-xs text-gray-400">Sin interacciones todavía. Cuando le mandes un WhatsApp o cambies su estado, queda registrado acá.</p>
                            ) : (
                              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                                {histItems.map(h => (
                                  <div key={h.id} className="text-xs text-gray-600 flex items-start gap-2">
                                    <span className="text-gray-400 shrink-0 w-24">{hora(h.creado_en)}</span>
                                    <span className="font-medium shrink-0 capitalize">{h.tipo}{h.canal ? ` · ${h.canal}` : ""}</span>
                                    <span className="text-gray-500 break-words min-w-0">{h.detalle ?? ""}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                            <div className="flex items-center gap-2 mt-2">
                              <input value={notaNueva} onChange={e => setNotaNueva(e.target.value)}
                                onKeyDown={e => e.key === "Enter" && agregarNota(p.id)}
                                placeholder="Agregar una nota..."
                                className="flex-1 text-xs border rounded-lg px-2 py-1.5 outline-none bg-white" />
                              <button onClick={() => agregarNota(p.id)} disabled={!notaNueva.trim()}
                                className="text-xs bg-gray-800 hover:bg-gray-900 disabled:opacity-40 text-white px-3 py-1.5 rounded-lg">Guardar</button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                    </div>
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <select
                        value={p.estado}
                        onChange={(e) => cambiarEstadoProspecto(p.id, e.target.value)}
                        className={`text-xs font-medium px-2 py-1 rounded-full border-0 cursor-pointer ${estadoColor[p.estado] ?? "bg-gray-100 text-gray-600"}`}
                      >
                        {ESTADOS.map((e) => <option key={e} value={e}>{e}</option>)}
                      </select>
                      <button onClick={() => delProspecto(p.id)}
                        className="p-1.5 hover:bg-red-50 rounded-lg text-gray-300 hover:text-red-600">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              {pHayMas && (
                <div className="text-center pt-2">
                  <button onClick={() => fetchProspectos(pFiltro || undefined, prospectos.length)} disabled={pCargandoMas}
                    className="border border-gray-200 hover:bg-gray-50 disabled:opacity-50 text-gray-600 text-sm font-medium px-5 py-2 rounded-xl">
                    {pCargandoMas ? "Cargando..." : `Cargar más (mostrando ${prospectos.length})`}
                  </button>
                </div>
              )}
            </div>
          );
          })()}
        </>
      )}

    </div>
  );
}
