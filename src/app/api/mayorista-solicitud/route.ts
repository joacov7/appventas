export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";

const SEGMENTOS = new Set(["comercio_revendedor", "comprador_particular", "emprendedor_reventa"]);
const clean = (value: unknown, max = 500) => typeof value === "string" ? value.trim().slice(0, max) : "";

export async function POST(req: NextRequest) {
  try {
    const payload = await req.json();
    if (clean(payload.website_trap, 200)) return NextResponse.json({ ok: true });
    const nombre = clean(payload.nombre, 120);
    const empresa = clean(payload.empresa, 160);
    const telefono = clean(payload.telefono, 40);
    const email = clean(payload.email, 180).toLowerCase();
    const mensaje = clean(payload.mensaje, 1500);
    const segmento = clean(payload.segmento, 40);
    const intereses = clean(payload.intereses, 300);
    const provincia = clean(payload.provincia, 100);
    const origen = clean(payload.origen, 80) || "landing_materos";
    const consentimiento = payload.consentimiento_contacto === true;

    if (!nombre || (!telefono && !email)) {
      return NextResponse.json({ error: "Indicá tu nombre y al menos un medio de contacto." }, { status: 400 });
    }
    if (!SEGMENTOS.has(segmento)) {
      return NextResponse.json({ error: "Seleccioná qué tipo de cliente sos." }, { status: 400 });
    }
    if (!consentimiento) {
      return NextResponse.json({ error: "Necesitamos tu autorización para responder tu consulta." }, { status: 400 });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: "El email no parece válido." }, { status: 400 });
    }

    await ensureSchema("captacion");

    // ensureSchema conserva compatibilidad con ámbitos históricos que toleran
    // DDL preexistente. Antes de escribir, verificamos explícitamente que las
    // columnas críticas de esta landing estén disponibles en la base activa.
    const columnasRequeridas = [
      ["mayorista_solicitudes", "segmento"],
      ["mayorista_solicitudes", "intereses"],
      ["mayorista_solicitudes", "provincia"],
      ["mayorista_solicitudes", "origen"],
      ["mayorista_solicitudes", "consentimiento_contacto"],
      ["prospectos", "tipo_cliente"],
      ["prospectos", "perfil_id"],
      ["prospectos", "segmento"],
      ["prospectos", "origen"],
      ["prospectos", "evidencia"],
    ];
    const columnasDisponibles: any[] = await (prisma as any).$queryRawUnsafe(
      `SELECT table_name, column_name
       FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND (table_name, column_name) IN (${columnasRequeridas.map((_, i) => `(${i * 2 + 1}, ${i * 2 + 2})`).join(", ")})`,
      ...columnasRequeridas.flat()
    );
    if (columnasDisponibles.length !== columnasRequeridas.length) {
      throw new Error("El esquema de captación no quedó actualizado; faltan columnas requeridas.");
    }

    const columnasContacto: any[] = await (prisma as any).$queryRawUnsafe(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'mayorista_solicitudes'
         AND column_name IN ('telefono', 'email')
         AND is_nullable = 'YES'`
    );
    if (columnasContacto.length !== 2) {
      throw new Error("El esquema de captación requiere permitir solicitudes con un solo medio de contacto.");
    }

    // Una única sentencia PostgreSQL mantiene la solicitud y el prospecto
    // sincronizados: si falla cualquiera de los dos INSERT, no queda un lead huérfano.
    const rows: any[] = await (prisma as any).$queryRawUnsafe(
      `WITH solicitud AS (
        INSERT INTO mayorista_solicitudes
          (nombre, empresa, telefono, email, mensaje, segmento, intereses, provincia, origen, consentimiento_contacto)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        RETURNING id
      ),
      prospecto AS (
        INSERT INTO prospectos
          (nombre, rubro, telefono, email, provincia, notas, osm_id, estado, tipo_cliente, perfil_id, segmento, origen, evidencia)
        SELECT $11,$12,$13,$14,$15,$16,$17,'nuevo',$18,'mates-regionales',$19,$20,$21::jsonb
        FROM solicitud
        RETURNING id
      )
      SELECT solicitud.id FROM solicitud INNER JOIN prospecto ON TRUE`,
      nombre, empresa || null, telefono || null, email || null, mensaje || null,
      segmento, intereses || null, provincia || null, origen, consentimiento,
      nombre, empresa || segmento, telefono || null, email || null, provincia || null,
      mensaje || intereses || null, "web-lead/" + randomUUID(),
      segmento === "comprador_particular" ? "particular" : "revendedor",
      segmento, origen,
      JSON.stringify({ intereses, consentimiento_contacto: true })
    );

    const id = Number(rows[0]?.id);
    if (!id) throw new Error("No se pudo confirmar el registro del prospecto.");
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "No pudimos registrar la solicitud. Intentá nuevamente." }, { status: 500 });
  }
}
