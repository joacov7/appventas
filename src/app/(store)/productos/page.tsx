export const dynamic = "force-dynamic";

import { Suspense } from "react";
import { ProductCard } from "@/components/store/ProductCard";
import { CatalogoControls } from "@/components/store/CatalogoControls";
import { SearchX } from "lucide-react";
import { Aclaraciones } from "@/components/Aclaraciones";
import Link from "next/link";
import { loadStoreConfig } from "@/lib/store-config";
import { getClienteSesion } from "@/lib/cliente-auth";

const PAGE_SIZE = 24;

const ORDEN: Record<string, string> = {
  destacados: `p.featured DESC, p."createdAt" DESC`,
  nuevos: `p."createdAt" DESC`,
  precio_asc: `MIN(v.price) ASC NULLS LAST`,
  precio_desc: `MAX(v.price) DESC NULLS LAST`,
  nombre: `p.name ASC`,
};

// Devuelve los IDs de la página (ordenados) y el total, con una sola pasada de SQL
// que permite ordenar por "precio desde" (mínimo de las variantes) — algo que
// Prisma no puede hacer directo sobre una relación.
async function getPageIds(opts: { category?: string; search?: string; sort?: string; page: number; mayorista: boolean }) {
  const { prisma } = await import("@/lib/prisma");
  const { ensureSchema } = await import("@/lib/db/schema");
  await ensureSchema("catalogo");
  const where: string[] = [`p.active = true`];
  // Los combos solo se muestran en el portal mayorista. En minorista se excluyen
  // sus productos-respaldo.
  if (!opts.mayorista) where.push(`p.id NOT IN (SELECT product_id FROM combos WHERE product_id IS NOT NULL)`);
  const args: (string)[] = [];
  if (opts.category) { args.push(opts.category); where.push(`c.slug = $${args.length}`); }
  if (opts.search) {
    args.push(`%${opts.search}%`);
    where.push(`(p.name ILIKE $${args.length} OR p.description ILIKE $${args.length})`);
  }
  const whereSql = where.join(" AND ");
  const priceField = opts.mayorista ? "precio_mayorista" : "precio_minorista";
  const orderSql = opts.sort === "precio_asc"
    ? `MIN(pp.${priceField}) ASC NULLS LAST`
    : opts.sort === "precio_desc"
      ? `MAX(pp.${priceField}) DESC NULLS LAST`
      : ORDEN[opts.sort ?? "destacados"] ?? ORDEN.destacados;
  const offset = (opts.page - 1) * PAGE_SIZE;

  const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(
    `SELECT p.id
     FROM products p
     LEFT JOIN categories c ON c.id = p."categoryId"
     LEFT JOIN product_variants v ON v."productId" = p.id AND v.active = true
     LEFT JOIN product_pricing pp ON pp.product_id = p.id
     WHERE ${whereSql}
     GROUP BY p.id
     ORDER BY ${orderSql}
     LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
    ...args
  );
  const totalRows = await prisma.$queryRawUnsafe<{ total: number }[]>(
    `SELECT COUNT(DISTINCT p.id)::int AS total
     FROM products p
     LEFT JOIN categories c ON c.id = p."categoryId"
     WHERE ${whereSql}`,
    ...args
  );
  return { ids: rows.map(r => r.id) as string[], total: Number(totalRows[0]?.total ?? 0) };
}

async function getProductsByIds(ids: string[], mayorista: boolean) {
  if (!ids.length) return [];
  const { prisma } = await import("@/lib/prisma");
  const { ensureSchema } = await import("@/lib/db/schema");
  await ensureSchema("pricing");
  const prods = await prisma.product.findMany({
    where: { id: { in: ids } },
    include: {
      category: { select: { id: true, name: true, slug: true } },
      variants: { where: { active: true }, orderBy: { price: "asc" } },
    },
  });
  const pricingRows = await (prisma as any).$queryRawUnsafe(
    `SELECT product_id, precio_minorista, precio_mayorista, descuento_pct FROM product_pricing WHERE product_id = ANY($1::text[])`, ids
  ) as Array<{ product_id: string; precio_minorista: string | number | null; precio_mayorista: string | number | null; descuento_pct: string | number | null }>;
  const pricingByProduct = new Map(pricingRows.map((row) => [row.product_id, row]));
  const { aplicarDescuento, normalizarPct } = await import("@/lib/descuento");
  const withChannelPrice = prods.map((product) => {
    const row = pricingByProduct.get(product.id);
    const raw = mayorista ? row?.precio_mayorista : row?.precio_minorista;
    const base = raw == null ? null : Number(raw);
    const original = base != null && Number.isFinite(base) && base > 0 ? base : null;
    const pct = normalizarPct(row?.descuento_pct);
    const channelPrice = original != null ? aplicarDescuento(original, pct) : null;
    return {
      ...product,
      descuentoPct: original != null && pct > 0 ? pct : null,
      channelPriceOriginal: original != null && pct > 0 ? Math.round(original) : null,
      variants: product.variants.map((variant) => ({ ...variant, channelPrice })),
    };
  });
  // Reordenar según el orden que devolvió el SQL.
  const pos = new Map(ids.map((id, i) => [id, i]));
  return withChannelPrice.sort((a, b) => (pos.get(a.id)! - pos.get(b.id)!));
}

async function getCategories() {
  try {
    const { prisma } = await import("@/lib/prisma");
    return await prisma.category.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  } catch {
    return [];
  }
}

interface Props {
  searchParams: Promise<{ category?: string; search?: string; sort?: string; page?: string; canal?: string }>;
}

function linkCon(sp: Record<string, string | undefined>, cambios: Record<string, string | undefined>) {
  const merged = { ...sp, ...cambios };
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(merged)) if (v) usp.set(k, v);
  const s = usp.toString();
  return s ? `/productos?${s}` : "/productos";
}

export default async function ProductosPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { category, search, sort } = sp;
  const storeConfig = await loadStoreConfig();
  // Canal: si la tienda es mayorista por configuración global, todo es mayorista.
  // Si no, el parámetro explícito; y si tampoco, un cliente mayorista logueado ve mayorista.
  const canal: "mayorista" | "minorista" =
    storeConfig.modoMayorista === true ? "mayorista"
    : sp.canal === "mayorista" ? "mayorista"
    : sp.canal === "minorista" ? "minorista"
    : (await getClienteSesion().catch(() => null)) ? "mayorista" : "minorista";
  const management = storeConfig.storefrontManagement;
  if (canal === "mayorista") {
    const loginRequired = management?.wholesale?.loginRequired !== false;
    if (loginRequired) {
      const ses = await getClienteSesion();
      if (!ses) { const { redirect } = await import("next/navigation"); redirect("/portal/login"); }
    }
    if (management?.wholesale?.enabled === false) return <main className="mx-auto max-w-xl px-6 py-20 text-center"><h1 className="text-2xl font-bold">Tienda mayorista no disponible</h1></main>;
  } else if (management?.retail?.enabled === false) {
    return <main className="mx-auto max-w-xl px-6 py-20 text-center"><h1 className="text-2xl font-bold">Tienda minorista no disponible</h1></main>;
  }
  const wholesaleDesign = canal === "mayorista" ? storeConfig.storefrontWholesale : null;
  const theme = wholesaleDesign?.theme;
  const showCategories = canal !== "mayorista" || wholesaleDesign?.sections?.categories !== false;
  const page = Math.max(1, Number(sp.page) || 1);
  const { ensureSchema } = await import("@/lib/db/schema");
  await ensureSchema("pricing");

  const [{ ids, total }, categories] = await Promise.all([
    getPageIds({ category, search, sort, page, mayorista: canal === "mayorista" }).catch(() => ({ ids: [], total: 0 })),
    getCategories(),
  ]);
  const products = await getProductsByIds(ids, canal === "mayorista");
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="mx-auto max-w-7xl px-3 py-6 sm:px-6 sm:py-10 lg:px-8" style={theme ? { backgroundColor: theme.background, color: theme.text } : undefined}>
      <h1 className="mb-4 text-2xl font-bold tracking-tight sm:mb-6 sm:text-3xl" style={theme ? { color: theme.primary } : undefined}>Catálogo</h1>

      <Suspense fallback={<div className="h-12 mb-6" />}>
        <CatalogoControls />
      </Suspense>

      {/* Filtros por categoría: respetan la visibilidad configurada para cada canal */}
      {showCategories && <div className="flex flex-nowrap gap-2 mb-4 overflow-x-auto pb-2 -mx-1 px-1" aria-label="Filtrar por categoría">
        <Link
          href={linkCon(sp, { category: undefined, page: undefined })}
          aria-current={!category ? "page" : undefined}
          className={`shrink-0 px-4 py-2 rounded-xl border text-sm font-medium transition-colors ${
            !category
              ? "border-emerald-500 bg-emerald-50 text-emerald-700"
              : "border-gray-200 text-gray-600 hover:border-gray-300 bg-white"
          }`}
        >
          Todos
        </Link>
        {categories.map((cat) => (
          <Link
            key={cat.id}
            href={linkCon(sp, { category: cat.slug, page: undefined })}
            aria-current={category === cat.slug ? "page" : undefined}
            className={`shrink-0 px-4 py-2 rounded-xl border text-sm font-medium transition-colors ${
              category === cat.slug
                ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                : "border-gray-200 text-gray-600 hover:border-gray-300 bg-white"
            }`}
          >
            {cat.name}
          </Link>
        ))}
      </div>}

      {/* Contador de resultados */}
      <p className="text-sm text-gray-500 mb-6">
        {total === 0
          ? "Sin resultados"
          : `${total} producto${total !== 1 ? "s" : ""}${search ? ` para “${search}”` : ""}`}
      </p>

      {/* Grid */}
      {products.length === 0 ? (
        <div className="text-center py-20 text-gray-400">
          <SearchX size={40} className="mx-auto mb-3 text-gray-300" />
          <p className="text-lg text-gray-500">No encontramos productos con esos filtros.</p>
          <Link href="/productos" className="inline-flex items-center justify-center mt-3 px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 transition-colors">
            Limpiar filtros y ver catálogo
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
          {products.map((product) => (
            <ProductCard
              key={product.id}
              canal={canal}
              product={{
                ...product,
                variants: product.variants.map((v) => ({ ...v, price: Number(v.price), channelPrice: v.channelPrice })),
              }}
            />
          ))}
        </div>
      )}

      {/* Paginación */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 mt-10">
          {page > 1 && (
            <Link href={linkCon(sp, { page: String(page - 1) })}
              className="px-4 py-2 rounded-xl border border-gray-200 text-sm text-gray-600 hover:border-gray-300 bg-white">
              ← Anterior
            </Link>
          )}
          <span className="px-4 py-2 text-sm text-gray-500">Página {page} de {totalPages}</span>
          {page < totalPages && (
            <Link href={linkCon(sp, { page: String(page + 1) })}
              className="px-4 py-2 rounded-xl border border-gray-200 text-sm text-gray-600 hover:border-gray-300 bg-white">
              Siguiente →
            </Link>
          )}
        </div>
      )}

      <div className="mt-12">
        <Aclaraciones />
      </div>
    </div>
  );
}
