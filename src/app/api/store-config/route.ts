export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";

const KEY = "store_config";

async function ensureTable() {
  await ensureSchema("config");
}

export async function GET() {
  try {
    await ensureTable();
    const [rows, designRows, wholesaleRows, managementRows]: any[][] = await Promise.all([
      (prisma as any).$queryRawUnsafe(`SELECT config FROM catalog_config WHERE tipo = $1`, KEY),
      (prisma as any).$queryRawUnsafe(`SELECT config FROM catalog_config WHERE tipo = $1`, "storefront_published"),
      (prisma as any).$queryRawUnsafe(`SELECT config FROM catalog_config WHERE tipo = $1`, "storefront_wholesale_published"),
      (prisma as any).$queryRawUnsafe(`SELECT config FROM catalog_config WHERE tipo = $1`, "storefront_management"),
    ]);
    const savedManagement = managementRows[0]?.config ?? {};
    const storefrontManagement = {
      retail: { enabled: savedManagement.retail?.enabled !== false },
      wholesale: { enabled: savedManagement.wholesale?.enabled !== false },
      primary: savedManagement.primary === "mayorista" ? "mayorista" : "minorista",
    };
    return NextResponse.json({ ...(rows[0]?.config ?? {}), storefront: designRows[0]?.config ?? null, storefrontWholesale: wholesaleRows[0]?.config ?? null, storefrontManagement });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  const body = await req.json();
  try {
    await ensureTable();
    await (prisma as any).$executeRawUnsafe(`
      INSERT INTO catalog_config (tipo, config)
      VALUES ($1, $2::jsonb)
      ON CONFLICT (tipo) DO UPDATE SET config = $2::jsonb, updated_at = NOW()
    `, KEY, JSON.stringify(body));
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: 500 });
  }
}
