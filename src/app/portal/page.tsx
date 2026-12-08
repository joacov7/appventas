export const dynamic = "force-dynamic";

import Link from "next/link";
import { ShoppingBag, ClipboardList, ArrowRight } from "lucide-react";
import { getClienteSesion } from "@/lib/cliente-auth";
import { PortalHeader } from "./PortalHeader";
import { Aclaraciones } from "@/components/Aclaraciones";
import { HeroSlider } from "@/components/store/HeroSlider";
import { ProductCard } from "@/components/store/ProductCard";
import { loadStoreConfig } from "@/lib/store-config";
import { ordenarCategorias, idsDestacados, ordenarPorIds } from "@/lib/storefront-home";

async function getWholesaleHomeData(design: any) {
  try {
    const { prisma } = await import("@/lib/prisma");
    const { ensureSchema } = await import("@/lib/db/schema");
    await ensureSchema("pricing");
    const favIds = idsDestacados(design);
    const [featured, categories] = await Promise.all([
      favIds.length
        ? prisma.product.findMany({
            where: { active: true, id: { in: favIds } },
            include: {
              category: { select: { id: true, name: true, slug: true } },
              variants: { where: { active: true }, orderBy: { price: "asc" } },
            },
          })
        : prisma.product.findMany({
            where: { active: true, featured: true },
            include: {
              category: { select: { id: true, name: true, slug: true } },
              variants: { where: { active: true }, orderBy: { price: "asc" } },
            },
            take: 8,
            orderBy: { createdAt: "desc" },
          }),
      prisma.category.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    ]);
    const ids = featured.map((p) => p.id);
    const pricingRows = ids.length
      ? await (prisma as any).$queryRawUnsafe(
          "SELECT product_id, precio_mayorista, descuento_pct FROM product_pricing WHERE product_id = ANY($1::text[])",
          ids
        )
      : [];
    const prices = new Map((pricingRows as Array<{product_id:string;precio_mayorista:string|number|null;descuento_pct:string|number|null}>).map(r => [r.product_id, r]));
    const { aplicarDescuento, normalizarPct } = await import("@/lib/descuento");
    const products = featured.map(p => {
      const row = prices.get(p.id);
      const raw = row?.precio_mayorista;
      const base = raw == null ? null : Number(raw);
      const original = base != null && Number.isFinite(base) && base > 0 ? base : null;
      const pct = normalizarPct(row?.descuento_pct);
      const price = original != null ? aplicarDescuento(original, pct) : null;
      return {
        ...p,
        descuentoPct: original != null && pct > 0 ? pct : null,
        channelPriceOriginal: original != null && pct > 0 ? Math.round(original) : null,
        variants: p.variants.map(v => ({ ...v, channelPrice: price })),
      };
    });
    const categoriesWithImages = await Promise.all(categories.map(async c => {
      let image = c.imageUrl ?? null;
      if (!image) {
        const product = await prisma.product.findFirst({
          where: { active: true, categoryId: c.id, imageUrls: { isEmpty: false } },
          orderBy: { featured: "desc" }, select: { imageUrls: true },
        }).catch(() => null);
        image = product?.imageUrls?.[0] ?? null;
      }
      return { ...c, image };
    }));
    return { products: ordenarPorIds(products, favIds), categories: ordenarCategorias(categoriesWithImages, design) };
  } catch {
    return { products: [], categories: [] };
  }
}

