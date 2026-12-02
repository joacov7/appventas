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
    const rows: any[] = await (prisma as any).$queryRawUnsafe(
      "INSERT INTO mayorista_solicitudes (nombre, empresa, telefono, email, mensaje, segmento, intereses, provincia, origen, consentimiento_contacto) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id",
      nombre, empresa || null, telefono || null, email || null, mensaje || null,
      segmento, intereses || null, provincia || null, origen, consentimiento
    );

    const id = Number(rows[0]?.id);
    if (id) {
      const tipoCliente = segmento === "comprador_particular" ? "particular" : "revendedor";
      await (prisma as any).$executeRawUnsafe(
        "INSERT INTO prospectos (nombre, rubro, telefono, email, provincia, notas, osm_id, estado, tipo_cliente, perfil_id, segmento, origen, evidencia) VALUES ($1,$2,$3,$4,$5,$6,$7,'nuevo',$8,'mates-regionales',$9,$10,$11::jsonb)",
        nombre, empresa || segmento, telefono || null, email || null, provincia || null,
        mensaje || intereses || null, "web-lead/" + id + "/" + randomUUID(),
        tipoCliente, segmento, origen,
        JSON.stringify({ solicitud_id: id, intereses, consentimiento_contacto: true })
      );
    }
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "No pudimos registrar la solicitud. Intentá nuevamente." }, { status: 500 });
  }
}
