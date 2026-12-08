// Descuento por producto (oferta con cartelito). Se guarda en
// product_pricing.descuento_pct (0..90). No se acumula con cupón/tier/promos:
// un producto con descuento propio no recibe otros descuentos.

export function normalizarPct(pct: number | string | null | undefined): number {
  const p = Number(pct);
  if (!Number.isFinite(p) || p <= 0) return 0;
  return Math.min(p, 90);
}

// Aplica el descuento a un precio y redondea a entero (los precios se muestran enteros).
export function aplicarDescuento(precio: number, pct: number | string | null | undefined): number {
  const p = normalizarPct(pct);
  if (p <= 0) return Math.round(precio);
  return Math.round(precio * (1 - p / 100));
}
