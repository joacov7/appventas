export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { loadBotMenu, saveBotMenu, type BotMenuConfig } from "@/lib/bot-config";

export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  return NextResponse.json(await loadBotMenu());
}

export async function POST(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  try {
    const body = await req.json() as BotMenuConfig;
    await saveBotMenu(body);
    return NextResponse.json({ ok: true, menu: await loadBotMenu() });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "No se pudo guardar el menú" }, { status: 400 });
  }
}
