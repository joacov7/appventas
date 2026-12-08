"use client";

import Image from "next/image";
import Link from "next/link";
import { ShoppingCart, Eye, Flame } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { formatPrice, formatCuotas } from "@/lib/utils";
import { useCartStore } from "@/store/cartStore";
import { useViewers } from "@/hooks/useViewers";
import type { ProductPublic } from "@/types/product";

interface ProductCardProps {
  product: ProductPublic;
  canal?: "minorista" | "mayorista";
}

const LOW_STOCK_THRESHOLD = 5;

export function ProductCard({ product, canal = "minorista" }: ProductCardProps) {
  const addItem = useCartStore((s) => s.addItem);
  const viewers = useViewers(product.id);


  const mainVariant = product.variants.find((variant) => variant.stock > 0) ?? product.variants[0];
  const prices = product.variants.map((v) => v.channelPrice).filter((price): price is number => price != null && Number.isFinite(price) && price > 0);
  const minPrice = prices.length > 0 ? Math.min(...prices) : null;
  const hasStock = product.variants.some((v) => v.stock > 0);
  const minStock = product.variants.filter((v) => v.stock > 0).reduce((min, v) => Math.min(min, v.stock), Infinity);
  const isLowStock = hasStock && minStock <= LOW_STOCK_THRESHOLD;
  const mainImage = product.imageUrls[0] ?? "/images/placeholder.png";
  const cuotas = minPrice !== null ? formatCuotas(minPrice) : null;

  function handleAddToCart() {
    if (!mainVariant || mainVariant.stock <= 0) return;
    addItem({
      variantId: mainVariant.id,
      productId: product.id,
      productName: product.name,
      variantName: mainVariant.name,
      price: mainVariant.channelPrice ?? 0,
      canal,
      imageUrl: mainVariant.imageUrl ?? product.imageUrls[0] ?? null,
      stock: mainVariant.stock,
      slug: product.slug,
    });
  }

  return (
    <article className="group relative flex flex-col bg-white rounded-2xl overflow-hidden border border-gray-100 shadow-sm hover:shadow-md transition-shadow">
      <Link href={`/producto/${product.slug}${canal === "mayorista" ? "?canal=mayorista" : ""}`} className="relative block">
        {/* Imagen */}
        <div className="relative aspect-square overflow-hidden bg-white">
          <Image
            src={mainImage}
            alt={product.name}
            fill
            className="object-contain p-2 group-hover:scale-105 transition-transform duration-300"
            sizes="(max-width: 768px) 50vw, (max-width: 1200px) 33vw, 25vw"
          />

          {/* Badges superiores */}
          <div className="absolute top-2 left-2 flex flex-col gap-1 pointer-events-none">
            {product.descuentoPct ? (
              <span className="flex items-center gap-1 bg-rose-600 text-white text-xs font-bold px-2 py-0.5 rounded-full">
                {Math.round(product.descuentoPct)}% OFF
              </span>
            ) : null}
            {product.featured && <Badge variant="success">Destacado</Badge>}
            {isLowStock && (
              <span className="flex items-center gap-1 bg-orange-500 text-white text-xs font-bold px-2 py-0.5 rounded-full">
                <Flame size={10} /> ¡Últimos {minStock}!
              </span>
            )}
          </div>

          {/* Sin stock overlay */}
          {!hasStock && (
            <div className="absolute inset-0 bg-white/70 flex items-center justify-center pointer-events-none">
              <Badge variant={product.variants.length > 0 ? "danger" : "warning"}>
                {product.variants.length > 0 ? "Sin stock" : "Consultar disponibilidad"}
              </Badge>
            </div>
          )}

          {/* Viewers (oculto en modo mayorista) */}
          {hasStock && canal === "minorista" && (
            <div className="absolute bottom-2 right-2 flex items-center gap-1 bg-black/50 text-white text-xs px-2 py-0.5 rounded-full backdrop-blur-sm pointer-events-none">
              <Eye size={10} /> {viewers} viendo
            </div>
          )}
          {product.imageUrls.length > 1 && (
            <div className="absolute bottom-2 left-2 bg-black/50 text-white text-[10px] font-medium px-1.5 py-0.5 rounded-md pointer-events-none">
              1 / {product.imageUrls.length}
            </div>
          )}
        </div>
      </Link>

      {/* Info */}
      <div className="flex flex-1 flex-col gap-1.5 p-2.5 sm:p-4">
        {product.category && (
          <span className="text-xs text-gray-400 uppercase tracking-wide">{product.category.name}</span>
        )}
        <h3 className="min-h-10 text-sm font-semibold leading-snug text-gray-900 line-clamp-2 sm:text-base">
          <Link href={`/producto/${product.slug}`} className="hover:text-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-600 rounded-sm">
            {product.name}
          </Link>
        </h3>

        <div className="mt-auto pt-2 space-y-1.5">
          <div className="flex items-center justify-between">
            <div className="min-w-0">
              {minPrice !== null && product.descuentoPct && product.channelPriceOriginal ? (
                <p className="text-xs text-gray-400 line-through leading-none">{formatPrice(product.channelPriceOriginal)}</p>
              ) : null}
              <p className="text-base font-bold text-emerald-700 sm:text-lg">
                {product.variants.length > 1 && "Desde "}
                {minPrice !== null ? formatPrice(minPrice) : "Consultar precio"}
              </p>
            </div>
            <Button
              size="sm"
              onClick={handleAddToCart}
              disabled={!hasStock || !mainVariant || mainVariant.channelPrice == null || mainVariant.channelPrice <= 0}
              aria-label={`Agregar ${product.name} al carrito`}
            >
              <ShoppingCart size={15} />
            </Button>
          </div>

          {/* Cuotas (ocultas en modo mayorista) */}
          {cuotas && hasStock && canal === "minorista" && (
            <p className="text-xs text-gray-500">
              {cuotas.cuotas}x {cuotas.valorCuota}{" "}
              <span className="text-emerald-600 font-medium">sin interés</span>
            </p>
          )}
        </div>
      </div>
    </article>
  );
}
