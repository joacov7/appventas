import { isAdmin } from "@/lib/admin-auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";

import { z } from "zod";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  
  const { id } = await params;

  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      items: {
        include: {
          product: { select: { name: true, slug: true, imageUrls: true } },
          variant: { select: { name: true } },
        },
      },
      transactions: { orderBy: { createdAt: "desc" } },
    },
  });

  if (!order) return NextResponse.json({ error: "Orden no encontrada" }, { status: 404 });

  // Solo un admin puede ver la orden por ahora
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Sin autorización" }, { status: 403 });
  }

  return NextResponse.json(order);
}

const updateSchema = z.object({
  status: z.enum(["PENDING", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED", "REFUNDED"]),
});

export async function PATCH(req: NextRequest, { params }: Params) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Sin autorización" }, { status: 403 });
  }
  const { id } = await params;
  try {
    const { status } = updateSchema.parse(await req.json());
    if (status === "CANCELLED" || status === "REFUNDED") {
      await ensureSchema("deposito", "ordenes");
      const order = await prisma.$transaction(async (tx) => {
        const current: any[] = await tx.$queryRawUnsafe(
          "SELECT id, status, channel FROM orders WHERE id = $1 FOR UPDATE",
          id
        );
        if (!current.length) throw new Error("ORDER_NOT_FOUND");
        if (current[0].channel === "mayorista") {
          const pagos: any[] = await tx.$queryRawUnsafe(
            "SELECT COUNT(*)::int AS cantidad FROM wholesale_manual_payments WHERE order_id = $1 AND status = 'CONFIRMED'",
            id
          );
          if (Number(pagos[0]?.cantidad ?? 0) > 0) throw new Error("WHOLESALE_PAYMENTS_MUST_BE_VOIDED");
        }
        const updated = await tx.order.update({ where: { id }, data: { status } });
        // Sólo se liberan reservas que aún no se convirtieron en salida física.
        // Las reservas CONSUMED representan mercadería ya despachada.
        await tx.$executeRawUnsafe(
          `UPDATE stock_reservations
              SET status = 'RELEASED', reserved_qty = 0, released_at = now(), updated_at = now()
            WHERE order_id = $1 AND status = 'RESERVED'`,
          id
        );
        await tx.$executeRawUnsafe(
          `UPDATE pedido_preparacion
              SET estado = 'cancelado', updated_at = now()
            WHERE order_id = $1 AND estado <> 'despachado'`,
          id
        );
        return updated;
      });
      return NextResponse.json(order);
    }
    const order = await prisma.order.update({ where: { id }, data: { status } });
    return NextResponse.json(order);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    if (error instanceof Error && error.message === "ORDER_NOT_FOUND") {
      return NextResponse.json({ error: "Orden no encontrada" }, { status: 404 });
    }
    if (error instanceof Error && error.message === "WHOLESALE_PAYMENTS_MUST_BE_VOIDED") {
      return NextResponse.json({ error: "Antes de cancelar o reembolsar, anulá los cobros mayoristas confirmados con su motivo y trazabilidad." }, { status: 409 });
    }
    return NextResponse.json({ error: "Error al actualizar orden" }, { status: 500 });
  }
}
