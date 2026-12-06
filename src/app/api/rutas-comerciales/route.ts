import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";

export const dynamic = "force-dynamic";

async function ready() {
  await ensureSchema("captacion");
  await ensureSchema("rutas_comerciales");
}

export async function GET(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  await ready();
  const mode = req.nextUrl.searchParams.get("mode") || "prospectos";
  if (mode === "geocode") {
    const q = (req.nextUrl.searchParams.get("q") || "").trim().slice(0, 180);
    if (!q) return NextResponse.json({ error: "Indicá el punto de partida." }, { status: 400 });
    try {
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1&addressdetails=0`;
      const r = await fetch(url, { headers: { "User-Agent": "RegionalesPorMayor/1.0 (rutas comerciales)" }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) return NextResponse.json({ error: "No se pudo geocodificar el punto de partida." }, { status: 502 });
      const arr = await r.json();
      const hit = Array.isArray(arr) ? arr[0] : null;
      const lat = Number(hit?.lat), lon = Number(hit?.lon);
      if (!hit || !Number.isFinite(lat) || !Number.isFinite(lon)) {
        return NextResponse.json({ error: "No se encontró ese lugar. Probá con 'Ciudad, Provincia'." }, { status: 404 });
      }
      return NextResponse.json({ lat, lon, nombre: String(hit.display_name || q) });
    } catch {
      return NextResponse.json({ error: "No se pudo geocodificar el punto de partida." }, { status: 502 });
    }
  }
  if (mode === "ventas") {
    await ensureSchema("ventas_registradas");
    await ensureSchema("pricing");
    const manuales = await (prisma as any).$queryRawUnsafe(
      `SELECT 'registrada'::text AS origen, v.id::text AS referencia,
              COALESCE(v.cliente_nombre, 'Venta #' || v.id::text) AS cliente,
              v.total::float AS total, v.fecha::text AS fecha,
              NULL::float AS costo_mercaderia, NULL::float AS utilidad_bruta
       FROM ventas v
       ORDER BY v.fecha DESC, v.id DESC LIMIT 200`
    );
    const pedidos = await (prisma as any).$queryRawUnsafe(
      `SELECT 'pedido'::text AS origen, o.id::text AS referencia,
              COALESCE(u.name, u.email, o."guestEmail", 'Pedido ' || o.id) AS cliente,
              o.total::float AS total, o."createdAt"::date::text AS fecha,
              CASE WHEN COUNT(oi.id) = COUNT(pp.costo)
                   THEN COALESCE(SUM(oi.quantity * pp.costo),0)::float ELSE NULL END AS costo_mercaderia,
              CASE WHEN COUNT(oi.id) = COUNT(pp.costo)
                   THEN (o.subtotal - COALESCE(SUM(oi.quantity * pp.costo),0))::float ELSE NULL END AS utilidad_bruta
       FROM orders o
       LEFT JOIN users u ON u.id=o."userId"
       LEFT JOIN order_items oi ON oi."orderId"=o.id
       LEFT JOIN product_pricing pp ON pp.product_id=oi."productId"
       WHERE o.status IN ('PROCESSING','SHIPPED','DELIVERED')
       GROUP BY o.id, u.name, u.email
       ORDER BY o."createdAt" DESC LIMIT 200`
    );
    return NextResponse.json([...manuales, ...pedidos].sort((a:any,b:any) => String(b.fecha).localeCompare(String(a.fecha))));
  }
  if (mode === "rutas") {
    const rows = await (prisma as any).$queryRawUnsafe(
      `SELECT r.id, r.nombre, r.fecha_inicio, r.fecha_fin, r.origen, r.estado, r.prospectos_ids,
              r.orden_ids, r.km_estimados, r.km_reales, r.costo_estimado, r.costo_real,
              r.gasto_combustible, r.gasto_alojamiento, r.gasto_comidas, r.gasto_peajes, r.gasto_otros, r.notas, r.creado_en,
              COALESCE(json_agg(json_build_object(
                'prospecto_id', v.prospecto_id, 'orden', v.orden, 'resultado', v.resultado,
                'venta_total', v.venta_total, 'venta_origen', v.venta_origen, 'venta_referencia', v.venta_referencia, 'notas', v.notas, 'visitado_en', v.visitado_en
              ) ORDER BY v.orden) FILTER (WHERE v.id IS NOT NULL), '[]'::json) AS visitas
       FROM rutas_comerciales r
       LEFT JOIN rutas_comerciales_visitas v ON v.ruta_id = r.id
       GROUP BY r.id
       ORDER BY r.creado_en DESC LIMIT 50`
    );
    return NextResponse.json(rows);
  }
  const perfilId = req.nextUrl.searchParams.get("perfil_id");
  const zona = req.nextUrl.searchParams.get("zona");
  const params: any[] = [];
  const conditions = ["lat IS NOT NULL", "lon IS NOT NULL", "estado <> 'descartado'"];
  if (perfilId) { params.push(perfilId); conditions.push(`perfil_id = $${params.length}`); }
  if (zona) { params.push(`%${zona}%`); conditions.push(`provincia ILIKE $${params.length}`); }
  const rows = await (prisma as any).$queryRawUnsafe(
    `SELECT id, nombre, rubro, direccion, telefono, provincia, lat, lon,
            estado, puntos, puntaje, perfil_id
     FROM prospectos WHERE ${conditions.join(" AND ")}
     ORDER BY puntos DESC NULLS LAST, nombre ASC LIMIT 1000`,
    ...params
  );
  return NextResponse.json(rows);
}

export async function POST(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  await ready();
  const body = await req.json();
  const nombre = String(body.nombre || "").trim().slice(0, 120);
  const ids: number[] = Array.from(new Set(
    (Array.isArray(body.prospectos_ids) ? body.prospectos_ids as unknown[] : [])
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0)
  ));
  const validarFecha = (value: unknown): string | null | undefined => {
    if (value == null || value === "") return null;
    const fecha = String(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return undefined;
    const parsed = new Date(`${fecha}T00:00:00Z`);
    return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== fecha ? undefined : fecha;
  };
  const fechaInicio = validarFecha(body.fecha_inicio);
  const fechaFin = validarFecha(body.fecha_fin);
  const costoEstimado = Number(body.costo_estimado ?? 0);
  const kmEstimados = body.km_estimados == null || body.km_estimados === "" ? null : Number(body.km_estimados);
  if (!nombre) return NextResponse.json({ error: "El viaje necesita un nombre." }, { status: 400 });
  if (!ids.length) return NextResponse.json({ error: "Seleccioná al menos un prospecto geolocalizado." }, { status: 400 });
  if (ids.length > 250) return NextResponse.json({ error: "Una ruta admite hasta 250 paradas." }, { status: 400 });
  if (fechaInicio === undefined || fechaFin === undefined || (fechaInicio && fechaFin && fechaFin < fechaInicio)) {
    return NextResponse.json({ error: "Las fechas del viaje no son válidas: revisá el período desde/hasta." }, { status: 400 });
  }
  if (!Number.isFinite(costoEstimado) || costoEstimado < 0 || (kmEstimados !== null && (!Number.isFinite(kmEstimados) || kmEstimados < 0))) {
    return NextResponse.json({ error: "El costo y los kilómetros estimados deben ser números válidos y no negativos." }, { status: 400 });
  }
  const validos = await (prisma as any).$queryRawUnsafe(
    "SELECT id FROM prospectos WHERE id = ANY($1::int[]) AND lat IS NOT NULL AND lon IS NOT NULL",
    ids
  );
  if (validos.length !== ids.length) return NextResponse.json({ error: "Hay prospectos inexistentes o sin coordenadas. Actualizá la selección." }, { status: 400 });
  const orden = Array.isArray(body.orden_ids)
    ? Array.from(new Set((body.orden_ids as unknown[]).map((value) => Number(value)).filter((value) => Number.isInteger(value) && ids.includes(value))))
    : ids;
  if (orden.length !== ids.length) {
    return NextResponse.json({ error: "El orden de paradas debe incluir cada prospecto una sola vez." }, { status: 400 });
  }
  const rows = await (prisma as any).$queryRawUnsafe(
    `INSERT INTO rutas_comerciales
      (nombre, fecha_inicio, fecha_fin, origen, prospectos_ids, orden_ids, km_estimados, costo_estimado, notas)
     VALUES ($1,$2::date,$3::date,$4,$5::jsonb,$6::jsonb,$7,$8,$9)
     RETURNING id, nombre, fecha_inicio, fecha_fin, origen, prospectos_ids, orden_ids, costo_estimado, notas, creado_en`,
    nombre,
    fechaInicio,
    fechaFin,
    String(body.origen || "").trim().slice(0, 180) || null,
    JSON.stringify(ids),
    JSON.stringify(orden.length ? orden : ids),
    kmEstimados,
    costoEstimado,
    String(body.notas || "").trim().slice(0, 2000) || null
  );
  return NextResponse.json({ ok: true, ruta: rows[0] }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  await ready();
  const body = await req.json();
  const id = Number(body.id);
  const estado = ["borrador", "planificada", "en_curso", "completada", "cancelada"].includes(body.estado) ? body.estado : null;
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Ruta inválida." }, { status: 400 });

  if (Array.isArray(body.orden_ids)) {
    const ids: number[] = Array.from(new Set((body.orden_ids as unknown[]).map((value) => Number(value)).filter((value) => Number.isInteger(value) && value > 0)));
    const rows = await (prisma as any).$queryRawUnsafe("SELECT prospectos_ids FROM rutas_comerciales WHERE id=$1", id);
    if (!rows.length) return NextResponse.json({ error: "Ruta inexistente." }, { status: 404 });
    const permitidos: number[] = ((rows[0].prospectos_ids || []) as unknown[]).map((value) => Number(value));
    if (ids.length !== permitidos.length || ids.some((n: number) => !permitidos.includes(n))) {
      return NextResponse.json({ error: "El orden debe incluir todas las paradas, sin duplicados." }, { status: 400 });
    }
    await (prisma as any).$executeRawUnsafe("UPDATE rutas_comerciales SET orden_ids=$1::jsonb, actualizado_en=NOW() WHERE id=$2", JSON.stringify(ids), id);
    return NextResponse.json({ ok: true, orden_ids: ids });
  }
  if (estado) {
    const result = await (prisma as any).$executeRawUnsafe("UPDATE rutas_comerciales SET estado=$1, actualizado_en=NOW() WHERE id=$2", estado, id);
    return NextResponse.json({ ok: true, actualizadas: result });
  }
  const kmReales = Number(body.km_reales ?? 0);
  const camposGasto = ["gasto_combustible", "gasto_alojamiento", "gasto_comidas", "gasto_peajes", "gasto_otros"] as const;
  const enviaDesglose = camposGasto.some((campo) => Object.prototype.hasOwnProperty.call(body, campo));
  const gastos = camposGasto.map((campo) => Number(body[campo] ?? 0));
  const costoReal = enviaDesglose ? gastos.reduce((sum, valor) => sum + valor, 0) : Number(body.costo_real);
  if (!Number.isFinite(costoReal) || costoReal < 0 || !Number.isFinite(kmReales) || kmReales < 0 || gastos.some((valor) => !Number.isFinite(valor) || valor < 0)) {
    return NextResponse.json({ error: "Ingresá costos y kilómetros reales válidos (sin valores negativos)." }, { status: 400 });
  }
  const result = enviaDesglose
    ? await (prisma as any).$executeRawUnsafe(
        "UPDATE rutas_comerciales SET costo_real=$1, km_reales=$2, gasto_combustible=$3, gasto_alojamiento=$4, gasto_comidas=$5, gasto_peajes=$6, gasto_otros=$7, actualizado_en=NOW() WHERE id=$8",
        costoReal, kmReales, ...gastos, id
      )
    : await (prisma as any).$executeRawUnsafe(
        "UPDATE rutas_comerciales SET costo_real=$1, km_reales=$2, actualizado_en=NOW() WHERE id=$3",
        costoReal, kmReales, id
      );
  return NextResponse.json({ ok: true, actualizadas: result });
}

export async function PUT(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  await ready();
  const body = await req.json();
  const rutaId = Number(body.ruta_id);
  const prospectoId = Number(body.prospecto_id);
  const resultados = ["pendiente", "visitado", "interesado", "venta", "volver", "no_interesa"];
  const resultado = resultados.includes(body.resultado) ? body.resultado : null;
  const ventaOrigen = ["registrada", "pedido"].includes(body.venta_origen) ? body.venta_origen : null;
  const ventaReferencia = body.venta_referencia ? String(body.venta_referencia).slice(0, 120) : null;
  const venta = Number(body.venta_total);
  if (!Number.isInteger(rutaId) || rutaId <= 0 || !Number.isInteger(prospectoId) || prospectoId <= 0 || !resultado || !Number.isFinite(venta) || venta < 0) {
    return NextResponse.json({ error: "Datos de visita inválidos." }, { status: 400 });
  }
  if (ventaReferencia && !ventaOrigen) return NextResponse.json({ error: "Indicá el origen de la venta." }, { status: 400 });
  let ventaValidada = venta;
  if (ventaReferencia) {
    const validaVenta = ventaOrigen === "registrada"
      ? await (prisma as any).$queryRawUnsafe("SELECT total::float AS total FROM ventas WHERE id::text=$1", ventaReferencia)
      : await (prisma as any).$queryRawUnsafe("SELECT total::float AS total FROM orders WHERE id=$1 AND status IN ('PROCESSING','SHIPPED','DELIVERED')", ventaReferencia);
    if (!validaVenta.length) return NextResponse.json({ error: "La venta seleccionada no existe o no está confirmada." }, { status: 400 });
    ventaValidada = Number(validaVenta[0].total);
  }
  if (ventaReferencia) {
    const usada = await (prisma as any).$queryRawUnsafe(
      "SELECT 1 FROM rutas_comerciales_visitas WHERE venta_origen=$1 AND venta_referencia=$2 AND NOT (ruta_id=$3 AND prospecto_id=$4) LIMIT 1",
      ventaOrigen, ventaReferencia, rutaId, prospectoId
    );
    if (usada.length) return NextResponse.json({ error: "Esta venta ya está vinculada a otra visita." }, { status: 409 });
  }
  const existe = await (prisma as any).$queryRawUnsafe(
    "SELECT 1 FROM rutas_comerciales r, jsonb_array_elements_text(r.prospectos_ids) x WHERE r.id=$1 AND x.value=$2 LIMIT 1",
    rutaId, String(prospectoId)
  );
  if (!existe.length) return NextResponse.json({ error: "El prospecto no pertenece a esta ruta." }, { status: 404 });
  const orden = await (prisma as any).$queryRawUnsafe(
    "SELECT COALESCE(array_position(ARRAY(SELECT jsonb_array_elements_text(orden_ids)), $2::text), 0) AS orden FROM rutas_comerciales WHERE id=$1",
    rutaId, String(prospectoId)
  );
  await (prisma as any).$executeRawUnsafe(
    `INSERT INTO rutas_comerciales_visitas (ruta_id, prospecto_id, orden, resultado, venta_total, venta_origen, venta_referencia, notas, visitado_en, actualizado_en)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $4='pendiente' THEN NULL ELSE NOW() END,NOW())
     ON CONFLICT (ruta_id, prospecto_id) DO UPDATE SET
       resultado=EXCLUDED.resultado, venta_total=EXCLUDED.venta_total, venta_origen=EXCLUDED.venta_origen, venta_referencia=EXCLUDED.venta_referencia, notas=EXCLUDED.notas,
       visitado_en=CASE WHEN EXCLUDED.resultado='pendiente' THEN NULL ELSE NOW() END, actualizado_en=NOW()`,
    rutaId, prospectoId, Number(orden[0]?.orden || 0), resultado, ventaValidada, ventaOrigen, ventaReferencia,
    String(body.notas || "").trim().slice(0, 1500) || null
  );
  return NextResponse.json({ ok: true });
}
