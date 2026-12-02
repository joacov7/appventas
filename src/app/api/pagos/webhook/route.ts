import { NextRequest, NextResponse } from "next/server";
import { getMpPayment } from "@/lib/mercadopago";
import { prisma } from "@/lib/prisma";
import { ensureSchema } from "@/lib/db/schema";
import { createHmac, timingSafeEqual } from "crypto";
import type { TransactionStatus, OrderStatus } from "@prisma/client";
import { sendOrderConfirmationToCustomer, sendNewOrderNotificationToAdmin } from "@/lib/emails";

// Mapeo de estados MP → estados internos
const MP_STATUS_MAP: Record<string, TransactionStatus> = {
  approved: "APPROVED",
  pending: "PENDING",
  in_process: "IN_PROCESS",
  rejected: "REJECTED",
  cancelled: "CANCELLED",
  refunded: "REFUNDED",
};

const ORDER_STATUS_MAP: Record<TransactionStatus, OrderStatus> = {
  APPROVED: "PROCESSING",
  PENDING: "PENDING",
  IN_PROCESS: "PENDING",
  REJECTED: "PENDING",
  CANCELLED: "CANCELLED",
  REFUNDED: "REFUNDED",
};

function verifyWebhookSignature(req: NextRequest): boolean {
  const webhookSecret = process.env.MP_WEBHOOK_SECRET;
  // Sin secret: solo permitir en desarrollo — en producción rechazar (fail-closed)
  if (!webhookSecret) return process.env.NODE_ENV !== "production";

  const xSignature = req.headers.get("x-signature");
  const xRequestId = req.headers.get("x-request-id");
  const dataId = req.nextUrl.searchParams.get("data.id")?.trim().toLowerCase();

  if (!xSignature || !xRequestId || !dataId) return false;

  const parts = xSignature.split(",").map((part) => part.trim());
  const ts = parts.find((part) => part.startsWith("ts="))?.slice(3);
  const v1 = parts.find((part) => part.startsWith("v1="))?.slice(3);
  if (!ts || !v1 || !/^[a-f0-9]{64}$/i.test(v1)) return false;

  const signedTemplate = `id:${dataId};request-id:${xRequestId};ts:${ts};`;
  const expected = createHmac("sha256", webhookSecret)
    .update(signedTemplate)
    .digest();
  const received = Buffer.from(v1, "hex");

  return received.length === expected.length && timingSafeEqual(received, expected);
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();

    if (!verifyWebhookSignature(req)) {
      console.warn("[WEBHOOK] Firma inválida");
      return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
    }

    const body = JSON.parse(rawBody);
    const { type, data } = body;

    // Solo procesamos notificaciones de pagos
    if (type !== "payment") {
      return NextResponse.json({ received: true });
    }

    const paymentId = data?.id as string;
    if (!paymentId) {
      return NextResponse.json({ error: "Payment ID faltante" }, { status: 400 });
    }

    // Consultar el pago en MP para obtener el estado real
    const payment = await getMpPayment().get({ id: paymentId });

    const mpStatus = payment.status ?? "pending";
    const externalRef = payment.external_reference;

    if (!externalRef) {
      console.error("[WEBHOOK] Sin external_reference en pago", paymentId);
      return NextResponse.json({ received: true });
    }

    const order = await prisma.order.findUnique({ where: { id: externalRef } });
    if (!order) {
      console.error("[WEBHOOK] Orden inexistente para external_reference", externalRef);
      return NextResponse.json({ received: true });
    }

    // Validar el importe antes de aprobar la orden o descontar stock.
    if (mpStatus === "approved") {
      if (payment.currency_id !== "ARS") {
        console.error("[WEBHOOK] Moneda de pago inesperada", {
          paymentId, externalRef, currencyId: payment.currency_id,
        });
        return NextResponse.json({ error: "Moneda del pago no válida" }, { status: 409 });
      }
      const paidAmount = Number(payment.transaction_amount);
      const expectedAmount = Number(order.total);
      if (!Number.isFinite(paidAmount) || Math.abs(paidAmount - expectedAmount) > 0.01) {
        console.error("[WEBHOOK] Importe no coincide", {
          paymentId, externalRef, paidAmount, expectedAmount,
        });
        return NextResponse.json({ error: "Importe del pago no coincide" }, { status: 409 });
      }
    }

    await ensureSchema("marketing", "ordenes", "deposito");

    const transactionStatus: TransactionStatus =
      MP_STATUS_MAP[mpStatus] ?? "PENDING";
    const orderStatus: OrderStatus = ORDER_STATUS_MAP[transactionStatus];

    // El procesamiento del pago y el descuento de stock se confirman juntos.
    // Una notificación repetida o atrasada nunca revierte un pago aprobado.
    const shouldProcessApproved = await prisma.$transaction(async (tx) => {
      await tx.transaction.upsert({
        where: { mpPaymentId: String(paymentId) },
        create: {
          orderId: externalRef,
          mpPaymentId: String(paymentId),
          mpExternalRef: externalRef,
          status: transactionStatus === "APPROVED" ? "PENDING" : transactionStatus,
          statusDetail: payment.status_detail ?? null,
          paymentMethodId: payment.payment_method_id ?? null,
          paymentTypeId: payment.payment_type_id ?? null,
          amount: payment.transaction_amount != null ? String(payment.transaction_amount) : null,
          rawResponse: payment as object,
        },
        update: {
          statusDetail: payment.status_detail ?? null,
          rawResponse: payment as object,
        },
      });

      const storedTransaction = await tx.transaction.findUnique({
        where: { mpPaymentId: String(paymentId) },
        select: { orderId: true, status: true },
      });
      if (!storedTransaction || storedTransaction.orderId !== externalRef) {
        throw new Error("PAYMENT_ORDER_MISMATCH");
      }

      // Serializa pagos distintos asociados por error a una misma orden.
      // Sólo el primero puede aprobarla y descontar stock.
      const lockedOrder = await tx.$queryRawUnsafe<{ status: OrderStatus; channel: string | null }[]>(
        `SELECT status, channel FROM orders WHERE id = $1 FOR UPDATE`,
        externalRef
      );
      if (!lockedOrder[0]) throw new Error("ORDER_NOT_FOUND");

      // Los estados APPROVED y REFUNDED son terminales para notificaciones
      // tardías; un evento pending/rejected no puede hacer retroceder la orden.
      if (storedTransaction.status === "APPROVED" && transactionStatus !== "REFUNDED") {
        return false;
      }
      // Una primera notificación de reembolso también debe reflejarse en la orden.
      if (storedTransaction.status === "REFUNDED") {
        await tx.order.update({
          where: { id: externalRef },
          data: { status: "REFUNDED" },
        });
        return false;
      }

      if (transactionStatus === "APPROVED" && lockedOrder[0].status !== "PENDING") {
        console.error("[WEBHOOK] Pago aprobado adicional para una orden ya procesada", {
          paymentId, externalRef, orderStatus: lockedOrder[0].status,
        });
        return false;
      }

      const transition = await tx.transaction.updateMany({
        where: {
          mpPaymentId: String(paymentId),
          orderId: externalRef,
          status: transactionStatus === "REFUNDED"
            ? { in: ["APPROVED", "PENDING", "IN_PROCESS", "REJECTED", "CANCELLED"] }
            : { notIn: ["APPROVED", "REFUNDED"] },
        },
        data: {
          status: transactionStatus,
          statusDetail: payment.status_detail ?? null,
          paymentMethodId: payment.payment_method_id ?? null,
          paymentTypeId: payment.payment_type_id ?? null,
          amount: payment.transaction_amount != null ? String(payment.transaction_amount) : null,
        },
      });

      if (transition.count !== 1) return false;

      if (transactionStatus === "APPROVED") {
        const orderForStock = await tx.order.findUnique({
          where: { id: externalRef },
          include: { items: true },
        });
        if (!orderForStock) throw new Error("ORDER_NOT_FOUND");

        // Los pedidos mayoristas reservan inventario al iniciar preparación y
        // convierten esa reserva en salida física al despachar. No descontar aquí.
        // Minorista conserva el descuento al aprobarse el pago, respetando reservas B2B.
        if (lockedOrder[0].channel !== "mayorista") {
          for (const item of [...orderForStock.items].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
            // El lock de variante serializa este descuento con nuevas reservas B2B.
            const variants: any[] = await tx.$queryRawUnsafe(
              "SELECT stock FROM product_variants WHERE id = $1 FOR UPDATE",
              item.variantId
            );
            if (!variants.length) throw new Error("VARIANT_NOT_FOUND");
            const held: any[] = await tx.$queryRawUnsafe(
              "SELECT COALESCE(SUM(reserved_qty), 0)::int AS qty FROM stock_reservations WHERE variant_id = $1 AND status = 'RESERVED'",
              item.variantId
            );
            const available = Number(variants[0].stock) - Number(held[0]?.qty ?? 0);
            if (available < item.quantity) throw new Error("INSUFFICIENT_STOCK");
            const stockUpdate = await tx.productVariant.updateMany({
              where: { id: item.variantId, stock: { gte: item.quantity } },
              data: { stock: { decrement: item.quantity } },
            });
            if (stockUpdate.count !== 1) throw new Error("INSUFFICIENT_STOCK");
          }
        }
      }

      await tx.order.update({
        where: { id: externalRef },
        data: { status: orderStatus },
      });

      if (transactionStatus === "APPROVED" && lockedOrder[0].channel === "mayorista") {
        const settlement: any[] = await tx.$queryRawUnsafe(
          "SELECT total FROM wholesale_order_settlements WHERE order_id = $1 FOR UPDATE",
          externalRef
        );
        if (settlement.length) {
          const paidRows: any[] = await tx.$queryRawUnsafe(
            "SELECT COALESCE(SUM(amount), 0)::numeric AS paid FROM transactions WHERE \"orderId\" = $1 AND status = 'APPROVED'",
            externalRef
          );
          const paid = Number(paidRows[0]?.paid ?? 0);
          const total = Number(settlement[0].total);
          const paymentState = paid >= total - 0.01 && paid <= total + 0.01
            ? "PAID" : paid > total + 0.01 ? "OVERPAID" : "PARTIAL";
          await tx.$executeRawUnsafe(
            "UPDATE wholesale_order_settlements SET status = $2, updated_at = now() WHERE order_id = $1",
            externalRef, paymentState
          );
        }
      }

      if (orderStatus === "CANCELLED" || orderStatus === "REFUNDED") {
        await tx.$executeRawUnsafe(
          `UPDATE stock_reservations
              SET status = 'RELEASED', reserved_qty = 0, released_at = now(), updated_at = now()
            WHERE order_id = $1 AND status = 'RESERVED'`,
          externalRef
        );
        await tx.$executeRawUnsafe(
          `UPDATE pedido_preparacion
              SET estado = 'cancelado', updated_at = now()
            WHERE order_id = $1 AND estado <> 'despachado'`,
          externalRef
        );
      }

      if (transactionStatus === "APPROVED") {
        // Una reserva de cupón pasa a consumida sólo cuando el pago se aprueba.
        await tx.$executeRawUnsafe(
          `UPDATE coupon_reservations
              SET status = 'CONSUMED', updated_at = NOW()
            WHERE order_id = $1 AND status = 'RESERVED'`,
          externalRef
        );

        // El referido se contabiliza sólo cuando el pago queda aprobado.
        // La clave única por order_id evita duplicar usos ante webhooks repetidos.
        const pendingReferral = await tx.$queryRawUnsafe<{
          codigo: string;
          email_comprador: string | null;
          descuento_pct: number;
        }[]>(
          `SELECT codigo, email_comprador, descuento_pct
             FROM referido_pedidos WHERE order_id = $1
             FOR UPDATE`,
          externalRef
        );
        if (pendingReferral[0]) {
          const referral = pendingReferral[0];
          await tx.$executeRawUnsafe(
            `INSERT INTO referido_usos (codigo, email_comprador, order_id, descuento_pct)
             VALUES ($1, $2, $3, $4)`,
            referral.codigo, referral.email_comprador, externalRef, referral.descuento_pct
          );
          await tx.$executeRawUnsafe(
            `UPDATE referidos SET usos = usos + 1 WHERE codigo = $1`,
            referral.codigo
          );
          await tx.$executeRawUnsafe(
            `DELETE FROM referido_pedidos WHERE order_id = $1`,
            externalRef
          );
        }
      }

      return transactionStatus === "APPROVED";
    });
    // Sólo la primera transición a APPROVED dispara la confirmación.
    if (shouldProcessApproved) {
      const order = await prisma.order.findUnique({
        where: { id: externalRef },
        include: {
          items: {
            include: {
              product: { select: { name: true } },
              variant: { select: { name: true } },
            },
          },
        },
      });

      if (order) {
        // Enviar emails (no bloqueamos si falla)
        const addr = order.shippingAddress as Record<string, string> | null;
        const emailData = {
          orderId: order.id,
          customerName: addr?.fullName ?? "Cliente",
          customerEmail: order.guestEmail ?? "",
          items: order.items.map((i) => ({
            productName: i.product.name,
            variantName: i.variant.name,
            quantity: i.quantity,
            unitPrice: Number(i.unitPrice),
            subtotal: Number(i.subtotal),
          })),
          subtotal: Number(order.subtotal),
          shippingCost: Number(order.shippingCost),
          discount: Number(order.subtotal) + Number(order.shippingCost) - Number(order.total),
          total: Number(order.total),
          shippingAddress: {
            street: addr?.street ?? "",
            city: addr?.city ?? "",
            province: addr?.province ?? "",
            postalCode: addr?.postalCode ?? "",
          },
        };

        if (emailData.customerEmail) {
          sendOrderConfirmationToCustomer(emailData).catch(console.error);
        }
        sendNewOrderNotificationToAdmin(emailData).catch(console.error);
      }

      const referralRows = await prisma.$queryRawUnsafe<{ email: string; codigo: string }[]>(
        `SELECT r.email, u.codigo
           FROM referido_usos u
           JOIN referidos r ON r.codigo = u.codigo
          WHERE u.order_id = $1
          LIMIT 1`,
        externalRef
      ).catch(() => []);
      if (referralRows[0]) {
        const { sendReferralNotification } = await import("@/lib/emails");
        sendReferralNotification({
          referrerEmail: referralRows[0].email,
          codigo: referralRows[0].codigo,
        }).catch(console.error);
      }
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    if (error instanceof Error && error.message === "INSUFFICIENT_STOCK") {
      console.error("[WEBHOOK_CRITICAL] Pago aprobado pero stock insuficiente; requiere revisión manual.");
      return NextResponse.json({ received: true });
    }
    if (error instanceof Error && error.message === "PAYMENT_ORDER_MISMATCH") {
      console.error("[WEBHOOK_SECURITY] El payment ID ya está asociado a otra orden.");
      return NextResponse.json({ received: true });
    }
    console.error("[WEBHOOK_ERROR]", error);
    return NextResponse.json({ received: true });
  }
}
