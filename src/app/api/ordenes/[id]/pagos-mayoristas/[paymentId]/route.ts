import { NextRequest, NextResponse } from "next/server";
import { isAdmin, getSesion } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";
import { z } from "zod";

type Params = { params: Promise<{ id: string; paymentId: string }> };
const schema = z.object({ reason: z.string().trim().min(3).max(500) });

export async function PATCH(req: NextRequest, { params }: Params) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sin autorización" }, { status: 403 });
  const { id, paymentId } = await params;
  try {
    const { reason } = schema.parse(await req.json());
    const session = await getSesion();
    if (!session) return NextResponse.json({ error: "Sesión inválida" }, { status: 401 });
    await ensureSchema("deposito", "ordenes");
    const result = await prisma.$transaction(async (tx) => {
      const orders: any[] = await tx.$queryRawUnsafe(
        "SELECT id, channel, status FROM orders WHERE id = $1 FOR UPDATE", id
      );
      if (!orders.length) throw new Error("ORDER_NOT_FOUND");
      if (orders[0].channel !== "mayorista") throw new Error("NOT_WHOLESALE");
      if (["SHIPPED", "DELIVERED"].includes(orders[0].status)) throw new Error("ORDER_ALREADY_SHIPPED");
      if (["SHIPPED", "DELIVERED"].includes(orders[0].status)) throw new Error("ORDER_ALREADY_SHIPPED");
      const payments: any[] = await tx.$queryRawUnsafe(
        "SELECT id, status FROM wholesale_manual_payments WHERE id = $1 AND order_id = $2 FOR UPDATE",
        paymentId, id
      );
      if (!payments.length) throw new Error("PAYMENT_NOT_FOUND");
      if (payments[0].status === "VOIDED") throw new Error("PAYMENT_ALREADY_VOIDED");
      await tx.$executeRawUnsafe(
        `UPDATE wholesale_manual_payments
            SET status = 'VOIDED', voided_at = now(), voided_by = $3, void_reason = $4
          WHERE id = $1 AND order_id = $2`,
        paymentId, id, session.sub, reason
      );
      const settlements: any[] = await tx.$queryRawUnsafe(
        "SELECT total FROM wholesale_order_settlements WHERE order_id = $1 FOR UPDATE", id
      );
      if (!settlements.length) throw new Error("SETTLEMENT_NOT_FOUND");
      const sums: any[] = await tx.$queryRawUnsafe(
        "SELECT COALESCE(SUM(amount), 0)::numeric AS paid FROM wholesale_manual_payments WHERE order_id = $1 AND status = 'CONFIRMED'",
        id
      );
      const paid = Number(sums[0]?.paid ?? 0);
      const total = Number(settlements[0].total);
      const status = paid >= total - 0.01 ? "PAID" : paid > 0 ? "PARTIAL" : "PENDING";
      await tx.$executeRawUnsafe(
        "UPDATE wholesale_order_settlements SET status = $2, updated_at = now() WHERE order_id = $1",
        id, status
      );
      return { ok: true, paid, total, remaining: Math.max(0, total - paid), settlementStatus: status };
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: error.issues }, { status: 400 });
    if (error instanceof Error) {
      const errors: Record<string, { status: number; message: string }> = {
        ORDER_NOT_FOUND: { status: 404, message: "Pedido no encontrado" },
        NOT_WHOLESALE: { status: 409, message: "El pedido no pertenece al canal mayorista" },
        ORDER_ALREADY_SHIPPED: { status: 409, message: "No se puede anular un cobro después del despacho; requiere un ajuste administrativo" },
        ORDER_ALREADY_SHIPPED: { status: 409, message: "No se puede anular un cobro después del despacho; requiere un ajuste administrativo" },
        PAYMENT_NOT_FOUND: { status: 404, message: "Pago no encontrado" },
        PAYMENT_ALREADY_VOIDED: { status: 409, message: "El pago ya está anulado" },
        SETTLEMENT_NOT_FOUND: { status: 409, message: "No se encontró la liquidación del pedido" },
      };
      const known = errors[error.message];
      if (known) return NextResponse.json({ error: known.message }, { status: known.status });
    }
    console.error("[WHOLESALE_PAYMENT_VOID]", error);
    return NextResponse.json({ error: "No se pudo anular el pago" }, { status: 500 });
  }
}
