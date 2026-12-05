export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";

/**
 * Bloqueo preventivo: este endpoint histórico copiaba el precio mayorista
 * sobre product_variants.price, compartido por ambos canales.
 * No debe ejecutarse hasta completar precios independientes por canal.
 */
export async function POST() {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  }

  return NextResponse.json({
    error: "Operación pausada por seguridad: los precios minorista y mayorista todavía comparten el campo legacy. No se modificó ningún precio.",
    code: "CHANNEL_PRICING_MIGRATION_REQUIRED",
  }, { status: 409 });
}
