import { isAdmin } from "@/lib/admin-auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";
import { loadPrimeraCompra, type PrimeraCompraConfig } from "@/lib/primera-compra";
import { z } from "zod";

export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 403 });
  return NextResponse.json(await loadPrimeraCompra());
}

const schema = z.object({
  enabled: z.boolean(),
  type: z.enum(["PERCENT", "FIXED"]),
  value: z.number().positive().max(1_000_000),
  minAmount: z.number().nonnegative().max(1_000_000_000).nullable().optional(),
});

export async function PUT(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 403 });
  try {
    const body = schema.parse(await req.json());
    if (body.type === "PERCENT" && body.value > 100) {
      return NextResponse.json({ error: "Un porcentaje no puede superar 100%." }, { status: 400 });
    }
    await ensureSchema("config");
    const config: PrimeraCompraConfig = {
      enabled: body.enabled,
      type: body.type,
      value: body.value,
      minAmount: body.minAmount ?? null,
    };
    await (prisma as any).$executeRawUnsafe(
      `INSERT INTO catalog_config (tipo, config) VALUES ('primera_compra', $1::jsonb)
       ON CONFLICT (tipo) DO UPDATE SET config = $1::jsonb, updated_at = NOW()`,
      JSON.stringify(config)
    );
    return NextResponse.json(config);
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: error.issues }, { status: 400 });
    return NextResponse.json({ error: "No se pudo guardar la configuración." }, { status: 500 });
  }
}
