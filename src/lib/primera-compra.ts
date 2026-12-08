import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";

export interface PrimeraCompraConfig {
  enabled: boolean;
  type: "PERCENT" | "FIXED";
  value: number;
  minAmount: number | null;
}

export const PRIMERA_COMPRA_DEFAULT: PrimeraCompraConfig = {
  enabled: false,
  type: "PERCENT",
  value: 10,
  minAmount: null,
};

// Lee la config del descuento de primera compra desde catalog_config.
export async function loadPrimeraCompra(): Promise<PrimeraCompraConfig> {
  try {
    await ensureSchema("config");
    const rows = await (prisma as any).$queryRawUnsafe(
      `SELECT config FROM catalog_config WHERE tipo = 'primera_compra'`
    );
    const c = rows[0]?.config;
    if (!c) return PRIMERA_COMPRA_DEFAULT;
    return {
      enabled: c.enabled === true,
      type: c.type === "FIXED" ? "FIXED" : "PERCENT",
      value: Number(c.value) || 0,
      minAmount: c.minAmount == null ? null : Number(c.minAmount),
    };
  } catch {
    return PRIMERA_COMPRA_DEFAULT;
  }
}
