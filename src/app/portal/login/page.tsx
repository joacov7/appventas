export const dynamic = "force-dynamic";

import { loadStoreConfig } from "@/lib/store-config";
import { LoginForm } from "./LoginForm";

const THEME_DEFAULT = { primary: "#047857", secondary: "#ecfdf5", background: "#ffffff", text: "#111827", cardText: "#111827" };

// Config cargada en el servidor: el login se pinta con la marca correcta desde el
// primer render (evita el "flash" del login genérico antes del fetch del cliente).
export default async function PortalLoginPage() {
  const cfg = await loadStoreConfig().catch(() => null);
  const w = cfg?.storefrontWholesale ?? {};
  const initial = {
    storeName: cfg?.storeName || "Regionales por Mayor",
    logo: (w.logoUrl ?? cfg?.logoUrl ?? null) as string | null,
    theme: { ...THEME_DEFAULT, ...(w.theme ?? {}) },
  };
  return <LoginForm initial={initial} />;
}
