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

// ── Ficha de producto: textos y visibilidad configurables por tienda ───────────
export interface FichaBadge { label: string; sub: string; enabled: boolean }
export interface FichaProducto {
  showViewers: boolean;        // "X personas viendo esto ahora"
  showCuotas: boolean;         // "N cuotas de $X"
  showVolumePricing: boolean;  // tabla "Descuento por monto del carrito"
  showStock: boolean;          // "En stock — listo para despachar"
  stockText: string;
  showReposicion: boolean;     // "¿Lo usás seguido? Suscribite…"
  reposicionText: string;
  showBadges: boolean;         // 3 badges de confianza
  badges: FichaBadge[];        // exactamente 3
}

const BADGES_DEFAULT: FichaBadge[] = [
  { label: "Pagás en cuotas", sub: "sin interés", enabled: true },
  { label: "Envío a todo", sub: "el país", enabled: true },
  { label: "Compra", sub: "protegida", enabled: true },
];

// Default minorista: muestra todo (comportamiento histórico de la tienda pública).
export const FICHA_DEFAULT: FichaProducto = {
  showViewers: true, showCuotas: true, showVolumePricing: true,
  showStock: true, stockText: "En stock — listo para despachar",
  showReposicion: true, reposicionText: "¿Lo usás seguido? Suscribite y te avisamos cuándo reponer",
  showBadges: true, badges: BADGES_DEFAULT,
};
// Default mayorista: histórico = estos elementos no se mostraban en el portal.
export const FICHA_DEFAULT_MAYORISTA: FichaProducto = {
  ...FICHA_DEFAULT,
  showViewers: false, showCuotas: false, showVolumePricing: false, showReposicion: false, showBadges: false,
};

// Mezcla lo guardado sobre un default (según la tienda), saneando tipos.
export function sanitizeFicha(raw: any, base: FichaProducto): FichaProducto {
  const r = raw ?? {};
  const bool = (v: unknown, d: boolean) => typeof v === "boolean" ? v : d;
  const str = (v: unknown, d: string) => typeof v === "string" ? v : d;
  const badgesRaw = Array.isArray(r.badges) ? r.badges : base.badges;
  const badges: FichaBadge[] = base.badges.map((def, i) => {
    const b = badgesRaw[i] ?? {};
    return {
      label: (typeof b.label === "string" ? b.label : def.label).slice(0, 40) || def.label,
      sub: (typeof b.sub === "string" ? b.sub : def.sub).slice(0, 40),
      enabled: bool(b.enabled, def.enabled),
    };
  });
  return {
    showViewers: bool(r.showViewers, base.showViewers),
    showCuotas: bool(r.showCuotas, base.showCuotas),
    showVolumePricing: bool(r.showVolumePricing, base.showVolumePricing),
    showStock: bool(r.showStock, base.showStock),
    stockText: str(r.stockText, base.stockText).slice(0, 120) || base.stockText,
    showReposicion: bool(r.showReposicion, base.showReposicion),
    reposicionText: str(r.reposicionText, base.reposicionText).slice(0, 160) || base.reposicionText,
    showBadges: bool(r.showBadges, base.showBadges),
    badges,
  };
}
