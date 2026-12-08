export const dynamic = "force-dynamic";

import Link from "next/link";
import { Plus, Pencil, Upload, Search, ImageOff } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { DeleteButton } from "./DeleteButton";
import { ToggleVisible, ToggleFeatured } from "./ToggleVisible";
import { HerramientasCatalogo } from "./HerramientasCatalogo";
import { comboProductIds } from "@/lib/combo-product";

async function getProducts(q?: string, foto?: string, estado?: string) {
  try {
    const { prisma } = await import("@/lib/prisma");
    const termino = q?.trim();
    const comboIds = await comboProductIds();
    return await prisma.product.findMany({
      where: {
        ...(comboIds.length ? { id: { notIn: comboIds } } : {}),
        ...(estado === "visible" ? { active: true } : estado === "oculto" ? { active: false } : {}),
        ...(foto === "sin" ? { imageUrls: { isEmpty: true } } : foto === "con" ? { imageUrls: { isEmpty: false } } : {}),
        ...(termino ? {
          OR: [
            { name: { contains: termino, mode: "insensitive" } },
            { slug: { contains: termino, mode: "insensitive" } },
            { variants: { some: { sku: { contains: termino, mode: "insensitive" } } } },
          ],
        } : {}),
      },
      include: {
        category: { select: { name: true } },
        variants: { where: { active: true } },
      },
      orderBy: [{ active: "desc" }, { createdAt: "desc" }],
    });
  } catch {
    return [];
  }
}

// Precios por canal (product_pricing) de un conjunto de productos. Devuelve un
// mapa productId → { minorista, mayorista } con true = tiene precio válido (> 0).
async function getPreciosCanal(ids: string[]) {
  const map = new Map<string, { minorista: boolean; mayorista: boolean }>();
  if (!ids.length) return map;
  try {
    const { prisma } = await import("@/lib/prisma");
    const { ensureSchema } = await import("@/lib/db/schema");
    await ensureSchema("pricing");
    const rows = await (prisma as any).$queryRawUnsafe(
      `SELECT product_id, precio_minorista, precio_mayorista FROM product_pricing WHERE product_id = ANY($1::text[])`,
      ids
    ) as Array<{ product_id: string; precio_minorista: string | number | null; precio_mayorista: string | number | null }>;
    for (const r of rows) {
      map.set(r.product_id, {
        minorista: r.precio_minorista != null && Number(r.precio_minorista) > 0,
        mayorista: r.precio_mayorista != null && Number(r.precio_mayorista) > 0,
      });
    }
  } catch { /* sin datos de precios */ }
  return map;
}

async function getConteos() {
  try {
    const { prisma } = await import("@/lib/prisma");
    const { ensureSchema } = await import("@/lib/db/schema");
    await ensureSchema("pricing");
    await ensureSchema("catalogo");
    const comboIds = await comboProductIds();
    const excl = comboIds.length ? { id: { notIn: comboIds } } : {};
    const [sinFoto, ocultos, sinPrecioRows] = await Promise.all([
      prisma.product.count({ where: { active: true, imageUrls: { isEmpty: true }, ...excl } }),
      prisma.product.count({ where: { active: false, ...excl } }),
      (prisma as any).$queryRawUnsafe(
        `SELECT COUNT(*)::int AS n FROM products p
         WHERE p.active = true
           AND p.id NOT IN (SELECT product_id FROM combos WHERE product_id IS NOT NULL)
           AND NOT EXISTS (
             SELECT 1 FROM product_pricing pp
              WHERE pp.product_id = p.id
                AND pp.precio_minorista IS NOT NULL AND pp.precio_minorista > 0
                AND pp.precio_mayorista IS NOT NULL AND pp.precio_mayorista > 0
           )`
      ) as Promise<Array<{ n: number }>>,
    ]);
    return { sinFoto, ocultos, sinPrecio: Number(sinPrecioRows?.[0]?.n ?? 0) };
  } catch { return { sinFoto: 0, ocultos: 0, sinPrecio: 0 }; }
}

