import { isAdmin } from "@/lib/admin-auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { comboProductIds } from "@/lib/combo-product";

import { z } from "zod";

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const category = searchParams.get("category");
  const featured = searchParams.get("featured");
  const search = searchParams.get("search");
  const ids = searchParams.get("ids");
  const idList = ids ? ids.split(",").map(s => s.trim()).filter(Boolean).slice(0, 100) : null;

  try {
    // Los productos-respaldo de combos no son productos "normales": se excluyen
    // salvo que se pidan explícitamente por id.
    const comboIds = idList ? [] : await comboProductIds();
    const products = await prisma.product.findMany({
      where: {
        active: true,
        ...(idList && idList.length ? { id: { in: idList } } : {}),
        ...(comboIds.length ? { id: { notIn: comboIds } } : {}),
        ...(category && { category: { slug: category } }),
        ...(featured === "true" && { featured: true }),
        ...(search && {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { description: { contains: search, mode: "insensitive" } },
          ],
        }),
      },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        variants: { where: { active: true }, orderBy: { price: "asc" } },
      },
      orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
    });
    // Solo para el admin: adjuntar precios por canal reales (para el módulo de
    // catálogos, que debe coincidir con la tienda). En respuestas públicas no se exponen.
    if (await isAdmin().catch(() => false)) {
      const ids = products.map((p) => p.id);
      if (ids.length) {
        const { ensureSchema } = await import("@/lib/db/schema");
        await ensureSchema("pricing");
        const rows = await (prisma as any).$queryRawUnsafe(
          `SELECT product_id, precio_minorista, precio_mayorista FROM product_pricing WHERE product_id = ANY($1::text[])`, ids
        ) as Array<{ product_id: string; precio_minorista: string | number | null; precio_mayorista: string | number | null }>;
        const byId = new Map(rows.map((r) => [r.product_id, r]));
        const conPrecios = products.map((p) => {
          const r = byId.get(p.id);
          const num = (v: any) => (v == null ? null : Number(v));
          return { ...p, precio_minorista: num(r?.precio_minorista), precio_mayorista: num(r?.precio_mayorista) };
        });
        return NextResponse.json(conPrecios);
      }
    }
    return NextResponse.json(products);
  } catch {
    return NextResponse.json([]);
  }
}

const variantSchema = z.object({
  name: z.string().min(1),
  sku: z.string().min(1),
  price: z.number().positive(),
  stock: z.number().int().min(0),
  imageUrl: z.string().url().optional(),
});

const createProductSchema = z.object({
  name: z.string().min(1),
  slug: z.string().min(1),
  description: z.string().optional(),
  imageUrls: z.array(z.string()).default([]),
  categoryId: z.string().optional(),
  featured: z.boolean().default(false),
  variants: z.array(variantSchema).min(1),
});

export async function POST(req: NextRequest) {
  const adminOk = await isAdmin();
  if (!adminOk) {
    const adminSecret = process.env.ADMIN_SECRET;
    return NextResponse.json(
      { error: "Sin autorización", debug: adminSecret ? "secret_set" : "secret_missing" },
      { status: 403 }
    );
  }
  try {
    const body = createProductSchema.parse(await req.json());
    const product = await prisma.product.create({
      data: { ...body, variants: { create: body.variants } },
      include: { variants: true, category: true },
    });
    return NextResponse.json(product, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    return NextResponse.json({ error: "Error al crear producto", detail: String(error) }, { status: 500 });
  }
}
