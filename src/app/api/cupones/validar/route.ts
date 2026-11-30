import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

const couponValidationSchema = z.object({
  code: z.string().trim().min(1).max(64),
  subtotal: z.number().finite().nonnegative().max(1_000_000_000),
});

export async function POST(req: NextRequest) {
  try {
    const parsed = couponValidationSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Código o subtotal inválido" }, { status: 400 });
    }
    const { code, subtotal } = parsed.data;
    const coupon = await prisma.coupon.findUnique({ where: { code: code.toUpperCase() } });

    if (!coupon || !coupon.active) {
      return NextResponse.json({ error: "Código inválido" }, { status: 404 });
    }
    if (coupon.expiresAt && coupon.expiresAt < new Date()) {
      return NextResponse.json({ error: "Código vencido" }, { status: 400 });
    }
    if (coupon.maxUses !== null && coupon.uses >= coupon.maxUses) {
      return NextResponse.json({ error: "Código agotado" }, { status: 400 });
    }
    if (coupon.minAmount && subtotal < Number(coupon.minAmount)) {
      return NextResponse.json({
        error: `Monto mínimo $${Number(coupon.minAmount).toLocaleString("es-AR")}`,
      }, { status: 400 });
    }

    const discount = coupon.type === "PERCENT"
      ? (subtotal * Number(coupon.value)) / 100
      : Math.min(Number(coupon.value), subtotal);

    return NextResponse.json({
      id: coupon.id,
      code: coupon.code,
      type: coupon.type,
      value: Number(coupon.value),
      discount: Math.round(discount),
    });
  } catch {
    return NextResponse.json({ error: "Error al validar" }, { status: 500 });
  }
}
