export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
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
