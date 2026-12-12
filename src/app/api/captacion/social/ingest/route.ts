export const dynamic = "force-dynamic";
export const maxDuration = 60;

import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { isAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";

type Platform = "FACEBOOK" | "INSTAGRAM";
type Intent =
  | "BUYING_NOW" | "ASKING_PRICE" | "ASKING_RECOMMENDATION"
  | "LOOKING_FOR_RESELLER" | "WHOLESALE_INTEREST" | "COMPLAINT"
  | "GENERAL_INTEREST" | "IRRELEVANT" | "UNKNOWN";

const clean = (v: unknown, max = 2000) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";
const first = (...values: unknown[]) => values.map(v => clean(v)).find(Boolean) ?? "";

function classify(text: string): { intent: Intent; score: number; reasons: string[] } {
  const t = text.toLocaleLowerCase("es");
  const reasons: string[] = [];
  let intent: Intent = "UNKNOWN";
  let score = 0;

  if (/\b(comprar|quiero uno|quiero una|dónde consigo|donde consigo|donde venden|hay stock|disponible)\b/.test(t)) {
    intent = "BUYING_NOW"; score += 35; reasons.push("Consulta explícita de compra o disponibilidad");
  } else if (/\b(precio|cuánto sale|cuanto sale|cuánto cuesta|cuanto cuesta|valor)\b/.test(t)) {
    intent = "ASKING_PRICE"; score += 25; reasons.push("Consulta de precio");
  } else if (/\b(recomiendan|recomendación|recomendacion|cuál me conviene|cual me conviene)\b/.test(t)) {
    intent = "ASKING_RECOMMENDATION"; score += 15; reasons.push("Pide recomendación");
  } else if (/\b(revendedor|revender|distribuidor|mayorista|por mayor)\b/.test(t)) {
    intent = "WHOLESALE_INTEREST"; score += 20; reasons.push("Interés mayorista o de reventa");
  } else if (/\b(venden en|punto de venta|local que venda|comercio que venda)\b/.test(t)) {
    intent = "LOOKING_FOR_RESELLER"; score += 15; reasons.push("Busca un punto de venta");
  } else if (/\b(malo|mala calidad|no funciona|reclamo|devolución|devolucion)\b/.test(t)) {
    intent = "COMPLAINT"; reasons.push("Posible reclamo: requiere revisión cuidadosa");
  } else if (t.length > 0) {
    intent = "GENERAL_INTEREST"; score += 5; reasons.push("Interacción relacionada, intención no explícita");
  }

  if (/\b(mate|mates|bombilla|bombillas|termo|matera|materas|tabla|cuchillo|cuchillería|cuchilleria)\b/.test(t)) {
    score += 10; reasons.push("Menciona una categoría comercial");
  }
  if (intent === "IRRELEVANT") score -= 30;
  return { intent, score: Math.max(0, Math.min(100, score)), reasons };
}

export async function POST(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });

  try {
    const body = await req.json();
    const platform = clean(body.platform, 20).toUpperCase() as Platform;
    if (platform !== "FACEBOOK" && platform !== "INSTAGRAM") {
      return NextResponse.json({ error: "Plataforma inválida." }, { status: 400 });
    }
    if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 100) {
      return NextResponse.json({ error: "Enviá entre 1 y 100 comentarios por lote." }, { status: 400 });
    }

    await ensureSchema("captacion");
    const sourceActor = clean(body.sourceActor, 120) || "manual-normalized-import";
    let created = 0;
    let updated = 0;
    let skipped = 0;

    for (const raw of body.items) {
      if (!raw || typeof raw !== "object") { skipped++; continue; }
      const item = raw as Record<string, unknown>;
      const externalCommentId = first(item.externalCommentId, item.commentId, item.id, item.pk);
      const sourcePostUrl = first(item.sourcePostUrl, item.postUrl, item.permalink, item.url);
      const commentText = first(item.commentText, item.text, item.message, item.content);
      if (!externalCommentId || !sourcePostUrl || !commentText) { skipped++; continue; }

      const authorHandle = first(item.authorHandle, item.username, item.ownerUsername, item.authorUsername) || null;
      const authorName = first(item.authorName, item.fullName, item.ownerFullName, item.name) || null;
      const profileUrl = first(item.profileUrl, item.authorUrl) || (authorHandle ? `https://${platform === "INSTAGRAM" ? "www.instagram.com" : "www.facebook.com"}/${authorHandle.replace(/^@/, "")}` : null);
      const sourcePostId = first(item.sourcePostId, item.postId) || null;
      const externalAuthorId = first(item.externalAuthorId, item.authorId, item.ownerId) || null;
      const dateValue = first(item.commentCreatedAt, item.timestamp, item.createdAt, item.date);
      const parsedDate = dateValue ? new Date(dateValue) : null;
      const commentCreatedAt = parsedDate && Number.isFinite(parsedDate.getTime()) ? parsedDate : null;
      const result = classify(commentText);
      const id = randomUUID();
      const now = new Date();

      const rows: any[] = await (prisma as any).$queryRawUnsafe(
        `INSERT INTO social_prospects
          (id, platform, "externalAuthorId", "authorHandle", "authorName", "profileUrl",
           "sourcePostUrl", "sourcePostId", "externalCommentId", "commentText", "commentCreatedAt",
           intent, score, "scoreReasons", status, "contactPermission", "sourceActor", "createdAt", "updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,'NEW','NOT_GRANTED',$15,$16,$16)
         ON CONFLICT (platform, "externalCommentId") DO UPDATE SET
           "commentText" = EXCLUDED."commentText",
           "sourcePostUrl" = EXCLUDED."sourcePostUrl",
           "authorHandle" = COALESCE(EXCLUDED."authorHandle", social_prospects."authorHandle"),
           "authorName" = COALESCE(EXCLUDED."authorName", social_prospects."authorName"),
           "profileUrl" = COALESCE(EXCLUDED."profileUrl", social_prospects."profileUrl"),
           "commentCreatedAt" = COALESCE(EXCLUDED."commentCreatedAt", social_prospects."commentCreatedAt"),
           intent = CASE WHEN social_prospects.status IN ('DO_NOT_CONTACT','DISMISSED','WON','LOST') THEN social_prospects.intent ELSE EXCLUDED.intent END,
           score = CASE WHEN social_prospects.status IN ('DO_NOT_CONTACT','DISMISSED','WON','LOST') THEN social_prospects.score ELSE EXCLUDED.score END,
           "scoreReasons" = CASE WHEN social_prospects.status IN ('DO_NOT_CONTACT','DISMISSED','WON','LOST') THEN social_prospects."scoreReasons" ELSE EXCLUDED."scoreReasons" END,
           "updatedAt" = EXCLUDED."updatedAt"
         RETURNING (xmax = 0) AS inserted`,
        id, platform, externalAuthorId, authorHandle, authorName, profileUrl,
        sourcePostUrl, sourcePostId, externalCommentId, commentText, commentCreatedAt,
        result.intent, result.score, JSON.stringify(result.reasons), sourceActor, now
      );
      if (rows[0]?.inserted) created++; else updated++;
    }

    return NextResponse.json({ ok: true, received: body.items.length, created, updated, skipped });
  } catch (error) {
    console.error("[captacion-social-ingest]", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "No se pudo procesar el lote de comentarios." }, { status: 500 });
  }
}
