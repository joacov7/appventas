"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarDays, MapPin, Route, Save, ExternalLink, Search, Users, Fuel, RefreshCw } from "lucide-react";

type Prospecto = {
  id: number; nombre: string; rubro: string | null; direccion: string | null;
  telefono: string | null; provincia: string | null; lat: number; lon: number;
  estado: string; puntos: number | null; puntaje: string | null;
};
type Visita = { prospecto_id: number; resultado: string; venta_total: number; venta_origen?: string | null; venta_referencia?: string | null; notas: string | null };
type VentaRuta = { origen: string; referencia: string; cliente: string; total: number; fecha: string; costo_mercaderia: number | null; utilidad_bruta: number | null };
type Ruta = { id: number; nombre: string; estado: string; prospectos_ids: number[]; orden_ids?: number[]; costo_estimado: number; costo_real?: number; gasto_combustible?: number; gasto_alojamiento?: number; gasto_comidas?: number; gasto_peajes?: number; gasto_otros?: number; km_reales?: number; creado_en: string; visitas?: Visita[] };

export default function RutasComercialesPage() {
  const [prospectos, setProspectos] = useState<Prospecto[]>([]);
  const [rutas, setRutas] = useState<Ruta[]>([]);
  const [ventasDisponibles, setVentasDisponibles] = useState<VentaRuta[]>([]);
  const [seleccion, setSeleccion] = useState<number[]>([]);
  const [zona, setZona] = useState("");
  const [origen, setOrigen] = useState("Gualeguay, Entre Ríos");
  const [nombre, setNombre] = useState("Gira comercial");
  const [fechaInicio, setFechaInicio] = useState("");
  const [fechaFin, setFechaFin] = useState("");
  const [costo, setCosto] = useState("0");
  const [notas, setNotas] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState("");

  async function cargar() {
    setCargando(true);
    try {
      const [p, r, v] = await Promise.all([
        fetch("/api/rutas-comerciales").then(x => x.ok ? x.json() : []),
        fetch("/api/rutas-comerciales?mode=rutas").then(x => x.ok ? x.json() : []),
        fetch("/api/rutas-comerciales?mode=ventas").then(x => x.ok ? x.json() : []),
      ]);
      setProspectos(Array.isArray(p) ? p : []);
      setRutas(Array.isArray(r) ? r : []);
      setVentasDisponibles(Array.isArray(v) ? v : []);
    } catch { setMensaje("No se pudieron cargar los prospectos. Revisá la conexión."); }
    finally { setCargando(false); }
  }
  useEffect(() => { cargar(); }, []);

  const visibles = useMemo(() => prospectos.filter(p => {
    const q = busqueda.toLowerCase();
    return (!zona || (p.provincia || "").toLowerCase().includes(zona.toLowerCase()))
      && (!q || [p.nombre, p.rubro, p.direccion, p.provincia].some(v => (v || "").toLowerCase().includes(q)));
  }), [prospectos, zona, busqueda]);
  const elegidos = useMemo(() => seleccion.map(id => prospectos.find(p => p.id === id)).filter(Boolean) as Prospecto[], [seleccion, prospectos]);

  function toggle(id: number) {
    setSeleccion(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }
  function mapaUrl(ids: number[]) {
    const paradas = ids.map(id => prospectos.find(p => p.id === id)).filter(Boolean) as Prospecto[];
    if (!paradas.length) return "";
    const destino = (p: Prospecto) => `${p.lat},${p.lon}`;
    const base = "https://www.google.com/maps/dir/?api=1";
    const origin = encodeURIComponent(origen || destino(paradas[0]));
    const destination = encodeURIComponent(destino(paradas[paradas.length - 1]));
    const waypoints = paradas.slice(0, -1).map(destino).join("|");
    return `${base}&origin=${origin}&destination=${destination}&travelmode=driving${waypoints ? `&waypoints=${encodeURIComponent(waypoints)}` : ""}`;
  }
  function distancia(a: Prospecto, b: Prospecto) {
    const rad = (n: number) => n * Math.PI / 180;
    const dLat = rad(b.lat-a.lat), dLon = rad(b.lon-a.lon);
    const h = Math.sin(dLat/2)**2 + Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLon/2)**2;
    return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1-h));
  }
  function optimizarOrden(ids: number[]) {
    const puntos = ids.map(id => prospectos.find(p => p.id === id)).filter(Boolean) as Prospecto[];
    if (puntos.length < 3) return ids;
    const pendientes = puntos.slice(1);
    const ruta = [puntos[0]];
    while (pendientes.length) {
      const actual = ruta[ruta.length-1];
      let mejor = 0;
      for (let i=1;i<pendientes.length;i++) if (distancia(actual,pendientes[i]) < distancia(actual,pendientes[mejor])) mejor=i;
      ruta.push(pendientes.splice(mejor,1)[0]);
    }
    let cambio = true, vueltas = 0;
    while (cambio && vueltas++ < 20) {
      cambio = false;
      for (let i=1;i<ruta.length-2;i++) for (let j=i+1;j<ruta.length-1;j++) {
        const antes = distancia(ruta[i-1],ruta[i]) + distancia(ruta[j],ruta[j+1]);
        const despues = distancia(ruta[i-1],ruta[j]) + distancia(ruta[i],ruta[j+1]);
        if (despues + 0.01 < antes) { const tramo=ruta.slice(i,j+1).reverse(); ruta.splice(i,tramo.length,...tramo); cambio=true; }
      }
    }
    return ruta.map(p=>p.id);
  }
  async function aplicarOrden(rutaId: number, ids: number[]) {
    const orden = optimizarOrden(ids);
    const res = await fetch("/api/rutas-comerciales", { method:"PATCH", headers:{"Content-Type":"application/json"}, body:JSON.stringify({id:rutaId,orden_ids:orden}) });
    const data = await res.json();
    if (!res.ok) { setMensaje(data.error || "No se pudo guardar el orden."); return; }
    setMensaje("Orden guardado. Es una aproximación geográfica; Google Maps calcula el recorrido vial.");
    await cargar();
  }
  async function guardarGastos(rutaId: number) {
    const leer = (campo: string) => Number((document.getElementById(`${campo}-${rutaId}`) as HTMLInputElement)?.value || 0);
    const gastos = { gasto_combustible: leer("combustible"), gasto_alojamiento: leer("alojamiento"), gasto_comidas: leer("comidas"), gasto_peajes: leer("peajes"), gasto_otros: leer("otros"), km_reales: leer("km-real") };
    try {
      const res = await fetch("/api/rutas-comerciales", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: rutaId, ...gastos }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudieron guardar los gastos reales.");
      setMensaje("Desglose de gastos y kilómetros actualizado.");
      await cargar();
    } catch (e: any) { setMensaje(e.message || "Error al guardar gastos."); }
  }

  async function registrarVisita(rutaId: number, prospectoId: number, resultado: string, ventaTotal: number, notas: string, ventaOrigen: string | null, ventaReferencia: string | null) {
    try {
      const res = await fetch("/api/rutas-comerciales", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ruta_id: rutaId, prospecto_id: prospectoId, resultado, venta_total: ventaTotal, notas, venta_origen: ventaOrigen, venta_referencia: ventaReferencia }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo guardar la visita.");
      setMensaje("Resultado de visita guardado.");
      await cargar();
    } catch (e: any) { setMensaje(e.message || "Error al guardar la visita."); }
  }

  async function guardar() {
    if (!nombre.trim() || !seleccion.length) { setMensaje("Ingresá un nombre y seleccioná al menos un prospecto."); return; }
    setGuardando(true); setMensaje("");
    try {
      const res = await fetch("/api/rutas-comerciales", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        nombre, origen, fecha_inicio: fechaInicio || null, fecha_fin: fechaFin || null,
        prospectos_ids: seleccion, orden_ids: seleccion, costo_estimado: Number(costo) || 0, notas,
      })});
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo guardar el viaje.");
      setMensaje("Viaje guardado. Ya podés abrir el recorrido en Google Maps.");
      await cargar();
    } catch (e: any) { setMensaje(e.message || "Error al guardar el viaje."); }
    finally { setGuardando(false); }
  }

  return <div className="mx-auto max-w-6xl space-y-6 pb-10">
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div><p className="text-xs font-bold uppercase tracking-widest text-indigo-600">CRM · planificación</p><h1 className="mt-1 text-2xl font-bold text-slate-950 sm:text-3xl">Rutas comerciales</h1><p className="mt-1 text-sm text-slate-500">Convertí los prospectos de Captación en visitas organizadas.</p></div>
      <button onClick={cargar} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700"><RefreshCw size={16}/> Actualizar</button>
    </header>

    <section className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-2xl border border-slate-200 bg-white p-4"><Users className="text-indigo-600" size={20}/><p className="mt-3 text-2xl font-bold">{prospectos.length}</p><p className="text-xs text-slate-500">Prospectos con coordenadas</p></div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4"><MapPin className="text-emerald-600" size={20}/><p className="mt-3 text-2xl font-bold">{seleccion.length}</p><p className="text-xs text-slate-500">Paradas seleccionadas</p></div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4"><Route className="text-amber-600" size={20}/><p className="mt-3 text-2xl font-bold">{rutas.length}</p><p className="text-xs text-slate-500">Viajes guardados</p></div>
    </section>

    <section className="grid gap-5 lg:grid-cols-[1.15fr_.85fr]">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2"><div><h2 className="font-bold text-slate-900">1. Elegí a quién visitar</h2><p className="text-xs text-slate-500">Solo aparecen prospectos que tienen ubicación geográfica.</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{visibles.length} resultados</span></div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <input value={zona} onChange={e=>setZona(e.target.value)} placeholder="Filtrar por zona / provincia" className="min-w-0 rounded-xl border border-slate-200 px-3 py-2.5 text-sm"/>
          <div className="relative"><Search size={16} className="absolute left-3 top-3 text-slate-400"/><input value={busqueda} onChange={e=>setBusqueda(e.target.value)} placeholder="Buscar nombre o rubro" className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm"/></div>
        </div>
        <div className="mt-3 flex gap-2"><button onClick={()=>setSeleccion(prev=>[...new Set([...prev,...visibles.map(p=>p.id)])])} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold">Seleccionar visibles</button><button onClick={()=>setSeleccion([])} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold">Limpiar</button></div>
        <div className="mt-3 max-h-[520px] space-y-2 overflow-y-auto">
          {cargando ? <p className="py-8 text-center text-sm text-slate-500">Cargando prospectos...</p> : visibles.length ? visibles.map(p=><label key={p.id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${seleccion.includes(p.id) ? "border-indigo-300 bg-indigo-50" : "border-slate-100 hover:border-slate-300"}`}>
            <input type="checkbox" checked={seleccion.includes(p.id)} onChange={()=>toggle(p.id)} className="mt-1 h-4 w-4 accent-indigo-600"/>
            <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">{p.nombre}{p.puntaje && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">{p.puntaje}</span>}</span><span className="mt-0.5 block text-xs text-slate-500">{[p.rubro,p.direccion,p.provincia].filter(Boolean).join(" · ")}</span>{p.telefono && <span className="mt-1 block text-xs text-slate-600">{p.telefono}</span>}</span>
          </label>) : <p className="py-8 text-center text-sm text-slate-500">No hay prospectos geolocalizados para este filtro. Completá coordenadas desde Captación o probá otra zona.</p>}
        </div>
      </div>

      <div className="space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="font-bold text-slate-900">2. Prepará el viaje</h2>
          <div className="mt-4 space-y-3">
            <label className="block text-xs font-semibold text-slate-600">Nombre del viaje<input value={nombre} onChange={e=>setNombre(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"/></label>
            <label className="block text-xs font-semibold text-slate-600">Punto de partida<input value={origen} onChange={e=>setOrigen(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"/></label>
            <div className="grid grid-cols-2 gap-2"><label className="text-xs font-semibold text-slate-600">Desde<input type="date" value={fechaInicio} onChange={e=>setFechaInicio(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-2 py-2.5 text-sm"/></label><label className="text-xs font-semibold text-slate-600">Hasta<input type="date" value={fechaFin} onChange={e=>setFechaFin(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-2 py-2.5 text-sm"/></label></div>
            <label className="block text-xs font-semibold text-slate-600"><span className="inline-flex items-center gap-1"><Fuel size={14}/> Costo estimado del viaje (ARS)</span><input type="number" min="0" value={costo} onChange={e=>setCosto(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"/></label>
            <label className="block text-xs font-semibold text-slate-600">Notas<textarea value={notas} onChange={e=>setNotas(e.target.value)} rows={2} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"/></label>
          </div>
          <div className="mt-4 rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Paradas seleccionadas</p><p className="mt-1 text-2xl font-bold text-slate-900">{seleccion.length}</p><p className="text-xs text-slate-500">Ordená las paradas por cercanía antes de guardar. La distancia es geográfica, no vial.</p><button type="button" onClick={()=>setSeleccion(optimizarOrden(seleccion))} className="mt-2 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-700">Optimizar orden de paradas</button></div>
          <button disabled={guardando || !seleccion.length} onClick={guardar} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"><Save size={16}/>{guardando ? "Guardando..." : "Guardar viaje"}</button>
          {seleccion.length>0 && <a href={mapaUrl(seleccion)} target="_blank" rel="noreferrer" className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700"><ExternalLink size={16}/> Abrir recorrido en Google Maps</a>}
          {mensaje && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{mensaje}</p>}
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"><h2 className="font-bold text-slate-900">Viajes guardados</h2><div className="mt-3 space-y-3">{rutas.length ? rutas.map(r=>{
          const visitas = Array.isArray(r.visitas) ? r.visitas : [];
          const ventas = visitas.reduce((sum,v)=>sum+(Number(v.venta_total)||0),0);
          const completadas = visitas.filter(v=>v.resultado!=="pendiente").length;
          const ventasVinculadas = visitas.map(v => ({ visita: v, venta: ventasDisponibles.find(x => x.origen === v.venta_origen && x.referencia === v.venta_referencia) })).filter(x => x.visita.venta_origen && x.visita.venta_referencia);
          const utilidadConocida = ventasVinculadas.reduce((sum, x) => sum + (x.venta?.utilidad_bruta ?? 0), 0);
          const hayVentasSinCosto = visitas.some(v => Number(v.venta_total) > 0 && (!v.venta_origen || !v.venta_referencia)) || ventasVinculadas.some(x => x.venta?.utilidad_bruta == null);
          const costoViaje = Number(r.costo_real) || 0;
          const resultadoParcial = utilidadConocida - costoViaje;
          return <div key={r.id} className="rounded-xl border border-slate-100 p-3">
            <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">{r.nombre}</p><span className="text-[10px] uppercase text-slate-500">{r.estado}</span></div>
            <p className="mt-1 text-xs text-slate-500">{Array.isArray(r.prospectos_ids) ? r.prospectos_ids.length : 0} paradas · Costo estimado {new Intl.NumberFormat("es-AR",{style:"currency",currency:"ARS",maximumFractionDigits:0}).format(Number(r.costo_estimado)||0)}</p>
            <div className="mt-2 grid grid-cols-2 sm:grid-cols-5 gap-2 rounded-lg bg-slate-50 p-2 text-center">
              <div><p className="text-sm font-bold">{completadas}/{r.prospectos_ids?.length||0}</p><p className="text-[10px] text-slate-500">Visitados</p></div>
              <div><p className="text-sm font-bold">{new Intl.NumberFormat("es-AR",{notation:"compact",maximumFractionDigits:1}).format(ventas)}</p><p className="text-[10px] text-slate-500">Ventas ARS</p></div>
              <div><p className="text-sm font-bold">{visitas.filter(v=>v.resultado==="interesado"||v.resultado==="volver").length}</p><p className="text-[10px] text-slate-500">Seguimientos</p></div>
              <div><p className="text-sm font-bold">{new Intl.NumberFormat("es-AR",{notation:"compact",maximumFractionDigits:1}).format(utilidadConocida)}</p><p className="text-[10px] text-slate-500">Utilidad bruta conocida</p></div>
              <div><p className="text-sm font-bold">{ventasVinculadas.length || hayVentasSinCosto ? new Intl.NumberFormat("es-AR",{notation:"compact",maximumFractionDigits:1}).format(resultadoParcial) : "—"}</p><p className="text-[10px] text-slate-500">Resultado parcial tras gastos{hayVentasSinCosto ? " · incompleto" : ""}</p></div>
            </div>
            <div className="mt-3 rounded-lg border border-slate-100 p-2">
              <p className="text-xs font-semibold">Desglose de gastos reales (ARS)</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <input id={`combustible-${r.id}`} type="number" min="0" defaultValue={r.gasto_combustible || 0} placeholder="Combustible" aria-label="Combustible" className="min-w-0 rounded-lg border border-slate-200 px-2 py-2 text-xs"/>
                <input id={`alojamiento-${r.id}`} type="number" min="0" defaultValue={r.gasto_alojamiento || 0} placeholder="Alojamiento" aria-label="Alojamiento" className="min-w-0 rounded-lg border border-slate-200 px-2 py-2 text-xs"/>
                <input id={`comidas-${r.id}`} type="number" min="0" defaultValue={r.gasto_comidas || 0} placeholder="Comidas" aria-label="Comidas" className="min-w-0 rounded-lg border border-slate-200 px-2 py-2 text-xs"/>
                <input id={`peajes-${r.id}`} type="number" min="0" defaultValue={r.gasto_peajes || 0} placeholder="Peajes" aria-label="Peajes" className="min-w-0 rounded-lg border border-slate-200 px-2 py-2 text-xs"/>
                <input id={`otros-${r.id}`} type="number" min="0" defaultValue={r.gasto_otros || 0} placeholder="Otros" aria-label="Otros gastos" className="min-w-0 rounded-lg border border-slate-200 px-2 py-2 text-xs"/>
                <input id={`km-real-${r.id}`} type="number" min="0" step="0.1" defaultValue={r.km_reales || 0} placeholder="Km reales" aria-label="Kilómetros reales" className="min-w-0 rounded-lg border border-slate-200 px-2 py-2 text-xs"/>
              </div>
              <p className="mt-2 text-xs text-slate-500">El costo real total se calcula sumando las cinco categorías.</p>
              <button onClick={()=>guardarGastos(r.id)} className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold">Guardar gastos y kilómetros</button>
            </div>
            <div className="mt-3 space-y-2">
              {(r.orden_ids || r.prospectos_ids || []).map((id:number)=>{
                const p=prospectos.find(x=>x.id===id);
                const v=visitas.find(x=>x.prospecto_id===id);
                return <div key={id} className="rounded-lg border border-slate-100 p-2">
                  <p className="text-xs font-semibold">{p?.nombre || `Prospecto #${id}`}</p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <select defaultValue={v?.resultado || "pendiente"} id={`resultado-${r.id}-${id}`} className="min-w-0 rounded-lg border border-slate-200 px-2 py-2 text-xs">
                      <option value="pendiente">Pendiente</option><option value="visitado">Visitado</option><option value="interesado">Interesado</option><option value="venta">Venta</option><option value="volver">Volver</option><option value="no_interesa">No interesa</option>
                    </select>
                    <input type="number" min="0" defaultValue={v?.venta_total || 0} id={`venta-${r.id}-${id}`} placeholder="Venta ARS" className="min-w-0 rounded-lg border border-slate-200 px-2 py-2 text-xs"/>
                  </div>
                  <select defaultValue={v?.venta_origen && v?.venta_referencia ? `${v.venta_origen}:${v.venta_referencia}` : ""} id={`venta-ref-${r.id}-${id}`} className="mt-2 w-full rounded-lg border border-slate-200 px-2 py-2 text-xs">
                    <option value="">Sin vincular venta (usar importe manual)</option>
                    {ventasDisponibles.map(s=><option key={`${s.origen}:${s.referencia}`} value={`${s.origen}:${s.referencia}`}>{s.fecha} · {s.cliente} · ${Math.round(s.total).toLocaleString("es-AR")} · {s.origen==="pedido"?"Pedido web":"Venta registrada"}</option>)}
                  </select>
                  <div className="mt-2 flex gap-2">
                    <input defaultValue={v?.notas || ""} id={`nota-${r.id}-${id}`} placeholder="Nota / próximo paso" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-2 text-xs"/>
                    <button onClick={()=>{
                      const resultado=(document.getElementById(`resultado-${r.id}-${id}`) as HTMLSelectElement)?.value || "pendiente";
                      const venta=Number((document.getElementById(`venta-${r.id}-${id}`) as HTMLInputElement)?.value || 0);
                      const nota=(document.getElementById(`nota-${r.id}-${id}`) as HTMLInputElement)?.value || "";
                      const ref=(document.getElementById(`venta-ref-${r.id}-${id}`) as HTMLSelectElement)?.value || "";
                      const [origenVenta,referenciaVenta]=ref ? ref.split(":") : [null,null];
                      const ventaSeleccionada=ventasDisponibles.find(s=>s.origen===origenVenta && s.referencia===referenciaVenta);
                      registrarVisita(r.id,id,resultado,ventaSeleccionada?.total ?? venta,nota,origenVenta,referenciaVenta);
                    }} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white">Guardar</button>
                  </div>
                </div>;
              })}
            </div>
          </div>;
        }) : <p className="text-xs text-slate-500">Todavía no guardaste viajes.</p>}</div></div>
      </div>
    </section>
  </div>;
}
