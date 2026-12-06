// Lógica pura (sin DB) para aplicar la configuración por tienda del editor visual
// a las categorías y a los productos destacados del home. La usan tanto el portal
// mayorista como la home minorista, y se testea por separado.

export interface CategoriaConfig {
  slug: string;
  name: string;
}

export interface StorefrontCatalogoConfig {
  categoryOrder?: string[];        // slugs en el orden deseado
  hiddenCategories?: string[];     // slugs ocultos en esta tienda
  featuredCategories?: string[];   // slugs a destacar (van primero)
  featuredProducts?: string[];     // ids de productos destacados elegidos
}

// Filtra las ocultas y ordena: destacadas primero, luego el orden configurado,
// luego alfabético. No muta el array de entrada.
export function ordenarCategorias<T extends CategoriaConfig>(
  categorias: T[],
  cfg: StorefrontCatalogoConfig | null | undefined
): T[] {
  const hidden = new Set(cfg?.hiddenCategories ?? []);
  const order = Array.isArray(cfg?.categoryOrder) ? cfg!.categoryOrder! : [];
  const featured = new Set(cfg?.featuredCategories ?? []);
  const posicion = (slug: string) => {
    const i = order.indexOf(slug);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  return categorias
    .filter((c) => !hidden.has(c.slug))
    .slice()
    .sort((a, b) => {
      const fa = featured.has(a.slug) ? 0 : 1;
      const fb = featured.has(b.slug) ? 0 : 1;
      if (fa !== fb) return fa - fb;
      const pa = posicion(a.slug);
      const pb = posicion(b.slug);
      if (pa !== pb) return pa - pb;
      return a.name.localeCompare(b.name);
    });
}

// Ids de productos destacados elegidos en el editor (vacío = usar el flag featured).
export function idsDestacados(cfg: StorefrontCatalogoConfig | null | undefined): string[] {
  return Array.isArray(cfg?.featuredProducts) ? cfg!.featuredProducts!.filter((x) => typeof x === "string" && x) : [];
}

// Reordena una lista de productos para que respete el orden de `ids` elegido.
export function ordenarPorIds<T extends { id: string }>(items: T[], ids: string[]): T[] {
  if (!ids.length) return items;
  const pos = new Map(ids.map((id, i) => [id, i]));
  return items.slice().sort((a, b) => (pos.get(a.id) ?? 9999) - (pos.get(b.id) ?? 9999));
}
