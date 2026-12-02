export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { isAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";

const ENUMS = {
  platform: ["FACEBOOK", "INSTAGRAM"],
  status: ["NEW", "REVIEWED", "QUALIFIED", "CONTACT_APPROVED", "CONTACTED", "REPLIED", "WON", "LOST", "DISMISSED", "DO_NOT_CONTACT"],
  intent: ["BUYING_NOW", "ASKING_PRICE", "ASKING_RECOMMENDATION", "LOOKING_FOR_RESELLER", "WHOLESALE_INTEREST", "COMPLAINT", "GENERAL_INTEREST", "IRRELEVANT", "UNKNOWN"],
  segment: ["RETAIL_BUYER", "RESELLER", "RETAIL_STORE", "WHOLESALER", "MAKER", "UNKNOWN"],
} as const;

export async function GET(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });

  try {
    await ensureSchema("captacion");
    const sp = req.nextUrl.searchParams;
    const conditions: string[] = [];
    const args: unknown[] = [];
    const add = (column: string, value: string | null, allowed: readonly string[]) => {
      if (!value || !allowed.includes(value)) return;
      args.push(value);
      conditions.push(`"${column}" = $${args.length}`);
    };

    add("platform", sp.get("platform"), ENUMS.platform);
    add("status", sp.get("status"), ENUMS.status);
    add("intent", sp.get("intent"), ENUMS.intent);
    add("segment", sp.get("segment"), ENUMS.segment);
    const q = (sp.get("q") ?? "").trim().slice(0, 120);
    if (q) {
      args.push(`%${q.replace(/[\\%_]/g, "\\$&")}%`);
      conditions.push(`("commentText" ILIKE $${args.length} OR "authorName" ILIKE $${args.length} OR "authorHandle" ILIKE $${args.length})`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const limit = Math.min(Math.max(Number(sp.get("limit")) || 50, 1), 100);
    const offset = Math.max(Number(sp.get("offset")) || 0, 0);
    const rows = await (prisma as any).$queryRawUnsafe(
      `SELECT id, platform, "authorHandle", "authorName", "profileUrl", "sourcePostUrl",
              "commentText", "commentCreatedAt", intent, segment, score, "scoreReasons",
              "detectedProducts", "aiSummary", "suggestedReply", status, "contactPermission",
              "createdAt", "updatedAt"
       FROM social_prospects ${where}
       ORDER BY score DESC, "commentCreatedAt" DESC NULLS LAST, "createdAt" DESC
       LIMIT ${limit} OFFSET ${offset}`,
      ...args
    );
    const countRows = await (prisma as any).$queryRawUnsafe(
      `SELECT COUNT(*)::int AS total FROM social_prospects ${where}`,
      ...args
    );
    return NextResponse.json({ items: rows, total: Number(countRows[0]?.total ?? 0), limit, offset });
  } catch (error) {
    console.error("[captacion-social-list]", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "No se pudo consultar la bandeja social." }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 401 });
  try {
    const body = await req.json();
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const status = typeof body.status === "string" ? body.status : "";
    if (!id || !ENUMS.status.includes(status as (typeof ENUMS.status)[number])) {
      return NextResponse.json({ error: "Prospecto o estado inválido." }, { status: 400 });
    }
    await ensureSchema("captacion");
    const rows: any[] = await (prisma as any).$queryRawUnsafe(
      `UPDATE social_prospects SET status = $2, "updatedAt" = NOW()
       WHERE id = $1 RETURNING id, status`,
      id, status
    );
    if (!rows.length) return NextResponse.json({ error: "Prospecto no encontrado." }, { status: 404 });
    await (prisma as any).$executeRawUnsafe(
      `INSERT INTO social_prospect_events (id, "prospectId", type, note, "createdAt")
       VALUES ($1,$2,'STATUS_CHANGED',$3,NOW())`,
      randomUUID(), id, `Estado actualizado a ${status}`
    );
    return NextResponse.json({ ok: true, item: rows[0] });
  } catch (error) {
    console.error("[captacion-social-update]", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "No se pudo actualizar el prospecto." }, { status: 500 });
  }
}
