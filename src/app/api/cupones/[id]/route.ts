import { isAdmin } from "@/lib/admin-auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

const patchSchema = z.object({
  code: z.string().min(1).transform((s) => s.toUpperCase()).optional(),
  type: z.enum(["PERCENT", "FIXED"]).optional(),
  value: z.number().positive().optional(),
  minAmount: z.number().nonnegative().nullable().optional(),
  maxUses: z.number().int().positive().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
  active: z.boolean().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 403 });
  const { id } = await params;
  try {
    const body = patchSchema.parse(await req.json());
    const data: Record<string, unknown> = { ...body };
    if ("expiresAt" in body) data.expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
    const coupon = await prisma.coupon.update({ where: { id }, data });
    return NextResponse.json(coupon);
  } catch (error: any) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: error.issues }, { status: 400 });
    if (error?.code === "P2025") return NextResponse.json({ error: "El cupón no existe." }, { status: 404 });
    if (error?.code === "P2002") return NextResponse.json({ error: "Ya existe un cupón con ese código." }, { status: 409 });
    return NextResponse.json({ error: "No se pudo actualizar el cupón.", detail: String(error) }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 403 });
  const { id } = await params;
  try {
    await prisma.coupon.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    if (error?.code === "P2025") return NextResponse.json({ error: "El cupón no existe." }, { status: 404 });
    // FK: el cupón ya fue usado en órdenes/reservas y no se puede borrar.
    if (error?.code === "P2003") {
      return NextResponse.json({ error: "Este cupón ya tiene usos registrados. Desactivalo en lugar de eliminarlo." }, { status: 409 });
    }
    return NextResponse.json({ error: "No se pudo eliminar el cupón.", detail: String(error) }, { status: 500 });
  }
}
