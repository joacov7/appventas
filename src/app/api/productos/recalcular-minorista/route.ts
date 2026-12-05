export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";

// Recalcula únicamente el precio minorista almacenado en product_pricing.
// Nunca copia el resultado a product_variants.price: ese campo legacy es
// compartido y modificarlo puede alterar el precio del otro canal.
export async function POST(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  }

  let body: { markup?: unknown; redondeo?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Solicitud inválida" }, { status: 400 });
  }

  const pct = Number(body.markup);
  const step = body.redondeo == null ? 100 : Number(body.redondeo);
  if (!Number.isFinite(pct) || pct < 0 || pct > 10000) {
    return NextResponse.json({ error: "Markup inválido (debe estar entre 0 y 10000)." }, { status: 400 });
  }
  if (!Number.isFinite(step) || step <= 0 || step > 1000000) {
    return NextResponse.json({ error: "El redondeo debe ser un número positivo válido." }, { status: 400 });
  }

  try {
    await ensureSchema("pricing");
    const factor = 1 + pct / 100;
    const upd: number = await (prisma as any).$executeRawUnsafe(
      "UPDATE product_pricing SET precio_minorista = GREATEST(ROUND(precio_mayorista * $1 / $2) * $2, $2), updated_at = NOW() WHERE precio_mayorista IS NOT NULL AND precio_mayorista > 0 AND COALESCE(minorista_manual, FALSE) = FALSE",
      factor,
      step
    );

    return NextResponse.json({
      ok: true,
      actualizados: Number(upd ?? 0),
      markup: pct,
      redondeo: step,
      alcance: "Solo product_pricing.precio_minorista; no se modificaron precios de variantes ni precios mayoristas.",
    });
  } catch (error) {
    console.error("[PRICING_RECALC_ERROR]", error);
    return NextResponse.json({ error: "No se pudieron recalcular los precios minoristas." }, { status: 500 });
  }
}
