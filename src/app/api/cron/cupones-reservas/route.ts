import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";
import { getMpPayment } from "@/lib/mercadopago";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret && process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "CRON_SECRET no configurado" }, { status: 503 });
  }
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await ensureSchema("ordenes");
  const candidates = await prisma.$queryRawUnsafe<{ order_id: string }[]>(
    `SELECT r.order_id
       FROM coupon_reservations r
       JOIN orders o ON o.id = r.order_id
      WHERE r.status = 'RESERVED'
        AND r.expires_at < NOW() - INTERVAL '24 hours'
        AND o.status = 'PENDING'
        AND NOT EXISTS (
          SELECT 1 FROM transactions t
           WHERE t."orderId" = r.order_id AND t."mpPaymentId" IS NOT NULL
        )
      ORDER BY r.expires_at
      LIMIT 100`
  );

  let released = 0;
  for (const candidate of candidates) {
    try {
      const didRelease = await prisma.$transaction(async (tx) => {
        // Mantener el mismo orden de locks que el webhook (orden → reserva)
        // evita deadlocks cuando el pago se aprueba mientras corre la limpieza.
        const order = await tx.$queryRawUnsafe<{ status: string }[]>(
          `SELECT status FROM orders WHERE id = $1 FOR UPDATE`,
          candidate.order_id
        );
        if (!order[0] || order[0].status !== "PENDING") return false;

        const reservation = await tx.$queryRawUnsafe<{ coupon_id: string; status: string }[]>(
          `SELECT coupon_id, status FROM coupon_reservations
            WHERE order_id = $1 FOR UPDATE`,
          candidate.order_id
        );
        if (!reservation[0] || reservation[0].status !== "RESERVED") return false;

        const payment = await tx.transaction.findFirst({
          where: { orderId: candidate.order_id, mpPaymentId: { not: null } },
          select: { id: true },
        });
        if (payment) return false;

        // Consultar también Mercado Pago: el pago puede existir aunque el webhook
        // todavía no haya persistido su mpPaymentId en nuestra base.
        // Si MP no responde, la excepción aborta esta liberación (fail closed).
        const mpPayments = await getMpPayment().search({
          options: {
            external_reference: candidate.order_id,
            sort: "date_created",
            criteria: "desc",
            limit: 20,
          },
        });
        if ((mpPayments.results?.length ?? 0) > 0) return false;

        await tx.coupon.updateMany({
          where: { id: reservation[0].coupon_id, uses: { gt: 0 } },
          data: { uses: { decrement: 1 } },
        });
        await tx.$executeRawUnsafe(
          `UPDATE coupon_reservations
              SET status = 'RELEASED', updated_at = NOW()
            WHERE order_id = $1 AND status = 'RESERVED'`,
          candidate.order_id
        );
        await tx.order.update({
          where: { id: candidate.order_id },
          data: { status: "CANCELLED" },
        });
        return true;
      });
      if (didRelease) released++;
    } catch (error) {
      console.error("[COUPON_RESERVATION_CLEANUP]", candidate.order_id, error);
    }
  }

  return NextResponse.json({ ok: true, scanned: candidates.length, released });
}