export default async function ProductosAdminPage({ searchParams }: { searchParams: Promise<{ q?: string; foto?: string; estado?: string; precio?: string }> }) {
  const { q, foto, estado, precio } = await searchParams;
  const [productsRaw, { sinFoto, ocultos, sinPrecio }] = await Promise.all([getProducts(q, foto, estado), getConteos()]);
  const precios = await getPreciosCanal(productsRaw.map((p) => p.id));
  const faltaPrecio = (id: string) => {
    const p = precios.get(id);
    return { min: !p?.minorista, may: !p?.mayorista };
  };
  // Filtro "sin precio": productos a los que les falta al menos un precio de canal.
  const products = precio === "sin"
    ? productsRaw.filter((p) => { const f = faltaPrecio(p.id); return f.min || f.may; })
    : productsRaw;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Productos</h1>
        <div className="flex items-center gap-2">
          <Link
            href="/admin/productos/importar"
            className="inline-flex items-center gap-2 border border-gray-200 text-gray-700 px-4 py-2 rounded-xl text-sm font-medium hover:bg-gray-50 transition-colors"
          >
            <Upload size={16} /> Importar lista
          </Link>
          <Link
            href="/admin/productos/nuevo"
            className="inline-flex items-center gap-2 bg-emerald-600 text-white px-4 py-2 rounded-xl text-sm font-medium hover:bg-emerald-700 transition-colors"
          >
            <Plus size={16} /> Nuevo producto
          </Link>
        </div>
      </div>

      <HerramientasCatalogo />

      {/* Buscador por nombre o código (SKU) */}
      <form method="GET" className="mb-4 flex items-center gap-2">
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input name="q" defaultValue={q ?? ""} placeholder="Buscar por nombre o código…"
            className="w-full text-sm border border-gray-200 rounded-xl pl-9 pr-3 py-2 outline-none focus:ring-2 focus:ring-emerald-400" />
        </div>
        <button type="submit" className="text-sm bg-gray-800 hover:bg-gray-900 text-white font-medium px-4 py-2 rounded-xl">Buscar</button>
        {(q || foto || precio) && <Link href="/admin/productos" className="text-sm text-gray-400 hover:text-gray-700">Limpiar</Link>}
      </form>

      {/* Filtros */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {([["", "Todos"], ["visible", "Visibles"], ["oculto", "Ocultos"]] as const).map(([val, label]) => {
          const params = new URLSearchParams();
          if (q) params.set("q", q);
          if (foto) params.set("foto", foto);
          if (precio) params.set("precio", precio);
          if (val) params.set("estado", val);
          const activo = (estado ?? "") === val;
          const qs = params.toString();
          return (
            <Link key={label} href={`/admin/productos${qs ? `?${qs}` : ""}`}
              className={`text-xs px-3 py-1.5 rounded-full border ${activo ? "bg-gray-800 text-white border-gray-800" : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"}`}>
              {label}{val === "oculto" && ocultos > 0 ? ` (${ocultos})` : ""}
            </Link>
          );
        })}
        <span className="mx-1 h-4 w-px bg-gray-200" />
        {([["", "Con y sin foto"], ["con", "Con foto"], ["sin", "Sin foto"]] as const).map(([val, label]) => {
          const params = new URLSearchParams();
          if (q) params.set("q", q);
          if (estado) params.set("estado", estado);
          if (precio) params.set("precio", precio);
          if (val) params.set("foto", val);
          const activo = (foto ?? "") === val;
          const qs = params.toString();
          return (
            <Link key={label} href={`/admin/productos${qs ? `?${qs}` : ""}`}
              className={`text-xs px-3 py-1.5 rounded-full border ${activo ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"}`}>
              {label}{val === "sin" && sinFoto > 0 ? ` (${sinFoto})` : ""}
            </Link>
          );
        })}
        <span className="mx-1 h-4 w-px bg-gray-200" />
        {(() => {
          const params = new URLSearchParams();
          if (q) params.set("q", q);
          if (estado) params.set("estado", estado);
          if (foto) params.set("foto", foto);
          const activo = precio === "sin";
          if (!activo) params.set("precio", "sin");
          const qs = params.toString();
          return (
            <Link href={`/admin/productos${qs ? `?${qs}` : ""}`}
              className={`text-xs px-3 py-1.5 rounded-full border ${activo ? "bg-rose-600 text-white border-rose-600" : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"}`}>
              Sin precio{sinPrecio > 0 ? ` (${sinPrecio})` : ""}
            </Link>
          );
        })()}
      </div>

      {q && <p className="text-xs text-gray-500 mb-2">{products.length} resultado(s) para “{q}”.</p>}

      <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[640px]">
          <thead className="bg-gray-50 border-b border-gray-100">
            <tr>
              {["Producto", "Categoría", "Variantes", "Stock total", "Precio desde", "Destacado", "Visible", ""].map((h) => (
                <th key={h} className="text-left px-4 py-3 font-medium text-gray-500">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {products.map((product) => {
              const totalStock = product.variants.reduce((acc, v) => acc + v.stock, 0);
              const minPrice = Math.min(...product.variants.map((v) => Number(v.price)));
              const falta = faltaPrecio(product.id);
              return (
                <tr key={product.id} className={product.active ? "hover:bg-gray-50" : "bg-gray-50/70 hover:bg-gray-100"}>
                  <td className="px-4 py-3">
                    <div className={`flex items-center gap-3 ${product.active ? "" : "opacity-60"}`}>
                      {product.imageUrls?.[0] ? (
                        <img src={product.imageUrls[0]} alt={product.name}
                          className="w-11 h-11 rounded-lg object-cover border border-gray-100 shrink-0" />
                      ) : (
                        <div className="w-11 h-11 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0" title="Sin foto">
                          <ImageOff size={16} className="text-amber-500" />
                        </div>
                      )}
                      <div>
                      <p className="font-medium text-gray-900">{product.name}
                        {!product.imageUrls?.[0] && <span className="ml-2 text-[10px] font-medium text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded-full align-middle">Sin foto</span>}
                      </p>
                      {(() => {
                        const cod = product.variants.find(v => v.sku)?.sku;
                        return cod
                          ? <p className="text-xs text-gray-500">Cód: <span className="font-mono">{cod}</span></p>
                          : <p className="text-xs text-gray-400">{product.slug}</p>;
                      })()}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-600">{product.category?.name ?? "—"}</td>
                  <td className="px-4 py-3 text-gray-600">{product.variants.length}</td>
                  <td className="px-4 py-3">
                    <Badge variant={totalStock > 0 ? "success" : "danger"}>{totalStock}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-semibold">
                      {product.variants.length > 0
                        ? new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 0 }).format(minPrice)
                        : "—"}
                    </span>
                    {(falta.min || falta.may) && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {falta.min && <span className="text-[10px] font-medium text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded-full" title="No se muestra precio en la tienda minorista">Sin precio minorista</span>}
                        {falta.may && <span className="text-[10px] font-medium text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded-full" title="No se muestra precio en el portal mayorista">Sin precio mayorista</span>}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <ToggleFeatured id={product.id} featured={product.featured} />
                      <span className={`text-xs ${product.featured ? "text-amber-600" : "text-gray-400"}`}>{product.featured ? "Destacado" : "Normal"}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <ToggleVisible id={product.id} active={product.active} />
                      <span className={`text-xs ${product.active ? "text-emerald-600" : "text-gray-400"}`}>{product.active ? "Sí" : "Oculto"}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Link href={`/admin/productos/${product.id}/editar`}
                        className="inline-flex items-center gap-1 text-xs text-emerald-600 hover:text-emerald-800 font-medium">
                        <Pencil size={13} /> Editar
                      </Link>
                      <DeleteButton id={product.id} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
        {products.length === 0 && (
          <div className="text-center py-12 text-gray-400">
            {q
              ? <>No se encontraron productos para “{q}”. <Link href="/admin/productos" className="text-emerald-600 hover:underline">Ver todos</Link>.</>
              : <>No hay productos. <Link href="/admin/productos/nuevo" className="text-emerald-600 hover:underline">Creá el primero</Link>.</>}
          </div>
        )}
      </div>
    </div>
  );
}
