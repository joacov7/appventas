export const dynamic = "force-dynamic";

import { ProductCard } from "@/components/store/ProductCard";
import { HeroSlider } from "@/components/store/HeroSlider";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ProductPublic } from "@/types/product";
import { loadStoreConfig } from "@/lib/store-config";
import { ordenarCategorias, idsDestacados, ordenarPorIds } from "@/lib/storefront-home";

async function getHomeData(design: any) {
  try {
    const { prisma } = await import("@/lib/prisma");
    const favIds = idsDestacados(design);
    const [featuredProducts, categories, heroSlides] = await Promise.all([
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
      prisma.category.findMany({
        where: { active: true },
        orderBy: { name: "asc" },
      }),
      prisma.heroSlide.findMany({
        where: { active: true },
        orderBy: { position: "asc" },
      }),
    ]);

    // Imagen representativa por categoría: la propia, o la 1ª foto de un producto.
    const categoriasConImagen = await Promise.all(categories.map(async (c) => {
      let imagen: string | null = c.imageUrl ?? null;
      if (!imagen) {
        const p = await prisma.product.findFirst({
          where: { active: true, categoryId: c.id, imageUrls: { isEmpty: false } },
          orderBy: { featured: "desc" }, select: { imageUrls: true },
        }).catch(() => null);
        imagen = p?.imageUrls?.[0] ?? null;
      }
      return { id: c.id, name: c.name, slug: c.slug, imagen };
    }));

    return {
      featuredProducts: ordenarPorIds(featuredProducts, favIds),
      categories: ordenarCategorias(categoriasConImagen, design),
      heroSlides,
    };
  } catch {
    return { featuredProducts: [], categories: [], heroSlides: [] };
  }
}

export default async function HomePage() {
  const storeConfig = await loadStoreConfig();
  const { featuredProducts, categories, heroSlides } = await getHomeData(storeConfig.storefront);
  const management = storeConfig.storefrontManagement;
  if (management?.primary === "mayorista" && management.wholesale?.enabled !== false) {
    redirect(management.wholesale?.loginRequired !== false ? "/portal/login" : "/productos?canal=mayorista");
  }
  if (management?.retail?.enabled === false) {
    return <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-6 text-center"><h1 className="text-2xl font-bold text-gray-900">Tienda minorista temporalmente no disponible</h1><p className="mt-2 text-sm text-gray-500">Estamos realizando tareas de mantenimiento. La tienda mayorista puede continuar operando.</p></main>;
  }
  const design = storeConfig.storefront;
  const theme = design?.theme ?? { primary: "#064e3b", secondary: "#ecfdf5", background: "#ffffff", text: "#111827", accent: "#059669" };
  const customSlides = Array.isArray(design?.heroSlides) ? design.heroSlides.filter((s: any) => s.enabled) : [];
  const showCategories = design?.sections?.categories !== false;
  const showFeatured = design?.sections?.featured !== false;

  return (
    <div style={{ backgroundColor: theme.background, color: theme.text }}>
      {/* Hero Slider */}
      {customSlides.length > 1 && customSlides.every((s: any) => !!s.imageUrl) ? (
        <HeroSlider intervalSeconds={design?.heroIntervalSeconds ?? 5} slides={customSlides.map((s: any, i: number) => ({ id: s.id || String(i), imageUrl: s.imageUrl, title: s.title, subtitle: s.subtitle, buttonText: s.buttonText, buttonUrl: s.buttonUrl }))} />
      ) : customSlides.length > 0 ? (
        <section className="relative flex min-h-[360px] items-center overflow-hidden px-4 py-16 sm:min-h-[440px]" style={{ background: customSlides[0].imageUrl ? `linear-gradient(90deg, ${theme.primary}e8, ${theme.primary}55), url(${customSlides[0].imageUrl}) center/cover` : theme.secondary, color: customSlides[0].imageUrl ? "#ffffff" : theme.text }}>
          <div className="mx-auto w-full max-w-7xl space-y-5"><h1 className="max-w-3xl text-4xl font-bold leading-tight sm:text-5xl">{customSlides[0].title}</h1><p className="max-w-2xl text-base opacity-85 sm:text-lg">{customSlides[0].subtitle}</p>{customSlides[0].buttonText && <Link href={customSlides[0].buttonUrl || "/productos"} className="inline-flex items-center gap-2 rounded-xl px-6 py-3 font-semibold text-white transition-opacity hover:opacity-90" style={{ backgroundColor: theme.accent }}>{customSlides[0].buttonText}<ArrowRight size={18}/></Link>}</div>
        </section>
      ) : heroSlides.length > 0 ? (
        <HeroSlider slides={heroSlides} />
      ) : (
        <section className="bg-gradient-to-br from-emerald-50 to-teal-50 py-16 px-4">
          <div className="max-w-4xl mx-auto text-center space-y-5">
            <h1 className="text-4xl sm:text-5xl font-bold text-gray-900 leading-tight">
              Bienvenido a <span className="text-emerald-600">{storeConfig.storeName}</span>
            </h1>
            <p className="text-lg text-gray-600 max-w-xl mx-auto">
              Encontrá los mejores productos con envío a todo el país.
            </p>
            <Link
              href="/productos"
              className="inline-flex items-center gap-2 bg-emerald-600 text-white px-6 py-3 rounded-xl font-medium hover:bg-emerald-700 transition-colors"
            >
              Ver catálogo <ArrowRight size={18} />
            </Link>
          </div>
        </section>
      )}

      {/* Categorías (círculos con foto) */}
      {showCategories && categories.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <h2 className="mb-6 text-center text-2xl font-bold" style={{ color: theme.primary }}>Nuestras categorías</h2>
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-x-4 gap-y-6">
            {categories.map((cat: any) => (
              <Link key={cat.id} href={`/productos?category=${cat.slug}`} className="group flex flex-col items-center gap-2">
                <div className="aspect-square w-full rounded-full overflow-hidden border-2 transition-colors flex items-center justify-center" style={{ borderColor: theme.secondary, backgroundColor: theme.secondary }}>
                  {(design?.categoryImages?.[cat.slug] || cat.imagen) ? (
                    <img src={design?.categoryImages?.[cat.slug] || cat.imagen} alt={cat.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                  ) : (
                    <span className="text-3xl">🧉</span>
                  )}
                </div>
                <span className="text-xs sm:text-sm font-medium text-center leading-tight" style={{ color: theme.text }}>{cat.name}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Productos destacados */}
      {showFeatured && <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-bold" style={{ color: theme.primary }}>Productos destacados</h2>
          <Link
            href="/productos"
            className="flex items-center gap-1 text-sm hover:underline" style={{ color: theme.accent }}
          >
            Ver todos <ArrowRight size={14} />
          </Link>
        </div>

        {featuredProducts.length === 0 ? (
          <p className="text-gray-500 text-center py-12">
            Próximamente nuevos productos.
          </p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {featuredProducts.map((product) => (
              <ProductCard
                key={product.id}
                product={{
                  ...product,
                  variants: product.variants.map((v) => ({
                    ...v,
                    price: Number(v.price),
                  })),
                }}
              />
            ))}
          </div>
        )}
      </section>}
    </div>
  );
}
