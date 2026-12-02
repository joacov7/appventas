import { NextRequest, NextResponse } from "next/server";
import { isAdmin, getSesion } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";
import { z } from "zod";

type Params = { params: Promise<{ id: string }> };

const paymentSchema = z.object({
  medium: z.enum(["TRANSFERENCIA", "EFECTIVO", "OTRO"]),
  idempotencyKey: z.string().uuid(),
  amount: z.number().finite().positive(),
  paidAt: z.string().datetime({ offset: true }),
  reference: z.string().trim().max(180).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export async function GET(_req: NextRequest, { params }: Params) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Sin autorización" }, { status: 403 });
  }
  const { id } = await params;
  try {
    await ensureSchema("deposito", "ordenes");
    const rows = await prisma.$queryRawUnsafe(
      `SELECT id, medium, amount::float AS amount, paid_at, reference, notes,
              status, confirmed_by, created_at, voided_at, voided_by, void_reason
         FROM wholesale_manual_payments
        WHERE order_id = $1
        ORDER BY paid_at DESC, created_at DESC`,
      id
    );
    return NextResponse.json(rows);
  } catch (error) {
    console.error("[WHOLESALE_PAYMENT_LIST]", error);
    return NextResponse.json({ error: "No se pudieron consultar los pagos mayoristas" }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: Params) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Sin autorización" }, { status: 403 });
  }
  const { id } = await params;
  try {
    await ensureSchema("deposito", "ordenes");
    const input = paymentSchema.parse(await req.json());
    const session = await getSesion();
    if (!session) return NextResponse.json({ error: "Sesión inválida" }, { status: 401 });

    const payment = await prisma.$transaction(async (tx) => {
      const orders: any[] = await tx.$queryRawUnsafe(
        "SELECT id, channel, status FROM orders WHERE id = $1 FOR UPDATE",
        id
      );
      if (!orders.length) throw new Error("ORDER_NOT_FOUND");
      if (orders[0].channel !== "mayorista") throw new Error("NOT_WHOLESALE");
      if (["CANCELLED", "REFUNDED"].includes(orders[0].status)) throw new Error("ORDER_CLOSED");

      const settlements: any[] = await tx.$queryRawUnsafe(
        "SELECT total FROM wholesale_order_settlements WHERE order_id = $1 FOR UPDATE",
        id
      );
      if (!settlements.length) throw new Error("SETTLEMENT_NOT_FOUND");

      const duplicate: any[] = await tx.$queryRawUnsafe(
        "SELECT id, medium, amount::float AS amount, paid_at, reference, notes, status, confirmed_by, created_at FROM wholesale_manual_payments WHERE order_id = $1 AND idempotency_key = $2",
        id, input.idempotencyKey
      );
      if (duplicate[0]) {
        const current: any[] = await tx.$queryRawUnsafe(
          "SELECT COALESCE(SUM(amount), 0)::numeric AS paid FROM wholesale_manual_payments WHERE order_id = $1 AND status = 'CONFIRMED'",
          id
        );
        const paidNow = Number(current[0]?.paid ?? 0);
        const totalNow = Number(settlements[0].total);
        return { payment: duplicate[0], paid: paidNow, total: totalNow, remaining: Math.max(0, totalNow - paidNow), settlementStatus: paidNow >= totalNow - 0.01 ? "PAID" : paidNow > 0 ? "PARTIAL" : "PENDING" };
      }

      const totals: any[] = await tx.$queryRawUnsafe(
        "SELECT COALESCE(SUM(amount), 0)::numeric AS paid FROM wholesale_manual_payments WHERE order_id = $1 AND status = 'CONFIRMED'",
        id
      );
      const paid = Number(totals[0]?.paid ?? 0);
      const total = Number(settlements[0].total);
      const amount = Math.round((input.amount + Number.EPSILON) * 100) / 100;
      const remaining = Math.round((total - paid + Number.EPSILON) * 100) / 100;
      if (amount > remaining + 0.001) throw new Error("PAYMENT_EXCEEDS_BALANCE");

      const inserted: any[] = await tx.$queryRawUnsafe(
        `INSERT INTO wholesale_manual_payments
          (order_id, medium, amount, paid_at, reference, notes, status, confirmed_by, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, 'CONFIRMED', $7, $8)
         RETURNING id, medium, amount::float AS amount, paid_at, reference, notes,
                   status, confirmed_by, created_at`,
        id, input.medium, amount, new Date(input.paidAt), input.reference ?? null,
        input.notes ?? null, session.sub, input.idempotencyKey
      );
      const newPaid = Math.round((paid + amount + Number.EPSILON) * 100) / 100;
      const newStatus = newPaid >= total - 0.01 ? "PAID" : newPaid > 0 ? "PARTIAL" : "PENDING";
      await tx.$executeRawUnsafe(
        "UPDATE wholesale_order_settlements SET status = $2, updated_at = now() WHERE order_id = $1",
        id, newStatus
      );
      return { payment: inserted[0], paid: newPaid, total, remaining: Math.max(0, total - newPaid), settlementStatus: newStatus };
    });
    return NextResponse.json(payment, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: error.issues }, { status: 400 });
    if (error instanceof Error) {
      const errors: Record<string, { status: number; message: string }> = {
        ORDER_NOT_FOUND: { status: 404, message: "Pedido no encontrado" },
        NOT_WHOLESALE: { status: 409, message: "El pedido no pertenece al canal mayorista" },
        ORDER_CLOSED: { status: 409, message: "No se pueden registrar pagos en un pedido cancelado o reembolsado" },
        SETTLEMENT_NOT_FOUND: { status: 409, message: "El pedido todavía no tiene liquidación final; cerrá la preparación primero" },
        PAYMENT_EXCEEDS_BALANCE: { status: 409, message: "El importe supera el saldo pendiente de la liquidación" },
      };
      const known = errors[error.message];
      if (known) return NextResponse.json({ error: known.message }, { status: known.status });
    }
    console.error("[WHOLESALE_PAYMENT_CREATE]", error);
    return NextResponse.json({ error: "No se pudo registrar el pago mayorista" }, { status: 500 });
  }
}
