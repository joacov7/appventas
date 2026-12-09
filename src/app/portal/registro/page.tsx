export const dynamic = "force-dynamic";

import { loadStoreConfig } from "@/lib/store-config";
import { RegistroForm } from "./RegistroForm";

const THEME_DEFAULT = { primary: "#047857", secondary: "#ecfdf5", background: "#ffffff", text: "#111827", cardText: "#111827" };

// Config cargada en el servidor: sin "flash" de la marca genérica antes del fetch.
export default async function PortalRegistroPage() {
  const cfg = await loadStoreConfig().catch(() => null);
  const w = cfg?.storefrontWholesale ?? {};
  const initial = {
    storeName: cfg?.storeName || "Regionales por Mayor",
    logo: (w.logoUrl ?? cfg?.logoUrl ?? null) as string | null,
    theme: { ...THEME_DEFAULT, ...(w.theme ?? {}) },
  };
  return <RegistroForm initial={initial} />;
}
