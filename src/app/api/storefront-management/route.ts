export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";

const KEY = "storefront_management";

async function readConfig() {
  const rows: any[] = await (prisma as any).$queryRawUnsafe(
    "SELECT config FROM catalog_config WHERE tipo = $1", KEY
  );
  const saved = rows[0]?.config ?? {};
  return {
    retail: { enabled: saved.retail?.enabled !== false },
    wholesale: { enabled: saved.wholesale?.enabled !== false, loginRequired: saved.wholesale?.loginRequired !== false },
    primary: saved.primary === "mayorista" ? "mayorista" as const : "minorista" as const,
  };
}

export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  try {
    await ensureSchema("config");
    return NextResponse.json(await readConfig());
  } catch (error: any) {
    return NextResponse.json({ error: error?.message ?? "No se pudo cargar la configuración" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  try {
    const body = await req.json();
    if (typeof body?.retail?.enabled !== "boolean" ||
        typeof body?.wholesale?.enabled !== "boolean" ||
        !["minorista", "mayorista"].includes(body?.primary)) {
      return NextResponse.json({ error: "Configuración inválida" }, { status: 400 });
    }
    if (!body.retail.enabled && !body.wholesale.enabled) {
      return NextResponse.json({ error: "Debe quedar al menos una tienda activa" }, { status: 400 });
    }
    if (body.primary === "minorista" && !body.retail.enabled) {
      return NextResponse.json({ error: "La tienda principal debe estar activa" }, { status: 400 });
    }
    if (body.primary === "mayorista" && !body.wholesale.enabled) {
      return NextResponse.json({ error: "La tienda principal debe estar activa" }, { status: 400 });
    }
    await ensureSchema("config");
    const config = {
      retail: { enabled: body.retail.enabled },
      wholesale: { enabled: body.wholesale.enabled, loginRequired: body.wholesale.loginRequired !== false },
      primary: body.primary,
    };
    await (prisma as any).$executeRawUnsafe(
      "INSERT INTO catalog_config (tipo, config) VALUES ($1, $2::jsonb) ON CONFLICT (tipo) DO UPDATE SET config = $2::jsonb, updated_at = NOW()",
      KEY, JSON.stringify(config)
    );
    return NextResponse.json({ ok: true, config });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message ?? "No se pudo guardar" }, { status: 500 });
  }
}
