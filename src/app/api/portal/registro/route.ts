export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { registrarCliente } from "@/lib/services/clientes.service";
import { enviarAlertaTelegram } from "@/lib/telegram";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";

export async function POST(req: NextRequest) {
  await ensureSchema("config");
  const storeRows: any[] = await (prisma as any).$queryRawUnsafe("SELECT config FROM catalog_config WHERE tipo = $1", "storefront_management");
  if (storeRows[0]?.config?.wholesale?.enabled === false) return NextResponse.json({ error: "La tienda mayorista está temporalmente desactivada." }, { status: 403 });
  const body = await req.json();
  const r = await registrarCliente(body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  // Aviso al dueño para que apruebe la cuenta.
  enviarAlertaTelegram(
    `🆕 <b>Nuevo cliente mayorista</b>\n${body.empresa ? `Empresa: ${body.empresa}\n` : ""}${body.nombre ? `Nombre: ${body.nombre}\n` : ""}Email: ${body.email}\n\nAprobalo en Admin → Clientes mayoristas.`
  ).catch(() => {});
  return NextResponse.json({ ok: true });
}