export default async function PortalHome() {
  const [ses, cfg] = await Promise.all([getClienteSesion(), loadStoreConfig()]);
  const home = await getWholesaleHomeData(cfg.storefrontWholesale);
  const management = cfg.storefrontManagement;
  if (management?.wholesale?.enabled === false) {
    return <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-6 text-center"><h1 className="text-2xl font-bold text-gray-900">Tienda mayorista temporalmente no disponible</h1><p className="mt-2 text-sm text-gray-500">La tienda minorista continúa disponible.</p><Link href="/" className="mt-4 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">Ir a la tienda minorista</Link></main>;
  }
  const design = cfg.storefrontWholesale;
  const theme = { primary: "#183D32", secondary: "#E8E0D2", background: "#FFFFFF", text: "#202923", accent: "#B87945", headingText: "#183D32", mutedText: "#667085", cardText: "#202923", ...(design?.theme ?? {}) };
  const slides = Array.isArray(design?.heroSlides) ? design.heroSlides.filter((s: any) => s.enabled) : [];
  const showCategories = design?.sections?.categories !== false;
  const showFeatured = design?.sections?.featured !== false;

  return (
    <>
      <PortalHeader design={design} />
      <main className="mx-auto max-w-6xl space-y-8 px-4 pb-28 pt-6 sm:px-6 sm:pt-8 md:pb-10" style={{ backgroundColor: theme.background, color: theme.text }}>
        {slides.length > 1 && slides.every((s: any) => !!s.imageUrl) ? (
          <HeroSlider intervalSeconds={design?.heroIntervalSeconds ?? 5} slides={slides.map((s: any, i: number) => ({ id: s.id || String(i), imageUrl: s.imageUrl, title: s.title, subtitle: s.subtitle, buttonText: s.buttonText, buttonUrl: s.buttonUrl }))} />
        ) : slides.length > 0 ? (
          <section className="relative flex min-h-64 flex-col justify-center gap-4 overflow-hidden rounded-2xl p-6 sm:min-h-80 sm:p-10" style={{ background: slides[0].imageUrl ? `linear-gradient(90deg, ${theme.primary}e8, ${theme.primary}55),url(${slides[0].imageUrl}) center/cover` : theme.secondary, color: slides[0].imageUrl ? "#fff" : theme.text }}>
            <h1 className="max-w-3xl text-3xl font-bold sm:text-4xl" style={{ color: slides[0].imageUrl ? "#fff" : theme.headingText }}>{slides[0].title}</h1>
            {slides[0].subtitle && <p className="max-w-2xl text-sm opacity-85 sm:text-base">{slides[0].subtitle}</p>}
            {slides[0].buttonText && <Link href={slides[0].buttonUrl || "/productos?canal=mayorista"} className="inline-flex w-fit items-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-white" style={{ backgroundColor: theme.accent }}>{slides[0].buttonText}<ArrowRight size={16}/></Link>}
          </section>
        ) : null}

        <section className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl" style={{ color: theme.headingText }}>Hola 👋</h1>
            <p className="text-sm" style={{ color: theme.mutedText }}>{ses?.email} · precios mayoristas</p>
          </div>
          <Link href="/portal/pedidos" className="inline-flex w-fit items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold" style={{ borderColor: theme.primary + "33", color: theme.primary }}>
            <ClipboardList size={17}/> Mis pedidos
          </Link>
        </section>

        {showCategories && home.categories.length > 0 && (
          <section>
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-xl font-bold" style={{ color: theme.headingText }}>Categorías</h2>
              <Link href="/productos?canal=mayorista" className="text-sm font-medium" style={{ color: theme.accent }}>Ver catálogo <ArrowRight size={14} className="inline"/></Link>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {home.categories.map(cat => {
                const image = design?.categoryImages?.[cat.slug] || cat.image;
                return <Link key={cat.id} href={`/productos?canal=mayorista&category=${cat.slug}`} className="group overflow-hidden rounded-2xl border" style={{ borderColor: theme.primary + "22", backgroundColor: theme.secondary }}>
                  <div className="aspect-[16/10] overflow-hidden">{image ? <img src={image} alt={cat.name} className="h-full w-full object-cover transition-transform group-hover:scale-105"/> : <div className="flex h-full items-center justify-center text-4xl">🧉</div>}</div>
                  <p className="px-3 py-3 text-sm font-semibold" style={{ color: theme.cardText }}>{cat.name}</p>
                </Link>;
              })}
            </div>
          </section>
        )}

        {showFeatured && (
          <section>
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-xl font-bold" style={{ color: theme.headingText }}>Productos destacados</h2>
              <Link href="/productos?canal=mayorista" className="text-sm font-medium" style={{ color: theme.accent }}>Ver todos <ArrowRight size={14} className="inline"/></Link>
            </div>
            {home.products.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
              {home.products.map(product => <ProductCard key={product.id} canal="mayorista" product={{ ...product, variants: product.variants.map(v => ({ ...v, price: Number(v.price) })) }} />)}
            </div> : <p className="rounded-xl border p-6 text-center text-sm" style={{ borderColor: theme.primary + "22", color: theme.mutedText }}>Todavía no hay productos destacados.</p>}
          </section>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Link href="/productos?canal=mayorista" className="group flex min-h-24 items-center gap-4 rounded-2xl border p-4 transition hover:shadow-md" style={{ backgroundColor: theme.secondary, borderColor: theme.primary + "22", color: theme.cardText }}>
            <span className="rounded-xl p-3" style={{ backgroundColor: theme.background, color: theme.primary }}><ShoppingBag size={22}/></span>
            <span><strong className="block">Ver catálogo y pedir</strong><small style={{ color: theme.mutedText }}>Con precios mayoristas</small></span>
            <ArrowRight size={16} className="ml-auto"/>
          </Link>
          <Link href="/portal/pedidos" className="group flex min-h-24 items-center gap-4 rounded-2xl border p-4 transition hover:shadow-md" style={{ backgroundColor: theme.secondary, borderColor: theme.primary + "22", color: theme.cardText }}>
            <span className="rounded-xl p-3" style={{ backgroundColor: theme.background, color: theme.accent }}><ClipboardList size={22}/></span>
            <span><strong className="block">Mis pedidos</strong><small style={{ color: theme.mutedText }}>Historial y repetir</small></span>
            <ArrowRight size={16} className="ml-auto"/>
          </Link>
        </div>
        <p className="text-xs" style={{ color: theme.mutedText }}>Para que tus pedidos queden asociados a tu cuenta, usá el mismo email (<b>{ses?.email}</b>) al finalizar la compra en el catálogo.</p>
        <Aclaraciones />
      </main>
    </>
  );
}
