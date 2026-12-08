import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";

// Un combo se vende en el portal mayorista reutilizando todo el flujo de la
// tienda (catálogo, carrito, pedido). Para eso cada combo mantiene un
// "producto-respaldo" oculto: un Product con una sola variante y su precio por
// canal en product_pricing. Así el combo se cotiza y se pide como cualquier
// producto, sin tocar la lógica de órdenes.
//
// Estos productos se identifican por combos.product_id y se excluyen del catálogo
// minorista y de la lista de Productos del admin.

const STOCK_COMBO = 999999; // en mayorista no se controla stock; valor alto por las dudas

export interface ComboSyncInput {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  image_urls?: unknown;
  active?: boolean;
  precio_venta?: number | null;
  precio_mayorista?: number | null;
}

export async function syncComboProduct(combo: ComboSyncInput): Promise<string> {
  await ensureSchema("catalogo");
  await ensureSchema("pricing");

  const images: string[] = Array.isArray(combo.image_urls) ? (combo.image_urls as string[]) : [];
  const active = combo.active !== false;
  const prodSlug = `combo-${combo.slug}`;
  const sku = `COMBO-${combo.id}`;

  const rows: any[] = await (prisma as any).$queryRawUnsafe(`SELECT product_id FROM combos WHERE id = $1`, combo.id);
  let productId: string | null = rows[0]?.product_id ?? null;
  if (productId) {
    const p = await prisma.product.findUnique({ where: { id: productId }, select: { id: true } });
    if (!p) productId = null;
  }

  if (!productId) {
    const created = await prisma.product.create({
      data: {
        name: combo.name,
        slug: prodSlug,
        description: combo.description ?? null,
        imageUrls: images,
        active,
        featured: false,
        variants: { create: { name: "Combo", sku, price: String(combo.precio_venta ?? 0), stock: STOCK_COMBO, active } },
      },
      select: { id: true },
    });
    productId = created.id;
    await (prisma as any).$executeRawUnsafe(`UPDATE combos SET product_id = $1 WHERE id = $2`, productId, combo.id);
  } else {
    await prisma.product.update({
      where: { id: productId },
      data: { name: combo.name, slug: prodSlug, description: combo.description ?? null, imageUrls: images, active },
    });
    await prisma.productVariant.updateMany({
      where: { productId },
      data: { name: "Combo", price: String(combo.precio_venta ?? 0), active, stock: STOCK_COMBO },
    });
  }

  await (prisma as any).$executeRawUnsafe(
    `INSERT INTO product_pricing (product_id, precio_minorista, precio_mayorista, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (product_id) DO UPDATE SET precio_minorista = $2, precio_mayorista = $3, updated_at = NOW()`,
    productId, combo.precio_venta ?? null, combo.precio_mayorista ?? null
  );

  return productId;
}

export async function deleteComboProduct(comboId: string): Promise<void> {
  const rows: any[] = await (prisma as any).$queryRawUnsafe(`SELECT product_id FROM combos WHERE id = $1`, comboId);
  const productId: string | null = rows[0]?.product_id ?? null;
  if (!productId) return;
  await (prisma as any).$executeRawUnsafe(`DELETE FROM product_pricing WHERE product_id = $1`, productId).catch(() => {});
  // El borrado del producto arrastra su variante (onDelete: Cascade).
  await prisma.product.delete({ where: { id: productId } }).catch(() => {});
}

// IDs de los productos-respaldo de combos (para excluirlos donde no correspondan).
export async function comboProductIds(): Promise<string[]> {
  try {
    await ensureSchema("catalogo");
    const rows: any[] = await (prisma as any).$queryRawUnsafe(
      `SELECT product_id FROM combos WHERE product_id IS NOT NULL`
    );
    return rows.map((r) => r.product_id).filter(Boolean);
  } catch {
    return [];
  }
}
