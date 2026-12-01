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
  if (mode === "rutas") {
    const rows = await (prisma as any).$queryRawUnsafe(
      `SELECT id, nombre, fecha_inicio, fecha_fin, origen, estado, prospectos_ids,
              orden_ids, km_estimados, costo_estimado, notas, creado_en
       FROM rutas_comerciales ORDER BY creado_en DESC LIMIT 50`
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
  const ids = Array.isArray(body.prospectos_ids)
    ? [...new Set(body.prospectos_ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0))]
    : [];
  if (!nombre) return NextResponse.json({ error: "El viaje necesita un nombre." }, { status: 400 });
  if (!ids.length) return NextResponse.json({ error: "Seleccioná al menos un prospecto geolocalizado." }, { status: 400 });
  if (ids.length > 250) return NextResponse.json({ error: "Una ruta admite hasta 250 paradas." }, { status: 400 });
  const orden = Array.isArray(body.orden_ids)
    ? body.orden_ids.map(Number).filter((n: number) => ids.includes(n))
    : ids;
  const rows = await (prisma as any).$queryRawUnsafe(
    `INSERT INTO rutas_comerciales
      (nombre, fecha_inicio, fecha_fin, origen, prospectos_ids, orden_ids, km_estimados, costo_estimado, notas)
     VALUES ($1,$2::date,$3::date,$4,$5::jsonb,$6::jsonb,$7,$8,$9)
     RETURNING id, nombre, fecha_inicio, fecha_fin, origen, prospectos_ids, orden_ids, costo_estimado, notas, creado_en`,
    nombre,
    body.fecha_inicio || null,
    body.fecha_fin || null,
    String(body.origen || "").trim().slice(0, 180) || null,
    JSON.stringify(ids),
    JSON.stringify(orden.length ? orden : ids),
    Number.isFinite(Number(body.km_estimados)) ? Number(body.km_estimados) : null,
    Math.max(0, Number(body.costo_estimado) || 0),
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
  if (!Number.isInteger(id) || !estado) return NextResponse.json({ error: "Ruta o estado inválido." }, { status: 400 });
  await (prisma as any).$executeRawUnsafe(
    "UPDATE rutas_comerciales SET estado=$1, actualizado_en=NOW() WHERE id=$2", estado, id
  );
  return NextResponse.json({ ok: true });
}
