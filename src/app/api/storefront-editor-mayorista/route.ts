export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";

const DRAFT_KEY = "storefront_wholesale_draft";
const PUBLISHED_KEY = "storefront_wholesale_published";
const PREVIOUS_KEY = "storefront_wholesale_previous";

async function ensureTable() {
  await ensureSchema("config");
}

async function readConfig(key: string) {
  const rows: any[] = await (prisma as any).$queryRawUnsafe(
    "SELECT config FROM catalog_config WHERE tipo = $1", key
  );
  return rows[0]?.config ?? null;
}

async function writeConfig(key: string, config: unknown) {
  await (prisma as any).$executeRawUnsafe(`
    INSERT INTO catalog_config (tipo, config)
    VALUES ($1, $2::jsonb)
    ON CONFLICT (tipo) DO UPDATE SET config = $2::jsonb, updated_at = NOW()
  `, key, JSON.stringify(config));
}

export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  try {
    await ensureTable();
    const [draft, published, previous] = await Promise.all([readConfig(DRAFT_KEY), readConfig(PUBLISHED_KEY), readConfig(PREVIOUS_KEY)]);
    return NextResponse.json({ draft, published, previous });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "No se pudo cargar la configuración" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  try {
    const body = await req.json();
    if (!body || !["saveDraft", "publish"].includes(body.action) || !body.config || typeof body.config !== "object") {
      return NextResponse.json({ error: "Solicitud inválida" }, { status: 400 });
    }
    const config = body.config;
    if (config.heroIntervalSeconds !== undefined && (!Number.isInteger(Number(config.heroIntervalSeconds)) || Number(config.heroIntervalSeconds) < 2 || Number(config.heroIntervalSeconds) > 30)) {
      return NextResponse.json({ error: "El intervalo del slideshow debe estar entre 2 y 30 segundos" }, { status: 400 });
    }
    const validColor = (v: unknown) => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
    if (!validColor(config.theme?.primary) || !validColor(config.theme?.secondary) ||
        !validColor(config.theme?.background) || !validColor(config.theme?.text) ||
        !validColor(config.theme?.accent) ||
        (config.theme?.headerText !== undefined && !validColor(config.theme.headerText)) ||
        (config.theme?.navText !== undefined && !validColor(config.theme.navText)) ||
        (config.theme?.headingText !== undefined && !validColor(config.theme.headingText)) ||
        (config.theme?.mutedText !== undefined && !validColor(config.theme.mutedText)) ||
        (config.theme?.cardText !== undefined && !validColor(config.theme.cardText))) {
      return NextResponse.json({ error: "Revisá los colores del tema" }, { status: 400 });
    }
    if (!Array.isArray(config.menuItems) || !Array.isArray(config.heroSlides) ||
        config.menuItems.length > 12 || config.heroSlides.length > 5) {
      return NextResponse.json({ error: "La configuración excede los límites permitidos" }, { status: 400 });
    }
    const safeHref = (value: unknown) => typeof value === "string" &&
      ((value.startsWith("/") && !value.startsWith("//")) || /^https:\/\//i.test(value));
    if (config.menuItems.some((item: any) => !item || typeof item.id !== "string" ||
        typeof item.label !== "string" || item.label.length > 60 || !safeHref(item.href))) {
      return NextResponse.json({ error: "Hay enlaces de menú inválidos" }, { status: 400 });
    }
    if (config.heroSlides.some((slide: any) => !slide || typeof slide.title !== "string" ||
        typeof slide.subtitle !== "string" || typeof slide.imageUrl !== "string" ||
        (slide.imageUrl && !/^https:\/\//i.test(slide.imageUrl)) ||
        (slide.buttonUrl && !safeHref(slide.buttonUrl)))) {
      return NextResponse.json({ error: "Hay banners o enlaces inválidos" }, { status: 400 });
    }
    if (config.logoUrl !== undefined && config.logoUrl !== "" &&
        !(typeof config.logoUrl === "string" && /^https:\/\//i.test(config.logoUrl))) {
      return NextResponse.json({ error: "El logo debe ser una imagen válida (https)" }, { status: 400 });
    }
    const esListaStr = (v: unknown) => v === undefined || (Array.isArray(v) && v.every(x => typeof x === "string") && v.length <= 200);
    if (!esListaStr(config.categoryOrder) || !esListaStr(config.hiddenCategories) ||
        !esListaStr(config.featuredCategories) || !esListaStr(config.featuredProducts)) {
      return NextResponse.json({ error: "Configuración de catálogo inválida" }, { status: 400 });
    }
    if (config.ficha !== undefined && (typeof config.ficha !== "object" || config.ficha === null || Array.isArray(config.ficha))) {
      return NextResponse.json({ error: "Configuración de ficha inválida" }, { status: 400 });
    }
    await ensureTable();
    await writeConfig(DRAFT_KEY, config);
    if (body.action === "publish") {
      const currentPublished = await readConfig(PUBLISHED_KEY);
      if (currentPublished) await writeConfig(PREVIOUS_KEY, currentPublished);
      await writeConfig(PUBLISHED_KEY, config);
    }
    return NextResponse.json({ ok: true, published: body.action === "publish" });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "No se pudo guardar" }, { status: 500 });
  }
}
