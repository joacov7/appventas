export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/admin-auth";
import { ensureSchema } from "@/lib/db/schema";
import { syncComboProduct } from "@/lib/combo-product";

async function ensureTables() {
  await ensureSchema("catalogo");
}

export async function GET() {
  try {
    await ensureTables();
    const combos: any[] = await (prisma as any).$queryRawUnsafe(`
      SELECT c.*,
        COALESCE(
          json_agg(
            json_build_object(
              'id', ci.id,
              'product_id', ci.product_id,
              'variant_id', ci.variant_id,
              'quantity', ci.quantity
            ) ORDER BY ci.id
          ) FILTER (WHERE ci.id IS NOT NULL), '[]'
        ) as items
      FROM combos c
      LEFT JOIN combo_items ci ON ci.combo_id = c.id
      GROUP BY c.id
      ORDER BY c.created_at DESC
    `);
    return NextResponse.json(combos);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  const body = await req.json();
  const { name, slug, description, image_urls, active, precio_venta, precio_mayorista, precio_manual, items } = body;
  try {
    await ensureTables();
    const rows: any[] = await (prisma as any).$queryRawUnsafe(`
      INSERT INTO combos (name, slug, description, image_urls, active, precio_venta, precio_mayorista, precio_manual)
      VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8)
      RETURNING id
    `, name, slug, description ?? null, JSON.stringify(image_urls ?? []), active ?? true, precio_venta ?? null, precio_mayorista ?? null, precio_manual ?? false);
    const id = rows[0].id;

    if (items?.length) {
      for (const item of items) {
        await (prisma as any).$executeRawUnsafe(`
          INSERT INTO combo_items (combo_id, product_id, variant_id, quantity)
          VALUES ($1, $2, $3, $4)
        `, id, item.product_id, item.variant_id ?? null, item.quantity ?? 1);
      }
    }

    // Producto-respaldo para vender el combo en el portal mayorista.
    await syncComboProduct({ id, name, slug, description, image_urls, active, precio_venta, precio_mayorista });

    return NextResponse.json({ id });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: 500 });
  }
}
