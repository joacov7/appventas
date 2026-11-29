export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { listarInteracciones, registrarInteraccion } from "@/lib/services/prospectos.service";

// Historial de interacciones de un prospecto.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  const { id } = await params;
  const prospectoId = Number(id);
  if (!Number.isSafeInteger(prospectoId) || prospectoId <= 0) {
    return NextResponse.json({ error: "ID de prospecto inválido" }, { status: 400 });
  }
  return NextResponse.json(await listarInteracciones(prospectoId));
}

// Registra un contacto, seguimiento, nota o cambio de estado en el historial.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  const { id } = await params;
  const prospectoId = Number(id);
  if (!Number.isSafeInteger(prospectoId) || prospectoId <= 0) {
    return NextResponse.json({ error: "ID de prospecto inválido" }, { status: 400 });
  }

  let payload: any;
  try { payload = await req.json(); }
  catch { return NextResponse.json({ error: "JSON inválido" }, { status: 400 }); }

  const tipo = String(payload?.tipo ?? "");
  const canal = payload?.canal == null ? undefined : String(payload.canal).slice(0, 40);
  const detalle = payload?.detalle == null ? undefined : String(payload.detalle).slice(0, 600);
  if (!["contacto", "seguimiento", "estado", "abordaje", "nota"].includes(tipo)) {
    return NextResponse.json({ error: "tipo de interacción inválido" }, { status: 400 });
  }

  const ok = await registrarInteraccion(prospectoId, { tipo, canal, detalle });
  if (!ok) return NextResponse.json({ error: "No se pudo registrar la interacción o el prospecto no existe" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
