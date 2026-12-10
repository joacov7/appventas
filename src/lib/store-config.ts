import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";

// Config pública de la tienda (guardada en catalog_config 'store_config').
export interface StoreConfig {
  storeName: string;
  modoMayorista: boolean;   // tienda en modo mayorista: sin pago/envío online
  pedidoMinimo: number;     // monto mínimo para enviar un pedido (0 = sin mínimo)
  logoUrl?: string | null;
  storefront?: any;
  storefrontWholesale?: any;
  storefrontManagement?: { retail: { enabled: boolean }; wholesale: { enabled: boolean; loginRequired?: boolean }; primary: "minorista" | "mayorista" };
  [k: string]: any;
}

export async function loadStoreConfig(): Promise<StoreConfig> {
  try {
    await ensureSchema("config");
    const [rows, designRows, wholesaleRows, managementRows]: any[][] = await Promise.all([
      (prisma as any).$queryRawUnsafe(`SELECT config FROM catalog_config WHERE tipo = 'store_config'`),
      (prisma as any).$queryRawUnsafe(`SELECT config FROM catalog_config WHERE tipo = 'storefront_published'`),
      (prisma as any).$queryRawUnsafe(`SELECT config FROM catalog_config WHERE tipo = 'storefront_wholesale_published'`),
      (prisma as any).$queryRawUnsafe(`SELECT config FROM catalog_config WHERE tipo = 'storefront_management'`),
    ]);
    const c = rows[0]?.config ?? {};
    const storefront = designRows[0]?.config ?? null;
    const storefrontWholesale = wholesaleRows[0]?.config ?? null;
    const storefrontManagement = managementRows[0]?.config ?? { retail: { enabled: true }, wholesale: { enabled: true, loginRequired: true }, primary: "minorista" };
    return {
      storeName: c.storeName || "Regionales por Mayor",
      modoMayorista: c.modoMayorista === true,
      pedidoMinimo: Number(c.pedidoMinimo) || 0,
      logoUrl: c.logoUrl ?? null,
      ...c,
      storefront,
      storefrontWholesale,
      storefrontManagement,
    };
  } catch {
    return { storeName: "Regionales por Mayor", modoMayorista: false, pedidoMinimo: 0, storefront: null, storefrontWholesale: null, storefrontManagement: { retail: { enabled: true }, wholesale: { enabled: true, loginRequired: true }, primary: "minorista" } };
  }
}
