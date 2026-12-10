import { isAdmin } from "@/lib/admin-auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";
import { getClienteSesion } from "@/lib/cliente-auth";

import { z } from "zod";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  const canal = req.nextUrl.searchParams.get("canal") === "mayorista" ? "mayorista" : "minorista";
  if (canal === "mayorista" && !(await getClienteSesion())) {
    await ensureSchema("config");
    const mRows: any[] = await (prisma as any).$queryRawUnsafe("SELECT config FROM catalog_config WHERE tipo = $1", "storefront_management");
    const loginRequired = mRows[0]?.config?.wholesale?.loginRequired !== false;
    if (loginRequired) return NextResponse.json({ error: "Iniciá sesión como mayorista." }, { status: 401 });
  }
  const { id } = await params;
  try {
    await ensureSchema("pricing");
    const product = await prisma.product.findFirst({
      where: { OR: [{ id }, { slug: id }], active: true },
      include: {
        category: true,
        variants: { where: { active: true }, orderBy: { price: "asc" } },
      },
    });
    if (!product) return NextResponse.json({ error: "Producto no encontrado" }, { status: 404 });
    const pricingRows = await (prisma as any).$queryRawUnsafe(
      `SELECT precio_minorista, precio_mayorista, descuento_pct FROM product_pricing WHERE product_id = $1`,
      product.id
    );
    const rawPrice = canal === "mayorista" ? pricingRows[0]?.precio_mayorista : pricingRows[0]?.precio_minorista;
    const parsedPrice = rawPrice == null ? null : Number(rawPrice);
    const original = parsedPrice != null && Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : null;
    const { aplicarDescuento, normalizarPct } = await import("@/lib/descuento");
    const pct = normalizarPct(pricingRows[0]?.descuento_pct);
    const channelPrice = original != null ? aplicarDescuento(original, pct) : null;
    return NextResponse.json({
      ...product,
      channelPrice,
      channelPriceOriginal: original != null && pct > 0 ? Math.round(original) : null,
      descuentoPct: original != null && pct > 0 ? pct : null,
    });
  } catch {
    return NextResponse.json({ error: "Error al obtener producto" }, { status: 500 });
  }
}

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  imageUrls: z.array(z.string()).optional(),
  categoryId: z.string().optional().nullable(),
  featured: z.boolean().optional(),
  active: z.boolean().optional(),
});

export async function PUT(req: NextRequest, { params }: Params) {
  
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Sin autorización" }, { status: 403 });
  }
  const { id } = await params;
  try {
    const body = updateSchema.parse(await req.json());
    const product = await prisma.product.update({
      where: { id },
      data: body,
      include: { variants: true, category: true },
    });
    return NextResponse.json(product);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    return NextResponse.json({ error: "Error al actualizar producto" }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Sin autorización" }, { status: 403 });
  }
  const { id } = await params;
  await prisma.product.update({ where: { id }, data: { active: false } });
  return NextResponse.json({ success: true });
}
