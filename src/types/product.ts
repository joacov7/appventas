export interface ProductVariantPublic {
  id: string;
  name: string;
  sku: string;
  price: number;
  /** Precio del canal activo; null cuando falta configuración para ese canal. */
  channelPrice?: number | null;
  stock: number;
  imageUrl: string | null;
}

export interface ProductPublic {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  imageUrls: string[];
  featured: boolean;
  category: { id: string; name: string; slug: string } | null;
  variants: ProductVariantPublic[];
  /** % de descuento propio del producto (oferta). 0 o ausente = sin oferta. */
  descuentoPct?: number | null;
  /** Precio de lista del canal antes del descuento (para tachado). */
  channelPriceOriginal?: number | null;
}
